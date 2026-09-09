/**
 * AyuIQ — Pattern Analyzer
 *
 * Runs periodically (nightly via scheduled task) to analyze recent
 * staff edits and extract recurring correction patterns.
 *
 * Process:
 *   1. Pull unanalyzed high-edit feedback (edit_ratio > 0.15)
 *   2. Send batches of (AI draft, final version) pairs to LLM
 *   3. LLM returns a list of named correction patterns
 *   4. Merge patterns into learned_patterns table
 *   5. Promote patterns that have appeared 5+ times to 'active'
 *
 * Example patterns the LLM might extract:
 *   - "Always include the admissions email in sign-off"
 *   - "Never quote prices in INR, always say 'our team will confirm'"
 *   - "When patient is from Germany, add 'Herzlich willkommen' greeting"
 *   - "Include link to intake form for SERIOUS_ADMISSION persona"
 *
 * Public API:
 *   runAnalysis(db, tenantId) → { patterns_found, patterns_promoted }
 */

const { config }  = require('../config');
const { logger, logAICall } = require('../utils/logger');
const { getUnanalyzedFeedback } = require('./tracker');

const BATCH_SIZE = 10; // Edits per LLM analysis call

// ─────────────────────────────────────────────────────────────
// RUN ANALYSIS
// Main entry point. Called nightly by the scheduled task.
// ─────────────────────────────────────────────────────────────

async function runAnalysis(db, tenantId = 'default') {
  if (!db || !require('../utils/llm_client').isChatAvailable()) {
    logger.info('Learning analyzer: skipped (no DB or no OpenAI key)');
    return { patterns_found: 0, patterns_promoted: 0 };
  }

  const feedback = await getUnanalyzedFeedback(db, tenantId, 50);
  if (feedback.length === 0) {
    logger.info('Learning analyzer: no new feedback to analyze', { tenant_id: tenantId });
    return { patterns_found: 0, patterns_promoted: 0 };
  }

  logger.info('Learning analyzer: starting', { feedback_count: feedback.length, tenant_id: tenantId });

  let totalPatternsFound    = 0;
  let totalPatternsPromoted = 0;

  // Process in batches
  for (let i = 0; i < feedback.length; i += BATCH_SIZE) {
    const batch = feedback.slice(i, i + BATCH_SIZE);

    try {
      const patterns = await extractPatternsFromBatch(batch);

      for (const pattern of patterns) {
        const result = await upsertPattern(db, tenantId, pattern);
        if (result.isNew)      totalPatternsFound++;
        if (result.promoted)   totalPatternsPromoted++;
      }

      // Mark this batch as analyzed
      await markFeedbackAnalyzed(db, batch.map(f => f.id), patterns);

    } catch (err) {
      logger.warn('Learning analyzer batch error', { batch_start: i, error: err.message });
    }
  }

  // Log the run
  await logLearningRun(db, tenantId, {
    feedbackAnalyzed: feedback.length,
    patternsFound:    totalPatternsFound,
    patternsPromoted: totalPatternsPromoted,
  });

  logger.info('Learning analyzer: complete', {
    tenant_id:          tenantId,
    feedback_analyzed:  feedback.length,
    patterns_found:     totalPatternsFound,
    patterns_promoted:  totalPatternsPromoted,
  });

  return { patterns_found: totalPatternsFound, patterns_promoted: totalPatternsPromoted };
}

// ─────────────────────────────────────────────────────────────
// EXTRACT PATTERNS FROM BATCH
// Sends a batch of AI draft vs final version pairs to LLM.
// Returns an array of extracted pattern objects.
// ─────────────────────────────────────────────────────────────

async function extractPatternsFromBatch(feedbackBatch) {
  const { getChatClient, resolveModel } = require('../utils/llm_client');
  const client = getChatClient();
  if (!client) throw new Error('No chat LLM provider configured for pattern extraction');

  // Build the comparison pairs
  const pairs = feedbackBatch.map((fb, idx) => {
    const context = [
      fb.case_status    ? `Status: ${fb.case_status}` : null,
      fb.patient_country ? `Country: ${fb.patient_country}` : null,
      fb.intents?.length ? `Intents: ${fb.intents.join(', ')}` : null,
    ].filter(Boolean).join(', ');

    return `EDIT ${idx + 1} (edit ratio: ${fb.edit_ratio}, ${context}):
AI DRAFT:
${(fb.ai_draft || '').slice(0, 600)}

STAFF FINAL:
${(fb.final_content || '').slice(0, 600)}`;
  }).join('\n\n---\n\n');

  const systemPrompt = `You are an AI training analyst for a hospital admissions agent.
Analyze the differences between AI-generated drafts and the staff-edited final versions.
Identify RECURRING patterns of corrections — things the AI consistently gets wrong.

For each pattern you find, return a JSON object with:
- pattern_key: snake_case identifier (e.g. "missing_phone_in_signoff")
- description: one sentence describing the mistake
- instruction: the exact rule the AI should follow going forward (imperative, concise)
- example_before: short snippet of the wrong AI output
- example_after: short snippet of the corrected version
- applies_to_intents: array of intent strings this applies to (empty = all)
- applies_to_countries: array of countries this applies to (empty = all)

RULES:
- Only report patterns you see in MULTIPLE edits, not one-offs
- Focus on systematic errors, not content-specific corrections
- Return a JSON array. If no clear patterns, return []
- Maximum 5 patterns per batch`;

  const start = Date.now();
  const response = await client.chat.completions.create({
    model:       resolveModel('primary'),
    temperature: 0,
    max_tokens:  1200,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user',   content: pairs },
    ],
  });

  logAICall({
    model:             response.model,
    prompt_tokens:     response.usage.prompt_tokens,
    completion_tokens: response.usage.completion_tokens,
    purpose:           'learning_analysis',
    latency_ms:        Date.now() - start,
  });

  const raw = response.choices[0].message.content.trim()
    .replace(/^```json?\s*/i, '').replace(/```\s*$/, '').trim();

  let patterns = [];
  try {
    patterns = JSON.parse(raw);
    if (!Array.isArray(patterns)) patterns = [];
  } catch {
    logger.warn('Pattern extraction: failed to parse LLM JSON', { raw: raw.slice(0, 200) });
    patterns = [];
  }

  return patterns.filter(p => p.pattern_key && p.instruction);
}

