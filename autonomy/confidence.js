/**
 * AyuIQ — Confidence Scorer
 *
 * Produces a 0–100 confidence score for an AI-generated draft.
 * Higher score = safer to auto-send without human review.
 *
 * Score is a weighted sum of five independent signals:
 *
 *   Intent type         (30 pts) — Is this a safe/simple intent?
 *   KB match quality    (20 pts) — Was the answer grounded in verified KB?
 *   Entity completeness (20 pts) — Do we have enough patient context?
 *   Message complexity  (15 pts) — Single clear question vs multi-topic?
 *   Draft quality       (15 pts) — Does the draft itself look confident?
 *
 * Public API:
 *   scoreConfidence(params) → { score, breakdown, reasons }
 */

// ─────────────────────────────────────────────────────────────
// INTENT WEIGHTS
// How safe is it to auto-reply to this type of intent?
// Scale: 0 (never auto-send) → 10 (always safe to auto-send)
// ─────────────────────────────────────────────────────────────

const INTENT_SAFETY = {
  // High safety — factual, no commitment, no personal medical advice
  faq:                    10,
  general_info:           10,
  travel_info:            9,
  logistics_query:        9,
  accommodation_query:    8,
  dietary_query:          8,
  pricing_inquiry:        7,   // Safe but prices need care
  treatment_inquiry:      7,
  schedule_inquiry:       8,

  // Medium safety — needs some context, some risk
  consultation_request:   5,
  availability_check:     5,
  follow_up_inquiry:      6,
  arrival_update:         6,

  // Low safety — commitments, money, clinical decisions
  booking_request:        2,
  booking_confirmation:   0,
  payment_query:          1,
  payment_confirmation:   0,
  medical_advice:         0,
  complaint:              0,
  emergency:              0,
  refund_request:         0,

  // Names emitted by message_analyzer.js.
  //
  // The matrix and the analyser were written against different intent
  // vocabularies: only four names overlapped, so admission, room, travel,
  // taxi, treatment and follow-up messages all fell through to the
  // conservative `?? 3` default below. Every one of them scored as though
  // it were risky, which is why nothing could ever earn auto-send.
  admission_inquiry:      6,
  room_availability:      5,
  treatment_info:         7,
  follow_up:              6,
  travel_details:         9,
  taxi_request:           8,

  // Unknown — be conservative
  general_inquiry:        4,
  unknown:                3,
};

// ─────────────────────────────────────────────────────────────
// SCORE CONFIDENCE
//
// Params:
//   intents        — string[] detected intents (from session/classifier)
//   kbChunks       — RAG chunks used (from memory recall)
//   patientProfile — key_facts + learned_preferences merged object
//   messageText    — raw patient message text
//   draftText      — the AI-generated draft
//   isNewPatient   — boolean: first message ever from this patient?
//   caseStatus     — current case status string
//
// Returns:
//   { score, breakdown, reasons, is_auto_eligible }
// ─────────────────────────────────────────────────────────────

