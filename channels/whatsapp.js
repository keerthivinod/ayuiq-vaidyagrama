/**
 * AyuIQ — WhatsApp Business Channel
 *
 * WhatsApp is the highest-volume inbound channel for international
 * Ayurveda patients, yet it was the only channel with no handler. The
 * webhook in server.js acknowledged the message and forwarded the raw
 * payload to n8n, which ran a second, separate OpenAI agent with its own
 * chat memory and wrote drafts straight to the database.
 *
 * That meant every WhatsApp conversation bypassed:
 *   - RAG grounding against the hospital knowledge base
 *   - long-term patient memory and identity resolution
 *   - sentiment and language detection
 *   - the confidence scorer and its hard clinical blocks
 *   - the autonomy tiering (auto_send / suggest / escalate)
 *   - the learning loop that improves drafts from staff edits
 *
 * In other words the busiest channel ran on the weakest brain, with none
 * of the safety machinery the rest of the system depends on.
 *
 * This module routes WhatsApp through channels/index.js like every other
 * channel, so there is exactly one inbound path and one set of guardrails.
 *
 * Public API:
 *   verifyWebhook(req, res)              — Meta subscription handshake
 *   handleWebhook(req, res, db, tenant)  — inbound message events
 *   sendWhatsApp(to, text)               — outbound text
 */

const crypto = require('crypto');
const { config } = require('../config');
const { logger } = require('../utils/logger');

// WhatsApp delivers each message at least once and retries on non-2xx.
// Meta may also redeliver a message we already processed, so recently
// handled message ids are remembered to avoid replying twice to one
// patient message (and paying for the generation twice).
const processedMessageIds = new Map();
const DEDUPE_TTL_MS = 10 * 60 * 1000;
const DEDUPE_MAX = 5000;

function alreadyProcessed(messageId) {
  if (!messageId) return false;

  const now = Date.now();
  const seenAt = processedMessageIds.get(messageId);
  if (seenAt && now - seenAt < DEDUPE_TTL_MS) return true;

  processedMessageIds.set(messageId, now);

  // Bounded cleanup so a long-running process cannot grow without limit.
  if (processedMessageIds.size > DEDUPE_MAX) {
    for (const [id, ts] of processedMessageIds) {
      if (now - ts > DEDUPE_TTL_MS) processedMessageIds.delete(id);
      if (processedMessageIds.size <= DEDUPE_MAX / 2) break;
    }
  }
  return false;
}

// ─────────────────────────────────────────────────────────────
// WEBHOOK VERIFICATION (Meta subscription handshake)
// ─────────────────────────────────────────────────────────────

function verifyWebhook(req, res) {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (!config.whatsapp.verify_token) {
    logger.error('WhatsApp webhook verification attempted but WHATSAPP_VERIFY_TOKEN is not set');
    return res.sendStatus(503);
  }

  if (mode === 'subscribe' && token === config.whatsapp.verify_token) {
    logger.info('WhatsApp webhook verified');
    return res.status(200).send(challenge);
  }

  logger.warn('WhatsApp webhook verification failed', { ip: req.ip, mode });
  return res.sendStatus(403);
}

// ─────────────────────────────────────────────────────────────
// SIGNATURE VALIDATION
//
// Meta signs every webhook with the app secret. Without this check any
// caller who learns the URL can inject fabricated patient messages into
// the hospital's case system, which the previous handler allowed.
//
// Requires the raw request body — see the verify hook wired in server.js.
// ─────────────────────────────────────────────────────────────

