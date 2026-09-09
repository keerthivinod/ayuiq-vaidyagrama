/**
 * AyuIQ — Autonomy Dispatcher
 *
 * The decision engine. Given a draft and its context, decides:
 *
 *   'auto_send'  — Send immediately, notify staff in daily digest
 *   'suggest'    — Show to staff pre-filled, one click to approve
 *   'escalate'   — Flag urgently, requires staff to write/edit
 *
 * Decision flow:
 *   1. Score confidence (0–100)
 *   2. Evaluate hard rules (blocking overrides)
 *   3. Get tenant config thresholds
 *   4. Apply tier logic
 *   5. Log decision to DB
 *   6. Return decision object
 *
 * Public API:
 *   dispatch(db, params) → decision
 */

const { scoreConfidence }  = require('./confidence');
const { evaluateRules }    = require('./rules');
const { logger }           = require('../utils/logger');

// ─────────────────────────────────────────────────────────────
// DISPATCH
//
// Params:
//   db             — PostgreSQL pool
//   caseId         — UUID
//   draftReplyId   — UUID of the draft_replies row
//   tenantId       — tenant string
//   messageText    — incoming patient message
//   draftText      — AI-generated draft content
//   intents        — string[] detected intents
//   kbChunks       — RAG chunks used
//   patientProfile — merged key_facts + learned_preferences
//   isNewPatient   — boolean
//   caseStatus     — string
//   sessionMessageCount — number of messages in current session
//
// Returns:
//   {
//     tier:            'auto_send' | 'suggest' | 'escalate'
//     confidence:      number (0–100)
//     can_auto_send:   boolean
//     hard_rule:       string | null  (name of blocking rule if any)
//     reasons:         string[]
//     breakdown:       object         (per-signal scores)
//   }
// ─────────────────────────────────────────────────────────────

async function dispatch(db, {
  caseId,
  draftReplyId,
  tenantId        = 'default',
  messageText     = '',
  draftText       = '',
  intents         = [],
  kbChunks        = [],
  patientProfile  = {},
  isNewPatient    = false,
  caseStatus      = 'inquiry',
  sessionMessageCount = 0,
} = {}) {

  // ── Load tenant config ────────────────────────────────────
  const tenantConfig = await getTenantAutonomyConfig(db, tenantId);

  // ── Score confidence ──────────────────────────────────────
  const { score, breakdown, reasons } = scoreConfidence({
    intents,
    kbChunks,
    patientProfile,
    messageText,
    draftText,
    isNewPatient,
    caseStatus,
  });

  // ── Evaluate hard rules ───────────────────────────────────
  const ruleResult = evaluateRules({
    messageText,
    draftText,
    intents,
    isNewPatient,
    sessionMessageCount,
    autoSendEnabled: tenantConfig.auto_send_enabled,
    caseStatus,
  });

  // ── Determine tier ────────────────────────────────────────
  let tier;
  let hardRule = null;

  if (ruleResult.blocked) {
    tier     = 'escalate';
    hardRule = ruleResult.rule;
    reasons.push(`Hard rule blocked: ${ruleResult.reason}`);
  } else if (score >= tenantConfig.auto_send_threshold && tenantConfig.auto_send_enabled) {
    tier = 'auto_send';
  } else if (score >= tenantConfig.suggest_threshold) {
    tier = 'suggest';
  } else {
    tier = 'escalate';
  }

  const decision = {
    tier,
    confidence:   score,
    can_auto_send: tier === 'auto_send',
    hard_rule:    hardRule,
    reasons,
    breakdown,
  };

  // ── Persist decision to DB ────────────────────────────────
  await logDecision(db, {
    caseId,
    draftReplyId,
    tenantId,
    decision,
    breakdown,
  });

  // ── Update draft_replies row ──────────────────────────────
  await updateDraftWithDecision(db, draftReplyId, decision);

  logger.info('Autonomy decision', {
    case_id:    caseId,
    tier,
    confidence: score,
    hard_rule:  hardRule,
    tenant_id:  tenantId,
  });

  return decision;
}

// ─────────────────────────────────────────────────────────────
// GET TENANT AUTONOMY CONFIG
// Reads from autonomy_config table, falls back to safe defaults.
// ─────────────────────────────────────────────────────────────

async function getTenantAutonomyConfig(db, tenantId) {
  const DEFAULTS = {
    auto_send_threshold:  92,
    suggest_threshold:    70,
    auto_send_enabled:    false,  // Off by default — hospital must explicitly enable
    auto_send_max_per_hour: 10,
  };

  if (!db) return DEFAULTS;

  try {
    const r = await db.query(
      'SELECT * FROM autonomy_config WHERE tenant_id = $1 OR tenant_id = $2 ORDER BY tenant_id = $1 DESC LIMIT 1',
      [tenantId, 'default']
    );
    if (r.rows.length > 0) return { ...DEFAULTS, ...r.rows[0] };
  } catch (err) {
    logger.warn('getTenantAutonomyConfig error', { error: err.message });
  }

  return DEFAULTS;
}

// ─────────────────────────────────────────────────────────────
// LOG DECISION
// ─────────────────────────────────────────────────────────────

async function logDecision(db, { caseId, draftReplyId, tenantId, decision, breakdown }) {
  if (!db || !caseId) return;
  try {
    await db.query(`
      INSERT INTO autonomy_decisions
        (case_id, draft_reply_id, tenant_id,
         confidence_score, intent_score, kb_score, entity_score, complexity_score,
         tier, hard_rule_fired, reasons)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb)
    `, [
      caseId,
      draftReplyId || null,
      tenantId,
      decision.confidence,
      breakdown.intent     || null,
      breakdown.kb         || null,
      breakdown.entity     || null,
      breakdown.complexity || null,
      decision.tier,
      decision.hard_rule,
      JSON.stringify(decision.reasons),
    ]);
  } catch (err) {
    logger.warn('logDecision error', { error: err.message });
  }
}

// ─────────────────────────────────────────────────────────────
// UPDATE DRAFT WITH DECISION
// ─────────────────────────────────────────────────────────────

async function updateDraftWithDecision(db, draftReplyId, decision) {
  if (!db || !draftReplyId) return;
  try {
    await db.query(`
      UPDATE draft_replies SET
        confidence_score   = $1,
        autonomy_tier      = $2,
        auto_send_eligible = $3,
        decision_reasons   = $4::jsonb
      WHERE id = $5
    `, [
      decision.confidence,
      decision.tier,
      decision.can_auto_send,
      JSON.stringify(decision.reasons),
      draftReplyId,
    ]);
  } catch (err) {
    logger.warn('updateDraftWithDecision error', { error: err.message });
  }
}

module.exports = { dispatch, getTenantAutonomyConfig };