function scoreConfidence({
  intents          = [],
  kbChunks         = [],
  patientProfile   = {},
  messageText      = '',
  draftText        = '',
  isNewPatient     = false,
  caseStatus       = 'inquiry',
} = {}) {
  const breakdown = {};
  const reasons   = [];

  // ── 1. Intent score (30 pts) ──────────────────────────────
  // Hard block: any blocking intent forces entire score to 0 immediately
  const blockingIntents = intents.filter(i => (INTENT_SAFETY[i] ?? 3) <= 1);
  if (blockingIntents.length > 0) {
    reasons.push(`Blocking intent(s) detected: ${blockingIntents.join(', ')} — auto-send blocked`);
    return {
      score: 0,
      breakdown: { intent: 0, kb: 0, entity: 0, complexity: 0, draft: 0 },
      reasons,
      is_auto_eligible: false,
    };
  }

  const intentScore = scoreIntents(intents, reasons);
  breakdown.intent = intentScore;

  // ── 2. KB match quality (20 pts) ─────────────────────────
  const kbScore = scoreKBMatch(kbChunks, reasons);
  breakdown.kb = kbScore;

  // ── 3. Entity completeness (20 pts) ──────────────────────
  const entityScore = scoreEntityCompleteness(patientProfile, caseStatus, reasons);
  breakdown.entity = entityScore;

  // ── 4. Message complexity (15 pts) ───────────────────────
  const complexityScore = scoreMessageComplexity(messageText, reasons);
  breakdown.complexity = complexityScore;

  // ── 5. Draft quality (15 pts) ────────────────────────────
  const draftScore = scoreDraftQuality(draftText, reasons);
  breakdown.draft = draftScore;

  // ── Hard block: the draft undermines itself ───────────────
  //
  // Draft quality is worth at most 15 of 100 points, which is not enough
  // to stop a hedging draft when every other signal is strong. A draft
  // reading "I am not sure. I cannot confirm. Please verify with our
  // team." scored 94 and was therefore auto-send eligible.
  //
  // Two cases must block outright rather than deduct:
  //
  //   Self-doubt   — the model is telling us it does not know. Sending
  //                  that unreviewed gives an unwell person a non-answer
  //                  in the hospital's voice.
  //   Self-escalation — the draft promises a human will make contact.
  //                  Auto-sending it creates a commitment nobody is
  //                  scheduled to keep, and the patient stops chasing.
  const selfUndermining = detectSelfUnderminingDraft(draftText);
  if (selfUndermining) {
    reasons.push(`Draft undermines itself (${selfUndermining}) — auto-send blocked, routed to staff`);
    return {
      score: Math.min(
        scoreIntents(intents, []) + kbScore + entityScore + complexityScore + draftScore,
        SUGGEST_CEILING
      ),
      breakdown,
      reasons,
      is_auto_eligible: false,
    };
  }

  // ── Penalties ─────────────────────────────────────────────
  let penalty = 0;

  if (isNewPatient) {
    penalty += 20;
    reasons.push('New patient: first interaction (−20)');
  }

  if (['booking', 'travel_preparation', 'treatment_stay'].includes(caseStatus)) {
    // These stages often involve commitments — be more careful
    penalty += 5;
    reasons.push(`Case stage "${caseStatus}" requires care (−5)`);
  }

  // ── Final score ───────────────────────────────────────────
  const raw = intentScore + kbScore + entityScore + complexityScore + draftScore - penalty;
  const score = Math.max(0, Math.min(100, Math.round(raw)));

  return {
    score,
    breakdown,
    reasons,
    is_auto_eligible: score >= 92,
  };
}

// ─────────────────────────────────────────────────────────────
// SELF-UNDERMINING DRAFT DETECTION
//
// Returns a short reason string when the draft should never be sent
// without human review, or null when it is fine.
//
// These are cases where the model has effectively said "do not trust
// this answer". No amount of KB grounding or profile completeness
// compensates, so this is a gate rather than a score component.
// ─────────────────────────────────────────────────────────────

// Highest score a blocked draft may carry. Keeps it in the 'suggest'
// band so staff still see a useful starting point, while staying below
// any sane auto-send threshold.
const SUGGEST_CEILING = 85;

const SELF_DOUBT_PHRASES = [
  "i'm not sure", 'i am not sure', "i'm not certain", 'i am not certain',
  "i don't know", 'i do not know', 'not certain', 'unsure',
  'cannot confirm', 'can not confirm', "can't confirm", 'unable to confirm',
  'please verify', 'please confirm with', 'i would need to check',
  "i'll need to check", 'i will need to check', 'i cannot say',
];

const SELF_ESCALATION_PHRASES = [
  'our admissions team will contact', 'our team will contact',
  'staff will reach out', 'someone will get back to you',
  'will be in touch shortly', 'will get back to you shortly',
  'a colleague will', 'we will call you', 'someone will call you',
  'our team will confirm', 'check with our team', 'verify with our team',
];

function containsPhrase(text, phrases) {
  return phrases.find(p => text.includes(p)) || null;
}

