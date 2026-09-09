/**
 * AyuIQ — Feedback Prompt Builder
 *
 * Builds the "LESSONS LEARNED" block that gets injected into
 * every LLM system prompt. This is how the AI learns from past
 * staff corrections — the patterns it always gets wrong are
 * turned into explicit instructions it cannot ignore.
 *
 * The block looks like:
 *
 *   [LESSONS LEARNED — follow these rules without exception]
 *   1. Always end every message with: ✉ admissions@hospital.com | 📞 +91-422-2364200
 *   2. Never quote specific INR prices — say "our team will provide an accurate estimate"
 *   3. When patient mentions back pain, always mention Kativasti therapy specifically
 *   ...
 *
 * Patterns are filtered to only include those relevant to the
 * current context (intent, case status, patient country).
 *
 * Public API:
 *   buildFeedbackPromptBlock(db, tenantId, context) → string
 *   getActivePatterns(db, tenantId)                 → patterns[]
 */

const { logger } = require('../utils/logger');

// In-process cache keyed by tenant_id — refreshed every 10 minutes
const patternCache = new Map();
const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes

// ─────────────────────────────────────────────────────────────
// BUILD FEEDBACK PROMPT BLOCK
// Returns the full "LESSONS LEARNED" string for LLM injection.
//
// Context:
//   intents        — string[] for current message
//   caseStatus     — current case status
//   patientCountry — patient's country
// ─────────────────────────────────────────────────────────────

async function buildFeedbackPromptBlock(db, tenantId = 'default', context = {}) {
  const patterns = await getActivePatterns(db, tenantId);
  if (patterns.length === 0) return '';

  const { intents = [], caseStatus, patientCountry } = context;

  // Filter to patterns relevant to this context
  const relevant = patterns.filter(p => isPatternRelevant(p, { intents, caseStatus, patientCountry }));

  if (relevant.length === 0) return '';

  const lines = ['[LESSONS LEARNED — apply these rules in every response]'];

  relevant.forEach((p, idx) => {
    lines.push(`${idx + 1}. ${p.instruction}`);
  });

  // Add performance note so the LLM understands why these exist
  lines.push('');
  lines.push('(These rules come from staff corrections to previous AI drafts. Follow them precisely.)');

  return lines.join('\n');
}

// ─────────────────────────────────────────────────────────────
// GET ACTIVE PATTERNS
// Loads active patterns from DB with a short cache.
// ─────────────────────────────────────────────────────────────

async function getActivePatterns(db, tenantId = 'default') {
  // Check cache
  const cached = patternCache.get(tenantId);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return cached.patterns;
  }

  if (!db) return [];

  try {
    const r = await db.query(`
      SELECT pattern_key, instruction, description,
             applies_to_intents, applies_to_countries, applies_to_statuses,
             confidence, occurrence_count
      FROM learned_patterns
      WHERE tenant_id = $1
        AND is_active = TRUE
        AND deactivated_at IS NULL
      ORDER BY confidence DESC, occurrence_count DESC
      LIMIT 20
    `, [tenantId]);

    const patterns = r.rows;

    // Update cache
    patternCache.set(tenantId, { patterns, at: Date.now() });

    return patterns;
  } catch (err) {
    logger.warn('getActivePatterns error', { error: err.message });
    return [];
  }
}

// ─────────────────────────────────────────────────────────────
// IS PATTERN RELEVANT
// Checks if a pattern applies to the current context.
// Empty arrays on the pattern mean "applies to all".
// ─────────────────────────────────────────────────────────────

function isPatternRelevant(pattern, { intents = [], caseStatus, patientCountry }) {
  // Intent filter
  if (pattern.applies_to_intents?.length > 0) {
    const hasMatchingIntent = pattern.applies_to_intents.some(i => intents.includes(i));
    if (!hasMatchingIntent) return false;
  }

  // Status filter
  if (pattern.applies_to_statuses?.length > 0 && caseStatus) {
    if (!pattern.applies_to_statuses.includes(caseStatus)) return false;
  }

  // Country filter
  if (pattern.applies_to_countries?.length > 0 && patientCountry) {
    const countryLower = patientCountry.toLowerCase();
    const matches = pattern.applies_to_countries.some(c => c.toLowerCase() === countryLower);
    if (!matches) return false;
  }

  return true;
}

// ─────────────────────────────────────────────────────────────
// INVALIDATE CACHE
// Called when patterns are updated so next request gets fresh data.
// ─────────────────────────────────────────────────────────────

function invalidatePatternCache(tenantId) {
  if (tenantId) {
    patternCache.delete(tenantId);
  } else {
    patternCache.clear();
  }
}

// ─────────────────────────────────────────────────────────────
// GET LEARNING SUMMARY
// Returns a human-readable summary of what the AI has learned.
// Used in the admin dashboard "Learning" panel.
// ─────────────────────────────────────────────────────────────

async function getLearningsSummary(db, tenantId = 'default') {
  if (!db) return { active: [], pending: [], total_feedback: 0 };

  try {
    const [activeR, pendingR, statsR] = await Promise.all([
      db.query(`
        SELECT pattern_key, description, instruction, occurrence_count, confidence, activated_at
        FROM learned_patterns
        WHERE tenant_id = $1 AND is_active = TRUE
        ORDER BY occurrence_count DESC
      `, [tenantId]),
      db.query(`
        SELECT pattern_key, description, occurrence_count, activation_threshold
        FROM learned_patterns
        WHERE tenant_id = $1 AND is_active = FALSE
        ORDER BY occurrence_count DESC
        LIMIT 10
      `, [tenantId]),
      db.query(`
        SELECT COUNT(*) AS total,
               AVG(edit_ratio) AS avg_ratio,
               SUM(CASE WHEN edit_category = 'none' THEN 1 ELSE 0 END) AS perfect
        FROM draft_edit_feedback
        WHERE tenant_id = $1
          AND created_at > NOW() - INTERVAL '30 days'
      `, [tenantId]),
    ]);

    const stats = statsR.rows[0];
    return {
      active:  activeR.rows,
      pending: pendingR.rows.map(p => ({
        ...p,
        progress: `${p.occurrence_count}/${p.activation_threshold}`,
      })),
      total_feedback_30d: parseInt(stats.total || 0),
      avg_edit_ratio_30d: parseFloat((stats.avg_ratio || 0).toFixed(3)),
      perfect_approval_rate: stats.total > 0
        ? Math.round((parseInt(stats.perfect || 0) / parseInt(stats.total)) * 100)
        : 0,
    };
  } catch (err) {
    logger.warn('getLearningsSummary error', { error: err.message });
    return { active: [], pending: [], total_feedback: 0 };
  }
}

module.exports = {
  buildFeedbackPromptBlock,
  getActivePatterns,
  invalidatePatternCache,
  getLearningsSummary,
};
