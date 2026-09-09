/**
 * AyuIQ — Edit Tracker
 *
 * Called whenever a staff member sends a message (whether they
 * edited the AI draft or sent it as-is). Computes how much was
 * changed and stores the raw feedback in draft_edit_feedback.
 *
 * This is the data collection layer — the analyzer.js processes
 * this data later to extract recurring patterns.
 *
 * Edit ratio scale:
 *   0.00 — Sent exactly as drafted (perfect)
 *   0.20 — Minor tweaks (tone, punctuation)
 *   0.50 — Moderate edit (added info, changed section)
 *   0.80 — Heavy rewrite (kept structure, changed content)
 *   1.00 — Completely rewritten (AI was useless for this case)
 *
 * Public API:
 *   captureEdit(db, params)          → feedback record
 *   getEditStats(db, tenantId, days) → aggregate stats
 */

const { logger } = require('../utils/logger');

// ─────────────────────────────────────────────────────────────
// CAPTURE EDIT
// Called from the draft approval route (routes/cases.js or
// a dedicated message-send endpoint).
//
// Params:
//   db            — PostgreSQL pool
//   draftReplyId  — UUID of the draft_replies row
//   finalContent  — what staff actually sent
//   messageId     — UUID of the inserted messages row (optional)
//   editedBy      — staff_users UUID
//   editedByRole  — role string
//   tenantId      — tenant string
// ─────────────────────────────────────────────────────────────

async function captureEdit(db, {
  draftReplyId,
  finalContent,
  messageId   = null,
  editedBy    = null,
  editedByRole = null,
  tenantId    = 'default',
} = {}) {

  if (!db || !draftReplyId || !finalContent) return null;

  // Fetch the original AI draft
  let draft;
  try {
    const r = await db.query(
      'SELECT id, case_id, ai_generated_content, created_at, autonomy_tier FROM draft_replies WHERE id = $1',
      [draftReplyId]
    );
    if (r.rows.length === 0) return null;
    draft = r.rows[0];
  } catch (err) {
    logger.warn('captureEdit: failed to fetch draft', { error: err.message });
    return null;
  }

  const aiDraft = draft.ai_generated_content || '';

  // Compute edit metrics
  const metrics = computeEditMetrics(aiDraft, finalContent);

  // Classify the edit category
  const editCategory = classifyEdit(metrics);

  // Fetch case context for the feedback record
  let caseContext = {};
  try {
    const r = await db.query(
      `SELECT c.status, c.current_intents, p.country
       FROM cases c LEFT JOIN patients p ON p.id = c.patient_id
       WHERE c.id = $1`,
      [draft.case_id]
    );
    if (r.rows.length > 0) caseContext = r.rows[0];
  } catch { /* non-fatal */ }

  // Write feedback record
  let feedbackId = null;
  try {
    const r = await db.query(`
      INSERT INTO draft_edit_feedback
        (tenant_id, case_id, draft_reply_id, message_id,
         ai_draft, final_content,
         edit_ratio, char_diff, words_added, words_removed,
         edit_category, intents, case_status, patient_country,
         edited_by, edited_by_role, draft_created_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
      RETURNING id
    `, [
      tenantId,
      draft.case_id,
      draftReplyId,
      messageId,
      aiDraft,
      finalContent,
      metrics.editRatio,
      metrics.charDiff,
      metrics.wordsAdded,
      metrics.wordsRemoved,
      editCategory,
      caseContext.current_intents || [],
      caseContext.status || null,
      caseContext.country || null,
      editedBy,
      editedByRole,
      draft.created_at,
    ]);
    feedbackId = r.rows[0]?.id;
  } catch (err) {
    logger.warn('captureEdit: DB insert failed', { error: err.message });
    return null;
  }

  // Also update autonomy_decisions: mark staff_approved and edit ratio
  updateAutonomyOutcome(db, draftReplyId, metrics.editRatio).catch(() => {});

  logger.info('Edit captured', {
    draft_reply_id: draftReplyId,
    edit_ratio:     metrics.editRatio,
    edit_category:  editCategory,
    tenant_id:      tenantId,
  });

  return {
    id:           feedbackId,
    edit_ratio:   metrics.editRatio,
    edit_category: editCategory,
    metrics,
  };
}

// ─────────────────────────────────────────────────────────────
// COMPUTE EDIT METRICS
// Measures the distance between the AI draft and the final sent
// content using character-level diff and word set comparison.
// ─────────────────────────────────────────────────────────────

function computeEditMetrics(original, edited) {
  if (!original || !edited) {
    return { editRatio: 1.0, charDiff: 0, wordsAdded: 0, wordsRemoved: 0 };
  }

  const orig = original.trim();
  const edit = edited.trim();

  // Exact match
  if (orig === edit) {
    return { editRatio: 0.0, charDiff: 0, wordsAdded: 0, wordsRemoved: 0 };
  }

  // Character-level ratio (normalised Levenshtein approximation)
  // We use a simpler but fast approximation: longest common subsequence length
  const charDiff    = Math.abs(edit.length - orig.length);
  const maxLen      = Math.max(orig.length, edit.length, 1);
  const commonChars = computeCommonChars(orig, edit);
  const editRatio   = parseFloat((1 - (commonChars / maxLen)).toFixed(3));

  // Word-level diff
  const origWords = new Set(tokenise(orig));
  const editWords = new Set(tokenise(edit));
  const wordsAdded   = [...editWords].filter(w => !origWords.has(w)).length;
  const wordsRemoved = [...origWords].filter(w => !editWords.has(w)).length;

  return {
    editRatio:    Math.min(1.0, Math.max(0.0, editRatio)),
    charDiff,
    wordsAdded,
    wordsRemoved,
  };
}

