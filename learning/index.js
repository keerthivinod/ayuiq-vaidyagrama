/**
 * AyuIQ — Learning Engine Orchestrator
 *
 * Public API for the self-learning system. All other modules
 * import from here rather than from sub-modules directly.
 *
 * Integration points:
 *
 *   1. WHEN STAFF SENDS A MESSAGE (routes/cases.js):
 *      → call captureEdit() so we record what was changed
 *
 *   2. EVERY AI GENERATION (ai_engine.js):
 *      → call buildFeedbackPromptBlock() to inject learned rules
 *        into the system prompt BEFORE calling the LLM
 *
 *   3. NIGHTLY SCHEDULED TASK (server.js):
 *      → call runLearningCycle() to process queued edits
 *        and extract new patterns
 *
 *   4. ADMIN DASHBOARD:
 *      → call getLearningsSummary() to show what the AI has learned
 */

const tracker       = require('./tracker');
const analyzer      = require('./analyzer');
const feedbackPrompt = require('./feedback_prompt');
const { logger }    = require('../utils/logger');

// ─────────────────────────────────────────────────────────────
// RE-EXPORT PUBLIC API
// ─────────────────────────────────────────────────────────────

module.exports = {
  // Data collection — call when staff sends a message
  captureEdit:              tracker.captureEdit,
  getEditStats:             tracker.getEditStats,

  // Prompt injection — call before every LLM generation
  buildFeedbackPromptBlock: feedbackPrompt.buildFeedbackPromptBlock,
  getActivePatterns:        feedbackPrompt.getActivePatterns,
  getLearningsSummary:      feedbackPrompt.getLearningsSummary,
  invalidatePatternCache:   feedbackPrompt.invalidatePatternCache,

  // Scheduled learning cycle — call nightly
  runLearningCycle,
};

// ─────────────────────────────────────────────────────────────
// RUN LEARNING CYCLE
// Full nightly analysis: analyze edits, extract patterns,
// promote strong patterns to active.
// ─────────────────────────────────────────────────────────────

async function runLearningCycle(db, tenantId = 'default') {
  logger.info('Learning cycle starting', { tenant_id: tenantId });

  try {
    const result = await analyzer.runAnalysis(db, tenantId);

    // Invalidate prompt cache so next LLM call gets fresh patterns
    feedbackPrompt.invalidatePatternCache(tenantId);

    logger.info('Learning cycle complete', {
      tenant_id:          tenantId,
      patterns_found:     result.patterns_found,
      patterns_promoted:  result.patterns_promoted,
    });

    return result;
  } catch (err) {
    logger.error('Learning cycle error', { tenant_id: tenantId, error: err.message });
    return { patterns_found: 0, patterns_promoted: 0, error: err.message };
  }
}