// ─────────────────────────────────────────────────────────────
// UPSERT PATTERN
// Inserts a new pattern or increments occurrence_count on existing.
// Promotes to active when threshold is reached.
// ─────────────────────────────────────────────────────────────

async function upsertPattern(db, tenantId, pattern) {
  try {
    // Check if pattern already exists
    const existing = await db.query(
      'SELECT id, occurrence_count, is_active, activation_threshold FROM learned_patterns WHERE tenant_id = $1 AND pattern_key = $2',
      [tenantId, pattern.pattern_key]
    );

    if (existing.rows.length > 0) {
      const row       = existing.rows[0];
      const newCount  = row.occurrence_count + 1;
      const promote   = !row.is_active && newCount >= row.activation_threshold;
      const newConf   = Math.min(1.0, parseFloat((0.5 + newCount * 0.05).toFixed(2)));

      await db.query(`
        UPDATE learned_patterns SET
          occurrence_count = $1,
          confidence       = $2,
          is_active        = $3,
          activated_at     = CASE WHEN $3 AND activated_at IS NULL THEN NOW() ELSE activated_at END,
          example_before   = COALESCE($4, example_before),
          example_after    = COALESCE($5, example_after),
          last_seen_at     = NOW(),
          updated_at       = NOW()
        WHERE id = $6
      `, [newCount, newConf, promote || row.is_active, pattern.example_before || null, pattern.example_after || null, row.id]);

      if (promote) {
        logger.info('Pattern PROMOTED to active', { pattern_key: pattern.pattern_key, tenant_id: tenantId, occurrences: newCount });
      }

      return { isNew: false, promoted: promote };
    } else {
      // New pattern
      await db.query(`
        INSERT INTO learned_patterns
          (tenant_id, pattern_key, description, instruction,
           example_before, example_after,
           applies_to_intents, applies_to_countries,
           occurrence_count, confidence, is_active)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 1, 0.5, FALSE)
        ON CONFLICT (tenant_id, pattern_key) DO NOTHING
      `, [
        tenantId,
        pattern.pattern_key,
        pattern.description   || '',
        pattern.instruction   || '',
        pattern.example_before || null,
        pattern.example_after  || null,
        pattern.applies_to_intents   || [],
        pattern.applies_to_countries || [],
      ]);

      logger.info('New pattern discovered', { pattern_key: pattern.pattern_key, tenant_id: tenantId });
      return { isNew: true, promoted: false };
    }
  } catch (err) {
    logger.warn('upsertPattern error', { error: err.message, pattern_key: pattern.pattern_key });
    return { isNew: false, promoted: false };
  }
}

// ─────────────────────────────────────────────────────────────
// MARK FEEDBACK ANALYZED
// Tags the feedback rows with the correction tags found.
// ─────────────────────────────────────────────────────────────

async function markFeedbackAnalyzed(db, feedbackIds, patterns) {
  if (!db || feedbackIds.length === 0) return;
  const tags = patterns.map(p => p.pattern_key);
  try {
    await db.query(
      'UPDATE draft_edit_feedback SET correction_tags = $1 WHERE id = ANY($2)',
      [tags, feedbackIds]
    );
  } catch { /* non-fatal */ }
}

// ─────────────────────────────────────────────────────────────
// LOG LEARNING RUN
// ─────────────────────────────────────────────────────────────

async function logLearningRun(db, tenantId, { feedbackAnalyzed, patternsFound, patternsPromoted }) {
  if (!db) return;
  try {
    await db.query(`
      INSERT INTO learning_run_log
        (tenant_id, feedback_analyzed, patterns_found, patterns_updated, patterns_promoted, model_used)
      VALUES ($1, $2, $3, $4, $5, $6)
    `, [tenantId, feedbackAnalyzed, patternsFound, 0, patternsPromoted, 'gpt-4o']);
  } catch { /* non-fatal */ }
}

module.exports = { runAnalysis };
