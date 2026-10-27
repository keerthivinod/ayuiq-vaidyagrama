/**
 * AyuIQ — Auto-Send Executor
 *
 * Sends approved AI drafts autonomously via WhatsApp or Email.
 * Called only when dispatcher returns tier = 'auto_send'.
 *
 * After sending:
 *   - Inserts a row into the messages table (sent_by = 'AI_AUTO')
 *   - Updates draft_replies: status = 'AUTO_SENT', sent_at = NOW()
 *   - Writes to auto_send_log
 *   - Queues a staff digest notification (not a real-time alert)
 *
 * Hourly rate limit: reads auto_send_max_per_hour from autonomy_config.
 *
 * Public API:
 *   autoSend(db, params) → { success, channel, message_id }
 *   getAutoSendStats(db, tenantId, hours) → stats object
 */

const { config }  = require('../config');
const { logger }  = require('../utils/logger');

// ─────────────────────────────────────────────────────────────
// AUTO SEND — main entry point
// ─────────────────────────────────────────────────────────────

async function autoSend(db, {
  caseId,
  draftReplyId,
  draftContent,
  patientId,
  tenantId       = 'default',
  channel,       // 'whatsapp' | 'email' — detected from patient record
  recipient,     // phone number or email address
  confidence,
  // Set when a staff member approved this draft. A human-approved reply is
  // not autonomous output, so the autonomy hourly budget must not silently
  // block it, and it is logged as staff-approved rather than auto-sent.
  approvedByStaffId = null,
} = {}) {

  if (!draftContent || !recipient) {
    return { success: false, error: 'Missing draft content or recipient' };
  }

  const isStaffApproved = !!approvedByStaffId;

  // ── Rate limit check (autonomous sends only) ──────────────
  if (!isStaffApproved) {
    const withinLimit = await checkRateLimit(db, tenantId);
    if (!withinLimit) {
      logger.warn('Auto-send rate limit reached', { tenant_id: tenantId });
      return { success: false, error: 'hourly_rate_limit_reached' };
    }
  }

  // ── Send via appropriate channel ──────────────────────────
  let sendResult;
  const effectiveChannel = channel || detectChannel(recipient);

  try {
    if (effectiveChannel === 'whatsapp' && config.whatsapp.enabled) {
      sendResult = await sendViaWhatsApp(recipient, draftContent);
    } else if (effectiveChannel === 'email' || config.email.smtp_host || config.email.gmail_client_id) {
      sendResult = await sendViaEmail(recipient, draftContent, tenantId);
    } else {
      // No channel configured — log and mark for manual send
      logger.warn('Send: no channel configured, falling back to manual', {
        case_id: caseId,
        channel: effectiveChannel,
      });
      return { success: false, error: 'no_channel_configured' };
    }
  } catch (err) {
    logger.error('Auto-send failed', { case_id: caseId, error: err.message });
    await logAutoSend(db, { caseId, draftReplyId, tenantId, channel: effectiveChannel, recipient, draftContent, confidence, success: false, error: err.message });
    return { success: false, error: err.message };
  }

  // ── Record in messages table ──────────────────────────────
  const messageId = await insertSentMessage(db, {
    caseId,
    patientId,
    tenantId,
    content:   draftContent,
    channel:   effectiveChannel,
    providerMessageId: sendResult?.provider_message_id || null,
  });

  // ── Update draft_replies ──────────────────────────────────
  await markDraftSent(db, draftReplyId);

  // ── Log to auto_send_log ──────────────────────────────────
  await logAutoSend(db, {
    caseId,
    draftReplyId,
    messageId,
    tenantId,
    channel:    effectiveChannel,
    recipient,
    draftContent,
    confidence,
    success:    true,
  });

  logger.info(isStaffApproved ? 'Staff-approved reply sent' : 'Auto-send successful', {
    case_id:     caseId,
    channel:     effectiveChannel,
    confidence,
    tenant_id:   tenantId,
    approved_by: approvedByStaffId,
  });

  return {
    success:    true,
    channel:    effectiveChannel,
    message_id: messageId,
  };
}