// Fast common character count (not full LCS — O(n) approximation)
function computeCommonChars(a, b) {
  const shorter = a.length <= b.length ? a : b;
  const longer  = a.length <= b.length ? b : a;
  let common = 0;
  let pos    = 0;
  for (const ch of shorter) {
    const idx = longer.indexOf(ch, pos);
    if (idx !== -1) {
      common++;
      pos = idx + 1;
    }
  }
  return common;
}

function tokenise(text) {
  return text.toLowerCase().match(/\b\w+\b/g) || [];
}

// ─────────────────────────────────────────────────────────────
// CLASSIFY EDIT
// Maps the quantitative metrics to a human-readable category.
// ─────────────────────────────────────────────────────────────

function classifyEdit(metrics) {
  const { editRatio } = metrics;
  if (editRatio <= 0.02)  return 'none';         // Sent as-is (trivial whitespace)
  if (editRatio <= 0.15)  return 'minor_tone';   // Small wording tweaks
  if (editRatio <= 0.40)  return 'info_added';   // Staff added information
  if (editRatio <= 0.70)  return 'substantial';  // Major structural changes
  return 'full_rewrite';                          // AI draft was mostly ignored
}

// ─────────────────────────────────────────────────────────────
// UPDATE AUTONOMY OUTCOME
// Feeds the edit result back to the autonomy_decisions row
// so we can track: did the AI's confidence score match reality?
// ─────────────────────────────────────────────────────────────

async function updateAutonomyOutcome(db, draftReplyId, editRatio) {
  if (!db || !draftReplyId) return;
  try {
    await db.query(`
      UPDATE autonomy_decisions
      SET staff_approved   = $1,
          staff_edit_ratio = $2
      WHERE draft_reply_id = $3
        AND staff_approved IS NULL
    `, [
      editRatio <= 0.02,   // Approved without meaningful edit
      editRatio,
      draftReplyId,
    ]);
  } catch { /* non-fatal */ }
}

// ─────────────────────────────────────────────────────────────
// GET EDIT STATS
// Aggregate stats for dashboard and learning run scheduling.
// ─────────────────────────────────────────────────────────────

async function getEditStats(db, tenantId, days = 7) {
  if (!db) return {};
  try {
    const r = await db.query(`
      SELECT
        COUNT(*)                                              AS total_edits,
        AVG(edit_ratio)                                       AS avg_edit_ratio,
        COUNT(*) FILTER (WHERE edit_category = 'none')        AS sent_as_is,
        COUNT(*) FILTER (WHERE edit_category = 'minor_tone')  AS minor_edits,
        COUNT(*) FILTER (WHERE edit_category = 'info_added')  AS info_added,
        COUNT(*) FILTER (WHERE edit_category = 'substantial') AS substantial,
        COUNT(*) FILTER (WHERE edit_category = 'full_rewrite') AS full_rewrites,
        COUNT(*) FILTER (WHERE edit_ratio > 0.5)              AS high_edit_count
      FROM draft_edit_feedback
      WHERE tenant_id = $1
        AND created_at > NOW() - INTERVAL '${parseInt(days)} days'
    `, [tenantId]);

    const row = r.rows[0];
    const total = parseInt(row.total_edits) || 1;

    return {
      period_days:     days,
      total_edits:     parseInt(row.total_edits),
      avg_edit_ratio:  parseFloat((row.avg_edit_ratio || 0).toFixed(3)),
      sent_as_is:      parseInt(row.sent_as_is),
      approval_rate:   Math.round((parseInt(row.sent_as_is) / total) * 100),
      categories: {
        none:          parseInt(row.sent_as_is),
        minor_tone:    parseInt(row.minor_edits),
        info_added:    parseInt(row.info_added),
        substantial:   parseInt(row.substantial),
        full_rewrite:  parseInt(row.full_rewrites),
      },
      high_edit_rate: Math.round((parseInt(row.high_edit_count) / total) * 100),
    };
  } catch (err) {
    logger.warn('getEditStats error', { error: err.message });
    return {};
  }
}

// ─────────────────────────────────────────────────────────────
// GET UNANALYZED FEEDBACK
// Returns recent high-edit feedback not yet processed by analyzer.
// ─────────────────────────────────────────────────────────────

async function getUnanalyzedFeedback(db, tenantId, limit = 50) {
  if (!db) return [];
  try {
    const r = await db.query(`
      SELECT def.*
      FROM draft_edit_feedback def
      WHERE def.tenant_id = $1
        AND def.edit_ratio > 0.15            -- only meaningful edits
        AND def.correction_tags = '{}'       -- not yet tagged by analyzer
        AND def.created_at > NOW() - INTERVAL '30 days'
      ORDER BY def.edit_ratio DESC, def.created_at DESC
      LIMIT $2
    `, [tenantId, limit]);
    return r.rows;
  } catch (err) {
    logger.warn('getUnanalyzedFeedback error', { error: err.message });
    return [];
  }
}

module.exports = {
  captureEdit,
  computeEditMetrics,
  classifyEdit,
  getEditStats,
  getUnanalyzedFeedback,
};
