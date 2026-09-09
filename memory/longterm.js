/**
 * AyuIQ — Long-Term Patient Memory
 *
 * After every conversation exchange, an LLM extracts structured facts
 * from the patient's messages and merges them into their permanent profile.
 *
 * The profile lives in the `conversation_context` table under:
 *   - key_facts   JSONB  — clinical / booking facts (arrival date, condition, companions)
 *   - learned_preferences JSONB — soft preferences (room type, diet, language, budget)
 *
 * Facts are ADDITIVE — new values overwrite old ones for the same key,
 * but keys are never deleted. A patient's profile only grows richer.
 *
 * Public API:
 *   getPatientProfile(db, caseId)
 *   extractAndMergeFacts(db, caseId, messages, tenantId)
 *   appendConversationSummary(db, caseId, summary, messageCount)
 */

const { config } = require('../config');
const { logger, logAICall } = require('../utils/logger');

// ─────────────────────────────────────────────────────────────
// FACT SCHEMA
// These are the keys we try to extract. The LLM is instructed
// to only return keys it finds evidence for — no guessing.
// ─────────────────────────────────────────────────────────────

const EXTRACTABLE_FACTS = `
Key facts to extract (only include keys where you find clear evidence):
- patient_name: string
- age: number
- gender: string (male/female/other)
- country: string
- city: string
- language_preference: string (detected language, e.g. "English", "Hindi")
- health_condition: string (primary complaint or treatment interest)
- health_history: string (any prior treatments, surgeries, medications mentioned)
- allergies: string
- arrival_date: string (ISO date if parseable, else raw text)
- departure_date: string
- stay_duration_days: number
- travel_companions: string (e.g. "spouse", "2 children", "alone")
- dietary_restrictions: string (vegetarian, vegan, gluten-free, etc.)
- room_preference: string (single, couple, garden view, etc.)
- budget_range: string (e.g. "mid-range", "premium", "budget")
- price_sensitivity: string (price_conscious / neutral / premium_ok)
- referral_source: string (how they heard about the hospital)
- return_patient: boolean (have they visited before?)
- communication_channel_preference: string (whatsapp/email/phone)
- timezone: string
`;

// ─────────────────────────────────────────────────────────────
// GET PATIENT PROFILE
// Fetches the full long-term profile from conversation_context.
// Returns an empty profile if none exists yet.
// ─────────────────────────────────────────────────────────────

async function getPatientProfile(db, caseId) {
  if (!db || !caseId) return emptyProfile();

  try {
    const r = await db.query(
      `SELECT key_facts, learned_preferences, summary, interaction_count, last_interaction_at
       FROM conversation_context
       WHERE case_id = $1`,
      [caseId]
    );
    if (r.rows.length === 0) return emptyProfile();

    const row = r.rows[0];
    return {
      key_facts:            row.key_facts            || {},
      learned_preferences:  row.learned_preferences  || {},
      summary:              row.summary              || '',
      interaction_count:    row.interaction_count    || 0,
      last_interaction_at:  row.last_interaction_at  || null,
    };
  } catch (err) {
    logger.warn('getPatientProfile DB error', { case_id: caseId, error: err.message });
    return emptyProfile();
  }
}

// ─────────────────────────────────────────────────────────────
// EXTRACT AND MERGE FACTS
// Sends recent messages to LLM for fact extraction, then merges
// the result into the patient's permanent profile.
// ─────────────────────────────────────────────────────────────