// ─────────────────────────────────────────────────────────────
// WHATSAPP SEND
// ─────────────────────────────────────────────────────────────

async function sendViaWhatsApp(recipientPhone, text) {
  const url = `${config.whatsapp.api_url}/${config.whatsapp.phone_number_id}/messages`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type':  'application/json',
      'Authorization': `Bearer ${config.whatsapp.access_token}`,
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to:      recipientPhone,
      type:    'text',
      text:    { body: text },
    }),
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(`WhatsApp API error: ${data.error?.message || response.statusText}`);
  }

  return { provider_message_id: data.messages?.[0]?.id };
}

// ─────────────────────────────────────────────────────────────
// EMAIL SEND (nodemailer)
// ─────────────────────────────────────────────────────────────

async function sendViaEmail(recipientEmail, text, tenantId) {
  // Convert plain text draft to basic HTML
  const htmlBody = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\n\n/g, '</p><p>')
    .replace(/\n/g, '<br>')
    .replace(/^/, '<p>')
    .replace(/$/, '</p>');

  const transporter = createMailTransport();
  const subject = `${config.hospital.name} — Your Inquiry Response`;

  await transporter.sendMail({
    from:    `"${config.hospital.email_from_name}" <${config.hospital.email_from}>`,
    to:      recipientEmail,
    subject,
    text,
    html:    htmlBody,
  });

  return { provider_message_id: null };
}

/**
 * The hospital's outgoing mail transport, Gmail OAuth2 or SMTP.
 * Shared with outreach/sender.js so both paths send from the same account
 * with the same credentials.
 */
function createMailTransport() {
  const nodemailer = require('nodemailer');

  if (config.email.provider === 'gmail' && config.email.gmail_client_id) {
    return nodemailer.createTransport({
      service: 'gmail',
      auth: {
        type:         'OAuth2',
        user:         config.hospital.email_from,
        clientId:     config.email.gmail_client_id,
        clientSecret: config.email.gmail_client_secret,
        refreshToken: config.email.gmail_refresh_token,
      },
    });
  }
  return nodemailer.createTransport({
    host:   config.email.smtp_host,
    port:   config.email.smtp_port,
    secure: config.email.smtp_secure,
    auth: {
      user: config.email.smtp_user,
      pass: config.email.smtp_pass,
    },
  });
}

// ─────────────────────────────────────────────────────────────
// RATE LIMIT CHECK
// Prevents more than auto_send_max_per_hour sends in an hour.
// ─────────────────────────────────────────────────────────────

async function checkRateLimit(db, tenantId) {
  if (!db) return true; // Can't check — allow

  try {
    const [limitRow, countRow] = await Promise.all([
      db.query(
        'SELECT auto_send_max_per_hour FROM autonomy_config WHERE tenant_id = $1 OR tenant_id = $2 ORDER BY tenant_id = $1 DESC LIMIT 1',
        [tenantId, 'default']
      ),
      db.query(
        "SELECT COUNT(*) AS count FROM auto_send_log WHERE tenant_id = $1 AND sent_at > NOW() - INTERVAL '1 hour'",
        [tenantId]
      ),
    ]);

    const maxPerHour = limitRow.rows[0]?.auto_send_max_per_hour ?? 10;
    const sentCount  = parseInt(countRow.rows[0]?.count || 0);

    return sentCount < maxPerHour;
  } catch (err) {
    logger.warn('Rate limit check error', { error: err.message });
    return true; // Fail open (allow) on DB error
  }
}

// ─────────────────────────────────────────────────────────────
// INSERT SENT MESSAGE
// ─────────────────────────────────────────────────────────────

// providerMessageId is what the delivery receipt webhook reports back.
// Without storing it, a 'failed' status from WhatsApp cannot be matched to
// the message it refers to, so undelivered replies stay invisible.
async function insertSentMessage(db, { caseId, patientId, tenantId, content, channel, providerMessageId }) {
  if (!db) return null;
  try {
    const r = await db.query(`
      INSERT INTO messages
        (case_id, patient_id, tenant_id, sender_type, content, channel,
         sent_at, status, provider_message_id)
      VALUES ($1, $2, $3, 'AGENT', $4, $5, NOW(), 'SENT', $6)
      RETURNING id
    `, [caseId, patientId, tenantId, content, channel, providerMessageId || null]);
    return r.rows[0]?.id || null;
  } catch (err) {
    logger.warn('insertSentMessage error', { error: err.message });
    return null;
  }
}

