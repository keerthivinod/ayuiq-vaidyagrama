/**
 * AyuIQ — Hard Rule Engine
 *
 * Hard rules OVERRIDE the confidence score in both directions:
 *
 *   BLOCK rules  → force tier to 'escalate' regardless of confidence
 *   ALLOW rules  → allow auto-send consideration (don't force escalate)
 *
 * Rules are evaluated in order. First matching BLOCK rule wins.
 * If no rule fires, the confidence score alone determines the tier.
 *
 * Each rule has:
 *   name        — unique identifier, stored in autonomy_decisions
 *   description — human-readable explanation for staff
 *   check(ctx)  — function returning true if this rule applies
 *   action      — 'block' | 'allow'
 *
 * Public API:
 *   evaluateRules(context) → { blocked, rule, reason }
 */

// ─────────────────────────────────────────────────────────────
// BLOCKING RULES
// If any of these fire → tier = 'escalate', no auto-send.
// Ordered from most critical to least.
// ─────────────────────────────────────────────────────────────

const BLOCK_RULES = [

  {
    name: 'emergency_keywords',
    description: 'Patient message contains emergency or distress keywords',
    check: ({ messageText }) => {
      const emergency = [
        'emergency', 'urgent', 'critical', 'dying', 'cannot breathe',
        'chest pain', 'heart attack', 'stroke', 'seizure', 'unconscious',
        'bleeding heavily', 'severe pain', 'call ambulance', 'help me',
      ];
      const lower = (messageText || '').toLowerCase();
      return emergency.some(kw => lower.includes(kw));
    },
  },

  {
    name: 'booking_confirmation',
    description: 'Message relates to confirming, modifying or cancelling a booking',
    check: ({ intents }) =>
      hasAnyIntent(intents, ['booking_confirmation', 'booking_cancellation', 'booking_modification']),
  },

  {
    name: 'payment_related',
    description: 'Message involves payments, refunds, or billing',
    check: ({ intents, messageText }) => {
      if (hasAnyIntent(intents, ['payment_query', 'payment_confirmation', 'refund_request'])) return true;
      const paymentKeywords = ['refund', 'paid', 'payment failed', 'charge', 'invoice', 'receipt'];
      const lower = (messageText || '').toLowerCase();
      return paymentKeywords.some(kw => lower.includes(kw));
    },
  },

  {
    name: 'medical_advice',
    description: 'Patient is asking for specific medical advice or diagnosis',
    check: ({ intents, messageText }) => {
      if (hasAnyIntent(intents, ['medical_advice'])) return true;
      const medicalKeywords = [
        'diagnose', 'diagnosis', 'is it safe for me', 'should i take',
        'can i take', 'drug interaction', 'contraindicated', 'my doctor said',
        'my test results', 'my reports show', 'prescribed',
      ];
      const lower = (messageText || '').toLowerCase();
      return medicalKeywords.some(kw => lower.includes(kw));
    },
  },

  {
    name: 'complaint',
    description: 'Patient is expressing a complaint or dissatisfaction',
    check: ({ intents, messageText }) => {
      if (hasAnyIntent(intents, ['complaint'])) return true;
      const complaintKeywords = [
        'complaint', 'disappointed', 'unhappy', 'not satisfied', 'bad experience',
        'rude', 'unprofessional', 'waste of money', 'demand refund', 'unacceptable',
      ];
      const lower = (messageText || '').toLowerCase();
      return complaintKeywords.some(kw => lower.includes(kw));
    },
  },

  {
    name: 'first_message_new_patient',
    description: 'First ever message from this patient — always needs a human welcome',
    check: ({ isNewPatient, sessionMessageCount }) =>
      isNewPatient === true && (sessionMessageCount || 0) <= 1,
  },

  {
    name: 'legal_or_liability',
    description: 'Message mentions legal, insurance, or liability concerns',
    check: ({ messageText }) => {
      const legalKeywords = [
        'lawyer', 'legal action', 'sue', 'lawsuit', 'insurance claim',
        'liability', 'negligence', 'compensation', 'court',
      ];
      const lower = (messageText || '').toLowerCase();
      return legalKeywords.some(kw => lower.includes(kw));
    },
  },

  {
    name: 'price_commitment',
    description: 'Draft commits to a specific price figure',
    check: ({ draftText }) => {
      // Matches things like "₹45,000" or "$1,200" or "INR 50000" in draft
      return /(?:₹|inr|usd|\$|eur)\s*[\d,]+/i.test(draftText || '');
    },
  },

  {
    name: 'availability_commitment',
    description: 'Draft commits to specific room or date availability',
    check: ({ draftText }) => {
      const commitPhrases = [
        'we have availability', 'room is available', 'confirmed availability',
        'your dates are confirmed', 'we can accommodate you on',
      ];
      const lower = (draftText || '').toLowerCase();
      return commitPhrases.some(p => lower.includes(p));
    },
  },

  {
    name: 'sensitive_health_info',
    description: 'Patient shared sensitive health details requiring careful handling',
    check: ({ messageText }) => {
      const sensitiveKeywords = [
        'hiv', 'cancer', 'mental health', 'depression', 'anxiety disorder',
        'psychiatric', 'addiction', 'alcohol', 'drug abuse', 'suicidal',
        'hepatitis', 'diabetes', 'pregnant', 'miscarriage',
      ];
      const lower = (messageText || '').toLowerCase();
      return sensitiveKeywords.some(kw => lower.includes(kw));
    },
  },

  {
    name: 'auto_send_master_disabled',
    description: 'Auto-send is disabled for this tenant',
    check: ({ autoSendEnabled }) => autoSendEnabled === false,
  },

];

// ─────────────────────────────────────────────────────────────
// EVALUATE RULES
// Returns the first blocking rule that fires, or null.
// ─────────────────────────────────────────────────────────────

function evaluateRules(context) {
  for (const rule of BLOCK_RULES) {
    try {
      if (rule.check(context)) {
        return {
          blocked: true,
          rule:    rule.name,
          reason:  rule.description,
        };
      }
    } catch (err) {
      // Rule evaluation errors are non-fatal
    }
  }

  return { blocked: false, rule: null, reason: null };
}

// ─────────────────────────────────────────────────────────────
// HELPER
// ─────────────────────────────────────────────────────────────

function hasAnyIntent(intents, targets) {
  if (!intents || !Array.isArray(intents)) return false;
  return targets.some(t => intents.includes(t));
}

module.exports = { evaluateRules, BLOCK_RULES };