async function extractAndMergeFacts(db, caseId, messages, tenantId) {
  if (!caseId || !messages || messages.length === 0) return;

  // Only extract from PATIENT messages
  const patientMessages = messages
    .filter(m => m.role === 'patient' || m.sender_type === 'PATIENT')
    .map(m => m.content || m.message)
    .filter(Boolean);

  if (patientMessages.length === 0) return;

  // Fetch existing profile so we can show LLM what we already know
  const existing = await getPatientProfile(db, caseId);
  const existingFacts = { ...existing.key_facts, ...existing.learned_preferences };

  let newFacts = {};

  try {
    newFacts = await callLLMForFacts(patientMessages, existingFacts);
  } catch (err) {
    logger.warn('Fact extraction LLM call failed', { case_id: caseId, error: err.message });
    return;
  }

  if (Object.keys(newFacts).length === 0) return;

  // Split into clinical facts vs soft preferences
  const PREFERENCE_KEYS = new Set([
    'dietary_restrictions', 'room_preference', 'budget_range',
    'price_sensitivity', 'communication_channel_preference',
    'language_preference', 'timezone', 'referral_source',
  ]);

  const keyFacts          = {};
  const learnedPrefs      = {};

  for (const [k, v] of Object.entries(newFacts)) {
    if (PREFERENCE_KEYS.has(k)) learnedPrefs[k] = v;
    else keyFacts[k] = v;
  }

  // Log what we're learning (for the fact_extraction_log table)
  const factsBefore = existingFacts;
  const newlyLearned = {};
  for (const [k, v] of Object.entries(newFacts)) {
    if (factsBefore[k] === undefined || factsBefore[k] !== v) {
      newlyLearned[k] = v;
    }
  }

  if (Object.keys(newlyLearned).length === 0) return; // Nothing new

  logger.info('New facts extracted', {
    case_id: caseId,
    new_facts: Object.keys(newlyLearned),
    tenant_id: tenantId,
  });

  // Write to conversation_context
  await mergeToProfile(db, caseId, keyFacts, learnedPrefs, tenantId);

  // Log to fact_extraction_log
  await logFactExtraction(db, caseId, factsBefore, { ...factsBefore, ...newFacts }, newlyLearned);
}

// ─────────────────────────────────────────────────────────────
// MERGE TO PROFILE
// Writes extracted facts into conversation_context using JSONB
// merge (||) so existing keys are preserved unless overwritten.
// ─────────────────────────────────────────────────────────────

async function mergeToProfile(db, caseId, keyFacts, learnedPrefs, tenantId) {
  if (!db) return;
  try {
    await db.query(`
      INSERT INTO conversation_context
        (case_id, key_facts, learned_preferences, interaction_count, last_interaction_at, updated_at)
      VALUES
        ($1, $2::jsonb, $3::jsonb, 0, NOW(), NOW())
      ON CONFLICT (case_id) DO UPDATE SET
        key_facts           = conversation_context.key_facts           || $2::jsonb,
        learned_preferences = conversation_context.learned_preferences || $3::jsonb,
        last_interaction_at = NOW(),
        updated_at          = NOW()
    `, [
      caseId,
      JSON.stringify(keyFacts),
      JSON.stringify(learnedPrefs),
    ]);
  } catch (err) {
    logger.error('mergeToProfile DB error', { case_id: caseId, error: err.message });
  }
}

// ─────────────────────────────────────────────────────────────
// APPEND CONVERSATION SUMMARY
// Called by session.js flushSession() after 24h silence.
// Appends the session summary to the rolling long-term summary.
// ─────────────────────────────────────────────────────────────

async function appendConversationSummary(db, caseId, summary, messageCount) {
  if (!db || !caseId || !summary) return;
  try {
    await db.query(`
      INSERT INTO conversation_context
        (case_id, summary, interaction_count, last_interaction_at, updated_at)
      VALUES
        ($1, $2, $3, NOW(), NOW())
      ON CONFLICT (case_id) DO UPDATE SET
        summary             = CASE
                                WHEN conversation_context.summary IS NULL OR conversation_context.summary = ''
                                THEN $2
                                ELSE conversation_context.summary || E'\\n---\\n' || $2
                              END,
        interaction_count   = conversation_context.interaction_count + $3,
        last_interaction_at = NOW(),
        updated_at          = NOW()
    `, [caseId, summary, messageCount || 0]);
  } catch (err) {
    logger.error('appendConversationSummary DB error', { case_id: caseId, error: err.message });
  }
}

// ─────────────────────────────────────────────────────────────
// GET RICH CONTEXT STRING
// Returns a formatted string of everything we know about the
// patient — injected into every LLM prompt as memory context.
// ─────────────────────────────────────────────────────────────

