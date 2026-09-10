/**
 * Persona Classifier & Lead Priority Scorer
 * Classifies patient inquiries into persona types and assigns priority scores.
 */

// ============================================================
// PERSONA CLASSIFICATION
// ============================================================

const PERSONA_SIGNALS = {
  'SERIOUS ADMISSION': {
    intents: ['admission_inquiry', 'room_availability'],
    entity_keys: ['arrival_date_raw', 'stay_duration_days', 'health_condition'],
    min_score: 4,
  },
  'CONSULTATION FIRST': {
    intents: ['consultation_request', 'treatment_info'],
    entity_keys: ['health_condition'],
    min_score: 2,
  },
  'PRICE COMPARISON': {
    intents: ['pricing_inquiry'],
    entity_keys: [],
    min_score: 1,
  },
  'GENERAL AYURVEDA INTEREST': {
    intents: ['general_inquiry', 'treatment_info'],
    entity_keys: [],
    min_score: 0,
  },
  'LONG TERM PLANNING': {
    intents: ['admission_inquiry'],
    entity_keys: ['arrival_date_raw'],
    min_score: 2,
  },
};

function classifyPersona(analysis) {
  const { intents, entities } = analysis;
  const scores = {};

  for (const [persona, config] of Object.entries(PERSONA_SIGNALS)) {
    let score = 0;

    // Score based on matching intents
    for (const intent of config.intents) {
      if (intents.includes(intent)) score += 2;
    }

    // Score based on entity presence
    for (const key of config.entity_keys) {
      if (entities[key]) score += 2;
    }

    scores[persona] = score;
  }

  // Special rules
  // If stay duration > 28 days mentioned far in future → LONG TERM PLANNING
  if (entities.stay_duration_days && entities.stay_duration_days > 28) {
    scores['LONG TERM PLANNING'] += 3;
  }

  // If only pricing intent and no health condition → PRICE COMPARISON
  if (intents.length === 1 && intents[0] === 'pricing_inquiry' && !entities.health_condition) {
    scores['PRICE COMPARISON'] += 4;
  }

  // Find highest scoring persona
  let bestPersona = 'GENERAL AYURVEDA INTEREST';
  let bestScore = 0;

  for (const [persona, score] of Object.entries(scores)) {
    if (score > bestScore && score >= PERSONA_SIGNALS[persona].min_score) {
      bestScore = score;
      bestPersona = persona;
    }
  }

  return {
    persona: bestPersona,
    confidence: Math.min(bestScore / 10, 1.0),
    all_scores: scores,
  };
}

// ============================================================
// LEAD PRIORITY SCORING
// ============================================================

const PRIORITY_WEIGHTS = {
  arrival_date_mentioned: 3,
  stay_duration_mentioned: 3,
  health_condition_explained: 2,
  room_availability_question: 2,
  payment_inquiry: 3,
  has_phone: 1,
  has_email: 1,
  has_country: 1,
  has_age: 1,
  is_follow_up: 2,
  payment_detected: 4,
  has_attachments: 1,
};

function scorePriority(analysis, followUpCount = 0) {
  let score = 0;
  const { intents, entities, payment, has_attachments } = analysis;

  if (entities.arrival_date_raw) score += PRIORITY_WEIGHTS.arrival_date_mentioned;
  if (entities.stay_duration_days) score += PRIORITY_WEIGHTS.stay_duration_mentioned;
  if (entities.health_condition) score += PRIORITY_WEIGHTS.health_condition_explained;
  if (intents.includes('room_availability')) score += PRIORITY_WEIGHTS.room_availability_question;
  if (intents.includes('pricing_inquiry')) score += PRIORITY_WEIGHTS.payment_inquiry;
  if (entities.phone) score += PRIORITY_WEIGHTS.has_phone;
  if (entities.email) score += PRIORITY_WEIGHTS.has_email;
  if (entities.country) score += PRIORITY_WEIGHTS.has_country;
  if (entities.age) score += PRIORITY_WEIGHTS.has_age;
  if (intents.includes('follow_up')) score += PRIORITY_WEIGHTS.is_follow_up;
  if (followUpCount > 1) score += followUpCount; // Multiple follow-ups boost priority
  if (payment && payment.detected) score += PRIORITY_WEIGHTS.payment_detected;
  if (has_attachments) score += PRIORITY_WEIGHTS.has_attachments;

  let priority;
  if (score >= 8) priority = 'HIGH';
  else if (score >= 4) priority = 'MEDIUM';
  else priority = 'LOW';

  // ── Clinical and relationship overrides ────────────────────
  //
  // Everything above scores how *qualified a lead* the message is:
  // arrival dates, budget signals, contact details. None of it measures
  // risk. A patient writing "tightness in my chest, my left arm is numb"
  // supplies no dates, no budget and no phone number, so it scored 0 and
  // was filed LOW — below someone asking about room rates. In a queue
  // sorted by priority, the emergency sinks to the bottom.
  //
  // These intents set a floor regardless of lead quality.
  let reason = null;

  if (intents.includes('emergency')) {
    priority = 'CRITICAL';
    reason = 'Possible medical emergency — clinical urgency overrides lead scoring';
  } else if (intents.includes('medical_advice') || intents.includes('complaint')) {
    if (priority !== 'HIGH') reason = `Raised to HIGH: ${intents.includes('complaint') ? 'complaint' : 'clinical question'} needs a person`;
    priority = 'HIGH';
  } else if (intents.includes('refund_request')) {
    if (priority !== 'HIGH') reason = 'Raised to HIGH: money is in dispute';
    priority = 'HIGH';
  }

  return {
    priority,
    priority_reason: reason,
    score,
    max_possible: Object.values(PRIORITY_WEIGHTS).reduce((a, b) => a + b, 0),
    signals_matched: score,
  };
}

// ============================================================
// COMBINED ANALYSIS
// ============================================================

function classifyAndScore(messageAnalysis, followUpCount = 0) {
  const persona = classifyPersona(messageAnalysis);
  const priority = scorePriority(messageAnalysis, followUpCount);

  return {
    persona: persona.persona,
    persona_confidence: persona.confidence,
    persona_scores: persona.all_scores,
    priority: priority.priority,
    priority_reason: priority.priority_reason,
    priority_score: priority.score,
    priority_signals: priority.signals_matched,
  };
}

module.exports = { classifyPersona, scorePriority, classifyAndScore };
