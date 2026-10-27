/**
 * AyuIQ — Unified Channel Router
 *
 * All incoming messages from any channel (WhatsApp, Instagram,
 * SMS, voice transcript, email, web form) converge here.
 * processIncomingMessage() is the single entry point that:
 *
 *   1. Finds or creates a case for the patient
 *   2. Stores the message in the messages table
 *   3. Calls the AI engine to generate a draft
 *   4. Applies autonomy decision (auto-send or staff queue)
 *   5. If auto-send: calls reply_fn(text) to send back
 *
 * Channel handlers (instagram.js, sms.js, voice.js) call
 * processIncomingMessage() — they don't talk to ai_engine directly.
 *
 * Public API:
 *   processIncomingMessage(db, params) → { case_id, draft_id, tier }
 */

const { logger } = require('../utils/logger');
const { config } = require('../config');

async function processIncomingMessage(db, {
  content,
  sender_id,        // phone / ig_user_id / email
  patient_id,
  message_id,       // already-inserted messages.id (optional)
  channel,          // 'whatsapp'|'instagram'|'sms'|'voice'|'email'|'website'
  tenant_id = 'default',
  is_new_patient = false,
  reply_fn    = null,   // async (text) => void — sends the reply back
  metadata    = {},
}) {
  if (!db || !content || !patient_id) return null;

  // ── 1. Find or open a case ────────────────────────────────
  let caseId;
  try {
    const caseRow = await findOrCreateCase(db, patient_id, tenant_id, channel);
    caseId = caseRow.id;
  } catch (err) {
    logger.error('Channel: findOrCreateCase failed', { error: err.message });
    return null;
  }

  // ── Phase 7: Sentiment + language detection ──────────────
  const { analyseSentiment, shouldEscalateForSentiment, storeSentiment } = require('../ai/sentiment');
  const { detectLanguage } = require('../ai/multilang');

  const [sentimentResult, langResult] = await Promise.allSettled([
    analyseSentiment(content),
    detectLanguage(content),
  ]);
  const sentiment = sentimentResult.status === 'fulfilled' ? sentimentResult.value : { label: 'neutral', score: 0.5 };
  const language  = langResult.status === 'fulfilled' ? langResult.value : { language: 'English' };

  // ── 2. Store message if not already stored ────────────────
  if (!message_id && db) {
    try {
      // inbound_provider_id carries the provider's own message id and is
      // uniquely indexed (migration 011). Providers such as Meta deliver
      // each webhook at least once and retry on any non-2xx response, so
      // without this a retry would duplicate the patient's message, pay
      // for a second AI generation, and could send two replies to one
      // question. ON CONFLICT makes the whole path idempotent.
      const inboundProviderId =
        metadata.wa_message_id || metadata.provider_message_id || null;

      const r = await db.query(`
        INSERT INTO messages
          (case_id, patient_id, tenant_id, sender_type, content, channel, status,
           language_detected, sentiment_label, sentiment_score, inbound_provider_id)
        VALUES ($1, $2, $3, 'PATIENT', $4, $5, 'RECEIVED', $6, $7, $8, $9)
        ON CONFLICT (inbound_provider_id) WHERE inbound_provider_id IS NOT NULL
        DO NOTHING
        RETURNING id
      `, [caseId, patient_id, tenant_id, content, channel,
          language.language, sentiment.label, sentiment.score, inboundProviderId]);

      // No row returned means this provider message was already processed.
      // Stop here rather than generating and sending a duplicate reply.
      if (r.rows.length === 0 && inboundProviderId) {
        logger.info('Channel: duplicate inbound message ignored', {
          channel,
          provider_message_id: inboundProviderId,
        });
        return { case_id: caseId, draft_id: null, tier: 'duplicate', duplicate: true };
      }

      message_id = r.rows[0]?.id;
    } catch (err) {
      logger.warn('Channel: message insert error', { error: err.message });
    }
  } else if (message_id) {
    // Back-fill case_id on message if it was inserted without it
    await db.query('UPDATE messages SET case_id = $1 WHERE id = $2 AND case_id IS NULL', [caseId, message_id]).catch(() => {});
  }

  // ── 2b. Outreach replies ──────────────────────────────────
  // If this person is on the outreach or after-care list, their sequence
  // stops now and the reply is routed (to the doctors, to admissions).
  // A "stop" is honoured without drafting a reply to it — answering an
  // unsubscribe with a sales note is exactly what we promised not to do.
  const outreach = await require('../outreach').onInboundMessage(db, {
    sender_id, channel, content, case_id: caseId, tenant_id,
  });
  if (outreach?.suppress_reply) {
    logger.info('Channel: outreach opt-out honoured, no reply drafted', { case_id: caseId, channel });
    return { case_id: caseId, draft_id: null, tier: 'opted_out' };
  }

  // ── 3. Generate AI draft ──────────────────────────────────
  let draftResult;
  try {
    const { generateDraftResponse } = require('../ai_engine');
    const knowledgeBase = loadKnowledgeBase();

    const { buildLanguageInstruction } = require('../ai/multilang');
    draftResult = await generateDraftResponse(db, caseId, content, knowledgeBase, {
      identifier:     sender_id,
      patientId:      patient_id,
      tenantId:       tenant_id,
      isNewPatient:   is_new_patient,
      channel,
      recipient:      sender_id,
      languageInstruction: buildLanguageInstruction(language.language),
      sentimentLabel: sentiment.label,
      // Force escalate if patient is distressed/angry
      forceEscalate:  shouldEscalateForSentiment(sentiment),
    });
  } catch (err) {
    logger.error('Channel: generateDraftResponse failed', { error: err.message, case_id: caseId });
    return { case_id: caseId, draft_id: null, tier: 'escalate' };
  }

  const draftContent = draftResult?.content || draftResult;
  const autonomy     = draftResult?.autonomy;

  // ── 4. Auto-send if eligible ──────────────────────────────
  if (autonomy?.tier === 'auto_send' && autonomy.sent && reply_fn) {
    // Already sent by autonomy engine — nothing to do
    logger.info('Channel: auto-send completed', { case_id: caseId, channel });
  } else if (autonomy?.tier !== 'auto_send' && reply_fn === null) {
    // No reply_fn and not auto-sent — draft queued for staff
    logger.info('Channel: draft queued for staff review', {
      case_id:  caseId,
      tier:     autonomy?.tier || 'suggest',
      channel,
    });
  }

  // ── 5. Store agent reply in memory if auto-sent ───────────
  if (autonomy?.sent && draftContent) {
    const { storeMemory } = require('../memory');
    storeMemory(db, tenant_id, patient_id, caseId, {
      content:     draftContent,
      sender_type: 'AGENT',
    }, sender_id).catch(() => {});
  }

  return {
    case_id:    caseId,
    draft_id:   null,
    tier:       autonomy?.tier || 'suggest',
    confidence: autonomy?.confidence,
  };
}

// ─────────────────────────────────────────────────────────────
// FIND OR CREATE CASE
// Opens a new case if the patient has no open inquiry case,
// otherwise returns the most recent open case.
// ─────────────────────────────────────────────────────────────

async function findOrCreateCase(db, patientId, tenantId, channel) {
  // Look for open case in the last 30 days
  const existing = await db.query(`
    SELECT id FROM cases
    WHERE patient_id = $1
      AND tenant_id  = $2
      AND status NOT IN ('discharged', 'cancelled', 'closed')
      AND created_at > NOW() - INTERVAL '30 days'
    ORDER BY created_at DESC
    LIMIT 1
  `, [patientId, tenantId]);

  if (existing.rows.length > 0) return existing.rows[0];

  // Create new case
  const r = await db.query(`
    INSERT INTO cases
      (patient_id, tenant_id, status, channel, priority, source_channel)
    VALUES ($1, $2, 'new_inquiry', $3, 'NORMAL', $3)
    RETURNING id
  `, [patientId, tenantId, channel]);

  return r.rows[0];
}

function loadKnowledgeBase() {
  try {
    return require('../knowledge_base.json');
  } catch {
    return {};
  }
}

module.exports = { processIncomingMessage };