async function getPatientContextString(db, caseId) {
  const profile = await getPatientProfile(db, caseId);
  const facts   = { ...profile.key_facts, ...profile.learned_preferences };

  if (Object.keys(facts).length === 0 && !profile.summary) return '';

  const lines = ['[PATIENT MEMORY — what we already know]'];

  if (facts.patient_name)          lines.push(`Name: ${facts.patient_name}`);
  if (facts.age)                   lines.push(`Age: ${facts.age}`);
  if (facts.gender)                lines.push(`Gender: ${facts.gender}`);
  if (facts.country)               lines.push(`Country: ${facts.country}`);
  if (facts.health_condition)      lines.push(`Health concern: ${facts.health_condition}`);
  if (facts.health_history)        lines.push(`Health history: ${facts.health_history}`);
  if (facts.allergies)             lines.push(`Allergies: ${facts.allergies}`);
  if (facts.arrival_date)          lines.push(`Arrival: ${facts.arrival_date}`);
  if (facts.stay_duration_days)    lines.push(`Stay duration: ${facts.stay_duration_days} days`);
  if (facts.travel_companions)     lines.push(`Companions: ${facts.travel_companions}`);
  if (facts.dietary_restrictions)  lines.push(`Diet: ${facts.dietary_restrictions}`);
  if (facts.room_preference)       lines.push(`Room preference: ${facts.room_preference}`);
  if (facts.budget_range)          lines.push(`Budget: ${facts.budget_range}`);
  if (facts.language_preference)   lines.push(`Language: ${facts.language_preference}`);
  if (facts.return_patient)        lines.push(`Return patient: yes`);
  if (facts.referral_source)       lines.push(`How they found us: ${facts.referral_source}`);

  if (profile.interaction_count > 0) {
    lines.push(`Previous interactions: ${profile.interaction_count}`);
  }

  if (profile.summary) {
    lines.push('');
    lines.push('[PREVIOUS CONVERSATION HISTORY]');
    // Keep only the last 600 chars of accumulated summary to avoid token bloat
    const trimmed = profile.summary.length > 600
      ? '...' + profile.summary.slice(-600)
      : profile.summary;
    lines.push(trimmed);
  }

  return lines.join('\n');
}

// ─────────────────────────────────────────────────────────────
// LLM CALL FOR FACT EXTRACTION
// Asks the LLM to return a clean JSON object of extracted facts.
// ─────────────────────────────────────────────────────────────

async function callLLMForFacts(patientMessages, existingFacts) {
  const { getChatClient, resolveModel } = require('../utils/llm_client');
  const client = getChatClient();
  if (!client) throw new Error('No chat LLM provider configured for fact extraction');

  const existingSummary = Object.keys(existingFacts).length > 0
    ? `We already know: ${JSON.stringify(existingFacts)}`
    : 'No prior information known about this patient.';

  const messagesBlock = patientMessages
    .slice(-10) // Last 10 patient messages
    .join('\n');

  const systemPrompt = `You are a medical records extraction assistant.
Extract structured facts from the patient's messages below.
${existingSummary}

${EXTRACTABLE_FACTS}

RULES:
- Return ONLY a valid JSON object. No prose, no markdown, no explanation.
- Only include keys where you have clear evidence in the messages.
- Do NOT guess or infer beyond what is explicitly stated.
- If nothing new can be extracted, return: {}`;

  const userPrompt = `Patient messages:\n${messagesBlock}`;

  const start = Date.now();
  const response = await client.chat.completions.create({
    model:       resolveModel('primary'),
    temperature: 0,
    max_tokens:  400,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user',   content: userPrompt },
    ],
  });

  logAICall({
    model:              response.model,
    prompt_tokens:      response.usage.prompt_tokens,
    completion_tokens:  response.usage.completion_tokens,
    purpose:            'fact_extraction',
    latency_ms:         Date.now() - start,
  });

  const raw = response.choices[0].message.content.trim();

  // Strip markdown code fences if present
  const cleaned = raw.replace(/^```json?\s*/i, '').replace(/```\s*$/, '').trim();

  return JSON.parse(cleaned);
}

// ─────────────────────────────────────────────────────────────
// LOG FACT EXTRACTION
// Writes a row to fact_extraction_log for audit/learning.
// ─────────────────────────────────────────────────────────────

async function logFactExtraction(db, caseId, factsBefore, factsAfter, newFacts) {
  if (!db) return;
  try {
    await db.query(`
      INSERT INTO fact_extraction_log
        (case_id, facts_before, facts_after, new_facts, model_used)
      VALUES ($1, $2::jsonb, $3::jsonb, $4::jsonb, $5)
    `, [
      caseId,
      JSON.stringify(factsBefore),
      JSON.stringify(factsAfter),
      JSON.stringify(newFacts),
      require('../utils/llm_client').resolveModel('primary'),
    ]);
  } catch (err) {
    logger.warn('logFactExtraction error', { error: err.message });
  }
}

// ─────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────

function emptyProfile() {
  return {
    key_facts:           {},
    learned_preferences: {},
    summary:             '',
    interaction_count:   0,
    last_interaction_at: null,
  };
}

module.exports = {
  getPatientProfile,
  extractAndMergeFacts,
  appendConversationSummary,
  getPatientContextString,
};
