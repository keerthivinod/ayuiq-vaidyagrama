/**
 * AyuIQ — Sentiment & Urgency Detector
 *
 * Analyses every patient message for emotional tone and urgency.
 * Distressed patients get flagged immediately to staff.
 *
 * Labels:
 *   positive   — enthusiastic, grateful, excited
 *   neutral    — informational, factual
 *   concerned  — worried, hesitant, uncertain
 *   distressed — frustrated, desperate, urgent, mentions pain/crisis
 *   angry      — complaints, aggressive tone
 *
 * If distressed or angry: creates HIGH priority notification regardless
 * of autonomy tier.
 *
 * Public API:
 *   analyseSentiment(text)        → { label, score, flags }
 *   shouldEscalateForSentiment(result) → boolean
 */

const { config } = require('../config');
const { logger } = require('../utils/logger');

// Fast keyword-based pre-filter (no LLM needed for obvious cases)
const DISTRESS_KEYWORDS = [
  'urgent', 'immediately', 'asap', 'emergency', 'critical',
  'desperate', 'dying', 'unbearable', 'cannot take it', 'last option',
  'please help', 'no one is responding', 'been waiting', 'very frustrated',
];
const ANGER_KEYWORDS = [
  'unacceptable', 'disgraceful', 'pathetic', 'horrible', 'worst',
  'scam', 'cheated', 'lied', 'false promises', 'demand refund',
  'will not recommend', 'legal action',
];
const POSITIVE_KEYWORDS = [
  'thank you', 'thanks', 'wonderful', 'amazing', 'beautiful', 'excellent',
  'looking forward', 'excited', 'great', 'fantastic', 'bless',
];

// ─────────────────────────────────────────────────────────────
// KEYWORD MATCHER
//
// Matches a keyword or multi-word phrase only at word boundaries, so
// 'lied' does not fire on 'replied' and 'great' does not fire on
// 'greatly'. Regex specials in the keyword list are escaped.
// ─────────────────────────────────────────────────────────────

const keywordRegexCache = new Map();

function keywordRegex(keyword) {
  let re = keywordRegexCache.get(keyword);
  if (!re) {
    const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    re = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i');
    keywordRegexCache.set(keyword, re);
  }
  return re;
}

function matchKeywords(lowerText, keywords) {
  return keywords.filter(kw => keywordRegex(kw).test(lowerText));
}

// ─────────────────────────────────────────────────────────────
// ANALYSE SENTIMENT
// Uses keyword matching first, LLM only when ambiguous.
// ─────────────────────────────────────────────────────────────

async function analyseSentiment(text) {
  if (!text || text.trim().length < 5) {
    return { label: 'neutral', score: 0.5, flags: [] };
  }

  const lower = text.toLowerCase();
  const flags = [];

  // Fast keyword checks — word-boundary matched.
  //
  // These previously used String.includes(), which matches inside other
  // words: "nobody has replied to me" tripped the anger keyword 'lied',
  // and "great" matched inside "greatly". Misclassifying a calm patient as
  // angry pushes their case into urgent escalation and distorts the
  // sentiment metrics staff use to prioritise, so this must be exact.
  const distressHits = matchKeywords(lower, DISTRESS_KEYWORDS);
  const angerHits    = matchKeywords(lower, ANGER_KEYWORDS);
  const positiveHits = matchKeywords(lower, POSITIVE_KEYWORDS);

  if (angerHits.length >= 1) {
    angerHits.forEach(kw => flags.push(`anger:${kw}`));
    return { label: 'angry', score: 0.85, flags };
  }

  if (distressHits.length >= 1) {
    distressHits.forEach(kw => flags.push(`distress:${kw}`));
    return { label: 'distressed', score: 0.80, flags };
  }

  if (positiveHits.length >= 2) {
    return { label: 'positive', score: 0.85, flags };
  }

  // Check for concern indicators (softer signals)
  const concernWords = ['worried', 'not sure', 'unsure', 'nervous', 'afraid', 'scared', 'anxious', 'concerned'];
  const concernHits  = matchKeywords(lower, concernWords);
  if (concernHits.length >= 1) {
    concernHits.forEach(kw => flags.push(`concern:${kw}`));
    return { label: 'concerned', score: 0.65, flags };
  }

  // If text is long and has multiple !! or ALL CAPS — use LLM
  const capsRatio = (text.match(/[A-Z]/g) || []).length / Math.max(text.length, 1);
  const exclamations = (text.match(/!/g) || []).length;
  const needsLLM = text.length > 100 || capsRatio > 0.4 || exclamations >= 3;

  if (needsLLM && require('../utils/llm_client').isChatAvailable()) {
    return await llmSentiment(text);
  }

  return { label: 'neutral', score: 0.6, flags };
}

async function llmSentiment(text) {
  try {
    const { getChatClient, resolveModel } = require('../utils/llm_client');
    const client = getChatClient();
    if (!client) return null;

    const r = await client.chat.completions.create({
      model:       resolveModel('fast'),
      temperature: 0,
      max_tokens:  30,
      messages: [{
        role: 'user',
        content: `Classify the sentiment of this patient message. Reply with ONLY one word: positive, neutral, concerned, distressed, or angry.\n\nMessage: "${text.slice(0, 400)}"`,
      }],
    });

    const label = r.choices[0].message.content.trim().toLowerCase().replace(/[^a-z]/g, '');
    const validLabels = ['positive', 'neutral', 'concerned', 'distressed', 'angry'];
    return {
      label: validLabels.includes(label) ? label : 'neutral',
      score: 0.80,
      flags: ['llm_detected'],
    };
  } catch (err) {
    logger.debug('LLM sentiment failed', { error: err.message });
    return { label: 'neutral', score: 0.5, flags: [] };
  }
}

// ─────────────────────────────────────────────────────────────
// SHOULD ESCALATE FOR SENTIMENT
// Returns true if the sentiment warrants immediate staff attention
// regardless of the AI's confidence score.
// ─────────────────────────────────────────────────────────────

function shouldEscalateForSentiment(result) {
  return result.label === 'distressed' || result.label === 'angry';
}

// ─────────────────────────────────────────────────────────────
// STORE SENTIMENT ON MESSAGE
// ─────────────────────────────────────────────────────────────

async function storeSentiment(db, messageId, sentimentResult) {
  if (!db || !messageId) return;
  try {
    await db.query(
      'UPDATE messages SET sentiment_score = $1, sentiment_label = $2 WHERE id = $3',
      [sentimentResult.score, sentimentResult.label, messageId]
    );
  } catch { /* non-fatal */ }
}

module.exports = { analyseSentiment, shouldEscalateForSentiment, storeSentiment };