// ─────────────────────────────────────────────────────────────
// MARK DRAFT SENT
// ─────────────────────────────────────────────────────────────

async function markDraftSent(db, draftReplyId) {
  if (!db || !draftReplyId) return;
  try {
    await db.query(
      "UPDATE draft_replies SET status = 'AUTO_SENT', sent_by = 'AI_AUTO', sent_at = NOW() WHERE id = $1",
      [draftReplyId]
    );
  } catch (err) {
    logger.warn('markDraftSent error', { error: err.message });
  }
}

// ─────────────────────────────────────────────────────────────
// LOG AUTO SEND
// ─────────────────────────────────────────────────────────────

async function logAutoSend(db, { caseId, draftReplyId, messageId, tenantId, channel, recipient, draftContent, confidence, success, error }) {
  if (!db) return;
  try {
    await db.query(`
      INSERT INTO auto_send_log
        (case_id, draft_reply_id, message_id, tenant_id, channel, recipient,
         content_preview, confidence_score, delivery_status, delivery_error)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
    `, [
      caseId,
      draftReplyId || null,
      messageId    || null,
      tenantId,
      channel,
      recipient,
      (draftContent || '').slice(0, 200),
      confidence || null,
      success ? 'sent' : 'failed',
      error || null,
    ]);
  } catch (logErr) {
    logger.debug('logAutoSend error', { error: logErr.message });
  }
}

// ─────────────────────────────────────────────────────────────
// GET AUTO SEND STATS
// Used by dashboard and staff digest.
// ─────────────────────────────────────────────────────────────

async function getAutoSendStats(db, tenantId, hours = 24) {
  if (!db) return { sent: 0, failed: 0, total: 0 };
  try {
    const r = await db.query(`
      SELECT
        COUNT(*) FILTER (WHERE delivery_status = 'sent')   AS sent,
        COUNT(*) FILTER (WHERE delivery_status = 'failed') AS failed,
        COUNT(*)                                            AS total,
        AVG(confidence_score)                               AS avg_confidence
      FROM auto_send_log
      WHERE tenant_id = $1
        AND sent_at > NOW() - INTERVAL '${parseInt(hours)} hours'
    `, [tenantId]);
    const row = r.rows[0];
    return {
      sent:           parseInt(row.sent),
      failed:         parseInt(row.failed),
      total:          parseInt(row.total),
      avg_confidence: row.avg_confidence ? parseFloat(row.avg_confidence.toFixed(1)) : null,
    };
  } catch (err) {
    logger.warn('getAutoSendStats error', { error: err.message });
    return { sent: 0, failed: 0, total: 0 };
  }
}

// ─────────────────────────────────────────────────────────────
// DETECT CHANNEL FROM RECIPIENT FORMAT
// ─────────────────────────────────────────────────────────────

function detectChannel(recipient) {
  if (!recipient) return 'unknown';
  return recipient.includes('@') ? 'email' : 'whatsapp';
}

/**
 * Deliver a draft that a staff member has explicitly approved.
 *
 * Shares the whole delivery path with autoSend — channel routing, the
 * messages row, marking the draft SENT and the delivery log — so approved
 * replies cannot drift from autonomous ones. Only the autonomy rate limit
 * is bypassed, since a human made this decision.
 *
 * @returns {Promise<{success: boolean, channel?: string, message_id?: string, error?: string}>}
 */
async function sendApprovedDraft(db, params) {
  if (!params || !params.approvedByStaffId) {
    return { success: false, error: 'approvedByStaffId is required for a staff-approved send' };
  }
  return autoSend(db, params);
}

module.exports = { autoSend, sendApprovedDraft, getAutoSendStats, detectChannel, createMailTransport };
