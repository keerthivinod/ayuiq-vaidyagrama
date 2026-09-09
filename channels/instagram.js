/**
 * AyuIQ — Instagram DM Channel Handler
 *
 * Handles Instagram Messenger webhook events from Meta Graph API.
 * Instagram uses the same Messenger Platform as Facebook — events
 * arrive at the same webhook endpoint with source=instagram.
 *
 * Flow:
 *   1. Webhook POST → verifySignature → parseEvent
 *   2. Resolve patient identity by ig_sender_id
 *   3. Route to main message processor (same as WhatsApp)
 *   4. Store ig_message_id in instagram_messages table
 *
 * Public API:
 *   verifyWebhook(req, res)        — GET webhook verification
 *   handleWebhook(req, res, db)    — POST incoming messages
 *   sendDM(igUserId, text)         — send reply via Instagram Graph API
 */

const crypto  = require('crypto');
const { config } = require('../config');
const { logger } = require('../utils/logger');

const IG_API_BASE = 'https://graph.facebook.com/v18.0';

// ─────────────────────────────────────────────────────────────
// WEBHOOK VERIFICATION (GET)
// Meta sends a hub.challenge that we must echo back.
// ─────────────────────────────────────────────────────────────

function verifyWebhook(req, res) {
  const mode      = req.query['hub.mode'];
  const token     = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token === config.instagram?.verify_token) {
    logger.info('Instagram webhook verified');
    return res.status(200).send(challenge);
  }
  res.sendStatus(403);
}

// ─────────────────────────────────────────────────────────────
// HANDLE INCOMING WEBHOOK (POST)
// ─────────────────────────────────────────────────────────────

async function handleWebhook(req, res, db, tenantId = 'default') {
  // Respond 200 immediately — Meta requires fast ack
  res.sendStatus(200);

  // Verify X-Hub-Signature-256
  if (!verifySignature(req)) {
    logger.warn('Instagram webhook: invalid signature');
    return;
  }

  const body = req.body;
  if (body.object !== 'instagram') return;

  for (const entry of (body.entry || [])) {
    for (const event of (entry.messaging || [])) {
      await processEvent(event, db, tenantId).catch(err => {
        logger.error('Instagram event processing error', { error: err.message });
      });
    }
  }
}

async function processEvent(event, db, tenantId) {
  const senderId = event.sender?.id;
  if (!senderId || !event.message) return;

  const igMessageId = event.message.mid;
  const text        = event.message.text || '';
  const attachments = event.message.attachments || [];

  // Resolve or create patient identity
  const { resolvePatientIdentity } = require('../memory');
  const { patient_id, is_new } = await resolvePatientIdentity(db, tenantId, {
    phone:   null,
    email:   null,
    channel: 'instagram',
    identifier: senderId,
  });

  // Fetch sender profile for name (best-effort)
  let senderName = null;
  try {
    const profile = await fetchIGProfile(senderId);
    senderName = profile?.name;
  } catch { /* non-fatal */ }

  if (senderName && patient_id && db) {
    await db.query(
      'UPDATE patients SET name = COALESCE(name, $1) WHERE id = $2',
      [senderName, patient_id]
    );
  }

  // Store in messages table
  let messageId = null;
  if (db && patient_id) {
    try {
      const r = await db.query(`
        INSERT INTO messages
          (patient_id, tenant_id, sender_type, content, channel, status)
        VALUES ($1, $2, 'PATIENT', $3, 'instagram', 'RECEIVED')
        RETURNING id
      `, [patient_id, tenantId, text || '[media message]']);
      messageId = r.rows[0]?.id;

      // Store IG-specific metadata
      await db.query(`
        INSERT INTO instagram_messages
          (message_id, tenant_id, ig_message_id, ig_sender_id, ig_sender_username,
           media_type, media_url)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        ON CONFLICT (ig_message_id) DO NOTHING
      `, [
        messageId, tenantId, igMessageId, senderId, senderName || null,
        attachments[0]?.type || 'text',
        attachments[0]?.payload?.url || null,
      ]);
    } catch (err) {
      logger.warn('Instagram: DB insert error', { error: err.message });
    }
  }

  // Route to AI engine (same path as WhatsApp)
  if (text && db) {
    try {
      const { processIncomingMessage } = require('./index');
      await processIncomingMessage(db, {
        content:     text,
        sender_id:   senderId,
        patient_id,
        message_id:  messageId,
        channel:     'instagram',
        tenant_id:   tenantId,
        is_new_patient: is_new,
        reply_fn:    (replyText) => sendDM(senderId, replyText),
      });
    } catch (err) {
      logger.error('Instagram: processIncomingMessage failed', { error: err.message });
    }
  }
}

// ─────────────────────────────────────────────────────────────
// SEND DIRECT MESSAGE
// ─────────────────────────────────────────────────────────────

async function sendDM(igUserId, text) {
  if (!config.instagram?.page_access_token) {
    logger.warn('Instagram: PAGE_ACCESS_TOKEN not configured');
    return { success: false };
  }

  const url = `${IG_API_BASE}/me/messages?access_token=${config.instagram.page_access_token}`;

  const response = await fetch(url, {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      recipient:  { id: igUserId },
      message:    { text },
      messaging_type: 'RESPONSE',
    }),
  });

  const data = await response.json();
  if (!response.ok) {
    throw new Error(`Instagram send error: ${data.error?.message}`);
  }
  return { success: true, message_id: data.message_id };
}

// ─────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────

function verifySignature(req) {
  if (!config.instagram?.app_secret) return true; // Skip if not configured
  const sig = req.headers['x-hub-signature-256'];
  if (!sig) return false;
  const expected = 'sha256=' + crypto
    .createHmac('sha256', config.instagram.app_secret)
    .update(JSON.stringify(req.body))
    .digest('hex');
  return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}

async function fetchIGProfile(igUserId) {
  if (!config.instagram?.page_access_token) return null;
  const url = `${IG_API_BASE}/${igUserId}?fields=name&access_token=${config.instagram.page_access_token}`;
  const r = await fetch(url);
  return r.ok ? r.json() : null;
}

module.exports = { verifyWebhook, handleWebhook, sendDM };
