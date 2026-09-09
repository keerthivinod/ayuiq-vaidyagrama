/**
 * AyuIQ — SMS Channel Handler
 *
 * Handles inbound SMS from Twilio or Exotel.
 * Outbound SMS uses the same provider as inbound.
 *
 * Twilio webhook: POST /webhooks/sms/twilio
 * Exotel webhook: POST /webhooks/sms/exotel
 *
 * Public API:
 *   handleTwilioWebhook(req, res, db, tenantId)
 *   handleExotelWebhook(req, res, db, tenantId)
 *   sendSMS(to, text, provider)   → { success, sid }
 */

const { config } = require('../config');
const { logger } = require('../utils/logger');

// ─────────────────────────────────────────────────────────────
// TWILIO INBOUND
// ─────────────────────────────────────────────────────────────

async function handleTwilioWebhook(req, res, db, tenantId = 'default') {
  // Twilio expects TwiML response or empty 200
  res.set('Content-Type', 'text/xml').status(200).send('<Response></Response>');

  const { From, Body, MessageSid, NumSegments } = req.body;
  if (!From || !Body) return;

  await processInboundSMS(db, {
    from:       From,
    text:       Body,
    provider:   'twilio',
    providerSid: MessageSid,
    segments:   parseInt(NumSegments || '1'),
    tenantId,
  });
}

// ─────────────────────────────────────────────────────────────
// EXOTEL INBOUND
// ─────────────────────────────────────────────────────────────

async function handleExotelWebhook(req, res, db, tenantId = 'default') {
  res.sendStatus(200);

  const { From, Body, SmsSid } = req.body;
  if (!From || !Body) return;

  await processInboundSMS(db, {
    from:       From,
    text:       Body,
    provider:   'exotel',
    providerSid: SmsSid || null,
    segments:   1,
    tenantId,
  });
}

// ─────────────────────────────────────────────────────────────
// PROCESS INBOUND SMS
// ─────────────────────────────────────────────────────────────

async function processInboundSMS(db, { from, text, provider, providerSid, segments, tenantId }) {
  logger.info('Inbound SMS', { from: from.slice(-4), provider, tenant_id: tenantId });

  // Resolve patient
  const { resolvePatientIdentity } = require('../memory');
  const { patient_id, is_new } = await resolvePatientIdentity(db, tenantId, {
    phone:   from,
    channel: 'sms',
  });

  // Store message
  let messageId = null;
  if (db && patient_id) {
    try {
      const r = await db.query(`
        INSERT INTO messages
          (patient_id, tenant_id, sender_type, content, channel, status)
        VALUES ($1, $2, 'PATIENT', $3, 'sms', 'RECEIVED')
        RETURNING id
      `, [patient_id, tenantId, text]);
      messageId = r.rows[0]?.id;

      await db.query(`
        INSERT INTO sms_log
          (message_id, tenant_id, provider, provider_sid, from_number, to_number, direction, segments)
        VALUES ($1, $2, $3, $4, $5, $6, 'inbound', $7)
      `, [messageId, tenantId, provider, providerSid, from, config.voice.exotel_virtual_number || '', segments]);
    } catch (err) {
      logger.warn('SMS DB insert error', { error: err.message });
    }
  }

  // Route to AI engine
  if (db) {
    try {
      const { processIncomingMessage } = require('./index');
      await processIncomingMessage(db, {
        content:     text,
        sender_id:   from,
        patient_id,
        message_id:  messageId,
        channel:     'sms',
        tenant_id:   tenantId,
        is_new_patient: is_new,
        reply_fn:    (replyText) => sendSMS(from, replyText, provider),
      });
    } catch (err) {
      logger.error('SMS processIncomingMessage error', { error: err.message });
    }
  }
}

// ─────────────────────────────────────────────────────────────
// SEND SMS
// ─────────────────────────────────────────────────────────────

async function sendSMS(to, text, provider = 'twilio') {
  if (provider === 'twilio') return sendViaTwilio(to, text);
  if (provider === 'exotel') return sendViaExotel(to, text);
  return { success: false, error: 'Unknown SMS provider' };
}

async function sendViaTwilio(to, text) {
  if (!config.sms?.twilio_account_sid) return { success: false, error: 'Twilio not configured' };

  const { twilio_account_sid, twilio_auth_token, twilio_from_number } = config.sms;
  const url  = `https://api.twilio.com/2010-04-01/Accounts/${twilio_account_sid}/Messages.json`;
  const body = new URLSearchParams({ To: to, From: twilio_from_number, Body: text });

  const r = await fetch(url, {
    method:  'POST',
    headers: {
      'Authorization': 'Basic ' + Buffer.from(`${twilio_account_sid}:${twilio_auth_token}`).toString('base64'),
      'Content-Type':  'application/x-www-form-urlencoded',
    },
    body,
  });
  const data = await r.json();
  if (!r.ok) throw new Error(`Twilio error: ${data.message}`);
  return { success: true, sid: data.sid };
}

async function sendViaExotel(to, text) {
  if (!config.voice?.exotel_sid) return { success: false, error: 'Exotel not configured' };

  const { exotel_sid, exotel_api_key, exotel_api_token, exotel_virtual_number } = config.voice;
  const url  = `https://api.exotel.com/v1/Accounts/${exotel_sid}/Sms/send.json`;
  const body = new URLSearchParams({ From: exotel_virtual_number, To: to, Body: text });

  const r = await fetch(url, {
    method:  'POST',
    headers: {
      'Authorization': 'Basic ' + Buffer.from(`${exotel_api_key}:${exotel_api_token}`).toString('base64'),
      'Content-Type':  'application/x-www-form-urlencoded',
    },
    body,
  });
  const data = await r.json();
  return { success: r.ok, sid: data.SMSMessage?.Sid };
}

module.exports = { handleTwilioWebhook, handleExotelWebhook, sendSMS };