function detectSelfUnderminingDraft(draft) {
  if (!draft || typeof draft !== 'string') return null;
  const lower = draft.toLowerCase();

  const doubt = containsPhrase(lower, SELF_DOUBT_PHRASES);
  if (doubt) return `expresses uncertainty: "${doubt}"`;

  const escalation = containsPhrase(lower, SELF_ESCALATION_PHRASES);
  if (escalation) return `promises human follow-up: "${escalation}"`;

  return null;
}

// ─────────────────────────────────────────────────────────────
// INTENT SCORER
// Takes the highest-safety intent (best-case) but penalises
// if any dangerous intent is present at all.
// ─────────────────────────────────────────────────────────────

function scoreIntents(intents, reasons) {
  if (!intents || intents.length === 0) {
    reasons.push('No intents detected (conservative score)');
    return 12; // 40% of 30
  }

  // Check for any blocking intents
  const blockingIntents = intents.filter(i => (INTENT_SAFETY[i] ?? 3) <= 1);
  if (blockingIntents.length > 0) {
    reasons.push(`Blocking intent(s) detected: ${blockingIntents.join(', ')}`);
    return 0;
  }

  // Take the lowest-safety intent (worst case wins).
  //
  // The reason line must name that intent, not intents[0]. Reporting the
  // first-detected intent alongside the minimum score told reviewers that
  // "travel_details" scored 4/10 when travel_details is 9 and the 4 came
  // from a co-detected general_inquiry — sending anyone auditing a
  // decision to the wrong place.
  let governing = intents[0];
  let minSafety = 10;
  for (const intent of intents) {
    const safety = INTENT_SAFETY[intent] ?? 3;
    if (safety < minSafety) { minSafety = safety; governing = intent; }
  }

  const score = Math.round((minSafety / 10) * 30);
  reasons.push(
    intents.length > 1
      ? `Lowest-safety intent "${governing}" → safety ${minSafety}/10 (of ${intents.length} detected)`
      : `Intent "${governing}" → safety ${minSafety}/10`
  );
  return score;
}

// ─────────────────────────────────────────────────────────────
// KB MATCH QUALITY SCORER
// High similarity = answer is grounded in verified hospital KB.
// No KB chunks = AI might be hallucinating.
// ─────────────────────────────────────────────────────────────

function scoreKBMatch(kbChunks, reasons) {
  if (!kbChunks || kbChunks.length === 0) {
    reasons.push('No KB chunks retrieved — answer may not be grounded');
    return 6; // 30% of 20
  }

  const avgSimilarity = kbChunks.reduce((sum, c) => sum + (c.similarity || 0), 0) / kbChunks.length;

  let score;
  if (avgSimilarity >= 0.85)      { score = 20; reasons.push(`Strong KB match (avg similarity ${avgSimilarity.toFixed(2)})`); }
  else if (avgSimilarity >= 0.75) { score = 16; reasons.push(`Good KB match (avg similarity ${avgSimilarity.toFixed(2)})`); }
  else if (avgSimilarity >= 0.65) { score = 12; reasons.push(`Moderate KB match (avg similarity ${avgSimilarity.toFixed(2)})`); }
  else                             { score = 7;  reasons.push(`Weak KB match (avg similarity ${avgSimilarity.toFixed(2)})`); }

  // Bonus for keyword-matched chunks (less reliable than vector)
  const keywordOnly = kbChunks.every(c => c.method === 'keyword' || c.method === 'ilike');
  if (keywordOnly) {
    score = Math.max(0, score - 4);
    reasons.push('KB match via keyword only (−4)');
  }

  return score;
}

// ─────────────────────────────────────────────────────────────
// ENTITY COMPLETENESS SCORER
// The more we know about the patient, the more confident we
// can be that the response is correctly personalised.
// ─────────────────────────────────────────────────────────────