function isValidSignature(req) {
  const appSecret = config.whatsapp.app_secret;

  // Not configured: allow through but make the gap visible. It is a fatal
  // config error in production (see config.validateConfigOrExit).
  if (!appSecret) {
    logger.warn('WhatsApp webhook signature NOT verified — WHATSAPP_APP_SECRET is not set');
    return true;
  }

  const header = req.get('x-hub-signature-256');
  if (!header || !header.startsWith('sha256=')) return false;
  if (!req.rawBody) {
    logger.error('WhatsApp signature check skipped — raw body unavailable');
    return false;
  }

  const expected = 'sha256=' + crypto
    .createHmac('sha256', appSecret)
    .update(req.rawBody)
    .digest('hex');

  const a = Buffer.from(header);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// ─────────────────────────────────────────────────────────────
// EXTRACT TEXT
// WhatsApp delivers several message shapes. Non-text types still need a
// case opened so a human can follow up rather than the patient hearing
// nothing back.
// ─────────────────────────────────────────────────────────────

function extractContent(message) {
  switch (message.type) {
    case 'text':
      return { text: message.text?.body || '', supported: true };
    case 'button':
      return { text: message.button?.text || '', supported: true };
    case 'interactive':
      return {
        text: message.interactive?.button_reply?.title
           || message.interactive?.list_reply?.title
           || '',
        supported: true,
      };
    case 'image':
    case 'document':
      // Medical reports commonly arrive this way. The caption carries the
      // patient's own words; the attachment itself needs a human.
      return {
        text: message[message.type]?.caption
          || `[Patient sent ${message.type === 'image' ? 'an image' : 'a document'}]`,
        supported: false,
        attachment: { type: message.type, id: message[message.type]?.id },
      };
    case 'audio':
    case 'voice':
      return { text: '[Patient sent a voice message]', supported: false };
    case 'location':
      return { text: '[Patient shared their location]', supported: false };
    default:
      return { text: `[Patient sent a ${message.type} message]`, supported: false };
  }
}

// ─────────────────────────────────────────────────────────────
// INBOUND WEBHOOK
// ─────────────────────────────────────────────────────────────

async function handleWebhook(req, res, db, tenantId = 'default') {
  if (!isValidSignature(req)) {
    logger.warn('WhatsApp webhook rejected: invalid signature', { ip: req.ip });
    return res.sendStatus(401);
  }

  // Acknowledge immediately. Meta retries aggressively on slow responses,
  // and AI generation takes seconds — processing must not block the ACK.
  res.sendStatus(200);

  try {
    const entries = req.body?.entry || [];
    for (const entry of entries) {
      for (const change of entry.changes || []) {
        const value = change.value || {};

        // Delivery/read receipts, not inbound messages.
        if (value.statuses) {
          await recordStatuses(db, value.statuses, tenantId);
          continue;
        }

        const contacts = value.contacts || [];
        for (const message of value.messages || []) {
          const contact = contacts.find(c => c.wa_id === message.from);
          await processInboundWhatsApp(db, {
            message,
            profileName: contact?.profile?.name || null,
            tenantId,
          }).catch((err) => {
            logger.error('WhatsApp: message processing failed', {
              error: err.message,
              stack: err.stack,
              message_id: message.id,
            });
          });
        }
      }
    }
  } catch (err) {
    logger.error('WhatsApp webhook error', { error: err.message, stack: err.stack });
  }
}

// ─────────────────────────────────────────────────────────────
// PROCESS ONE INBOUND MESSAGE
// ─────────────────────────────────────────────────────────────

async function processInboundWhatsApp(db, { message, profileName, tenantId }) {
  const from = message.from;
  if (!from) return;

  if (alreadyProcessed(message.id)) {
    logger.debug('WhatsApp: duplicate delivery ignored', { message_id: message.id });
    return;
  }

  const { text, supported, attachment } = extractContent(message);

  logger.info('WhatsApp message received', {
    from_suffix: String(from).slice(-4),
    type: message.type,
    tenant_id: tenantId,
    length: text.length,
  });

  if (!db) {
    logger.warn('WhatsApp message received in mock mode — not persisted', { message_id: message.id });
    return;
  }

  // Resolve or create the patient behind this number, exactly as the
  // SMS and Instagram channels do, so one person is one patient record
  // across every channel they use.
  const { resolvePatientIdentity } = require('../memory');
  const { patient_id, is_new } = await resolvePatientIdentity(db, tenantId, {
    phone: from,
    name: profileName,
    channel: 'whatsapp',
  });

  if (!patient_id) {
    logger.error('WhatsApp: could not resolve patient identity', { from_suffix: String(from).slice(-4) });
    return;
  }

  const { processIncomingMessage } = require('./index');
  const result = await processIncomingMessage(db, {
    content: text,
    sender_id: from,
    patient_id,
    channel: 'whatsapp',
    tenant_id: tenantId,
    is_new_patient: is_new,
    reply_fn: (replyText) => sendWhatsApp(from, replyText),
    metadata: {
      wa_message_id: message.id,
      wa_type: message.type,
      attachment: attachment || null,
    },
  });

  // An attachment or voice note cannot be answered from text alone.
  // Flag it for a human rather than letting the AI reply to a caption as
  // though it had read the medical report.
  if (!supported && result?.case_id) {
    await flagForHumanReview(db, {
      caseId: result.case_id,
      tenantId,
      messageType: message.type,
    });
  }
}

// ─────────────────────────────────────────────────────────────
// NON-TEXT CONTENT → HUMAN
// ─────────────────────────────────────────────────────────────

async function flagForHumanReview(db, { caseId, tenantId, messageType }) {
  try {
    await db.query(`
      INSERT INTO team_notifications
        (tenant_id, recipient_role, notification_type, title, body,
         case_id, priority, is_read)
      VALUES ($1, 'admissions', 'whatsapp_attachment',
              'WhatsApp attachment needs review', $2, $3, 'HIGH', FALSE)
    `, [
      tenantId,
      `Patient sent a ${messageType} on WhatsApp. The AI cannot read it — please open the conversation and respond.`,
      caseId,
    ]);
  } catch (err) {
    logger.error('WhatsApp: could not flag attachment for review — patient may receive no follow-up', {
      case_id: caseId,
      error: err.message,
    });
  }
}

// ─────────────────────────────────────────────────────────────
// DELIVERY / READ RECEIPTS
// ─────────────────────────────────────────────────────────────

async function recordStatuses(db, statuses, tenantId) {
  for (const s of statuses) {
    // A 'failed' status means our reply never reached the patient. This is
    // logged before the database check on purpose: an undelivered reply is
    // an alerting signal in its own right and must not depend on whether a
    // database happens to be connected.
    if (s.status === 'failed') {
      logger.error('WhatsApp message delivery FAILED — patient did not receive our reply', {
        recipient_suffix: String(s.recipient_id || '').slice(-4),
        provider_message_id: s.id,
        error: s.errors?.[0]?.title || s.errors?.[0]?.message,
        tenant_id: tenantId,
      });
    }

    if (!db) continue;

    try {
      await db.query(
        `UPDATE messages SET status = $1 WHERE provider_message_id = $2`,
        [String(s.status || '').toUpperCase(), s.id]
      );
    } catch (err) {
      logger.debug('WhatsApp status update skipped', { error: err.message });
    }
  }
}

// ─────────────────────────────────────────────────────────────
// OUTBOUND
// ─────────────────────────────────────────────────────────────

async function sendWhatsApp(to, text) {
  if (!config.whatsapp.access_token || !config.whatsapp.phone_number_id) {
    return { success: false, error: 'WhatsApp is not configured' };
  }

  const url = `${config.whatsapp.api_url}/${config.whatsapp.phone_number_id}/messages`;

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.whatsapp.access_token}`,
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to,
        type: 'text',
        text: { body: text },
      }),
    });

    const data = await response.json();
    if (!response.ok) {
      const reason = data.error?.message || response.statusText;
      logger.error('WhatsApp send failed', { recipient_suffix: String(to).slice(-4), error: reason });
      return { success: false, error: reason };
    }

    return { success: true, provider_message_id: data.messages?.[0]?.id };
  } catch (err) {
    logger.error('WhatsApp send threw', { error: err.message });
    return { success: false, error: err.message };
  }
}

module.exports = {
  verifyWebhook,
  handleWebhook,
  sendWhatsApp,
  // exported for tests
  extractContent,
  isValidSignature,
};