function scoreEntityCompleteness(profile, caseStatus, reasons) {
  const facts = { ...(profile.key_facts || profile), ...(profile.learned_preferences || {}) };
  const known = Object.keys(facts).filter(k => facts[k] !== null && facts[k] !== undefined);

  if (known.length === 0) {
    reasons.push('No patient facts known yet');
    return 5;
  }

  // Key facts that matter most for personalisation
  const highValueFacts = ['patient_name', 'health_condition', 'arrival_date', 'country'];
  const presentHighValue = highValueFacts.filter(k => facts[k]).length;
  const highValueRatio   = presentHighValue / highValueFacts.length;

  const score = Math.round(5 + (highValueRatio * 15)); // 5–20 range
  reasons.push(`Patient profile: ${known.length} facts known (${presentHighValue}/${highValueFacts.length} key facts)`);
  return score;
}

// ─────────────────────────────────────────────────────────────
// MESSAGE COMPLEXITY SCORER
// Single clear question = high score. Multi-topic, ambiguous,
// or very long messages = lower score (more chance of misfire).
// ─────────────────────────────────────────────────────────────

function scoreMessageComplexity(text, reasons) {
  if (!text) return 8;

  const words      = text.trim().split(/\s+/).length;
  const sentences  = text.split(/[.!?]+/).filter(s => s.trim().length > 0).length;
  const questions  = (text.match(/\?/g) || []).length;

  // Penalise long messages (likely complex / multi-topic)
  let score = 15;

  if (words > 200) {
    score -= 8;
    reasons.push('Long message (>200 words) — higher complexity');
  } else if (words > 100) {
    score -= 4;
    reasons.push('Medium-length message (>100 words)');
  }

  if (questions >= 3) {
    score -= 5;
    reasons.push(`Multiple questions (${questions}) in one message`);
  } else if (questions === 0 && sentences <= 2) {
    score += 2;
    reasons.push('Short, direct statement — simple to answer');
  }

  return Math.max(0, Math.min(15, score));
}

// ─────────────────────────────────────────────────────────────
// DRAFT QUALITY SCORER
// Detects hedging language, missing details, or signs the LLM
// was uncertain. Low-quality drafts shouldn't be auto-sent.
// ─────────────────────────────────────────────────────────────

function scoreDraftQuality(draft, reasons) {
  // Type-check before measuring. `!draft || draft.length < 20` passed for a
  // number (no .length, so the comparison was false), and the next line
  // threw "draft.toLowerCase is not a function" — taking down the whole
  // scoring path for that message.
  if (typeof draft !== 'string' || draft.trim().length < 20) {
    reasons.push('Draft is too short, empty, or not text');
    return 0;
  }

  const draftLower = draft.toLowerCase();
  let score = 15;

  // Penalty: hedging / uncertainty language
  const hedgePhrases = [
    'i\'m not sure', 'i am not sure', 'i don\'t know', 'i do not know',
    'cannot confirm', 'unable to confirm', 'not certain', 'please verify',
    'check with our team', 'our team will confirm', 'i\'ll need to check',
  ];
  const hedgeCount = hedgePhrases.filter(p => draftLower.includes(p)).length;
  if (hedgeCount >= 2) {
    score -= 8;
    reasons.push(`Draft contains ${hedgeCount} hedging phrases`);
  } else if (hedgeCount === 1) {
    score -= 4;
    reasons.push('Draft contains hedging language');
  }

  // Penalty: draft explicitly escalates to staff
  const escalationPhrases = [
    'our admissions team will contact', 'staff will reach out',
    'someone will get back to you', 'will be in touch shortly',
  ];
  const hasEscalation = escalationPhrases.some(p => draftLower.includes(p));
  if (hasEscalation) {
    score -= 6;
    reasons.push('Draft itself is escalating to staff — not suitable for auto-send');
  }

  // Penalty: mentions pricing specifics without confidence
  if (draftLower.includes('price') || draftLower.includes('cost') || draftLower.includes('rate')) {
    if (!draftLower.includes('approximate') && !draftLower.includes('starting from')) {
      score -= 3;
      reasons.push('Draft references pricing — requires care');
    }
  }

  // Bonus: warm personal greeting (sign of a well-formed draft)
  if (/dear\s+\w+|namaste|hello\s+\w+/.test(draftLower)) {
    score = Math.min(15, score + 2);
  }

  return Math.max(0, Math.min(15, score));
}

module.exports = { scoreConfidence, INTENT_SAFETY };
