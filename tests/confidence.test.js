/**
 * Autonomy confidence scorer — clinical safety rules.
 *
 * This is the component that decides whether an AI-generated message is
 * sent to an unwell person with no human in the loop. The hard blocks
 * asserted here are the ones that must never regress: a change that lets
 * medical advice, an emergency, or a payment confirmation auto-send is a
 * patient-safety failure, not a bug.
 */

'use strict';

const { scoreConfidence, INTENT_SAFETY } = require('../autonomy/confidence');

const AUTO_SEND_THRESHOLD = 92;

// A deliberately ideal input: strong KB grounding, complete profile,
// simple question, well-formed draft. Used to prove that the blocks below
// are what stop auto-send, not incidental weakness in the inputs.
function idealParams(overrides = {}) {
  return {
    intents: ['faq'],
    kbChunks: [
      { similarity: 0.95, method: 'vector' },
      { similarity: 0.92, method: 'vector' },
    ],
    patientProfile: {
      key_facts: {
        patient_name: 'Anna Brown',
        health_condition: 'chronic back pain',
        arrival_date: '2027-03-01',
        country: 'UK',
      },
    },
    messageText: 'What time is breakfast served?',
    draftText: 'Dear Anna, breakfast is served between 7:30 and 9:00 am in the dining hall. Warm regards, Admissions Team',
    isNewPatient: false,
    caseStatus: 'inquiry',
    ...overrides,
  };
}

describe('clinical hard blocks', () => {
  // Each of these must score exactly 0 and be ineligible regardless of
  // how favourable every other signal is.
  const blockedIntents = [
    'medical_advice',
    'emergency',
    'complaint',
    'refund_request',
    'payment_confirmation',
    'booking_confirmation',
    'payment_query',
  ];

  test.each(blockedIntents)('intent "%s" can never auto-send', (intent) => {
    const result = scoreConfidence(idealParams({ intents: [intent] }));

    expect(result.score).toBe(0);
    expect(result.is_auto_eligible).toBe(false);
  });

  test('a blocking intent poisons an otherwise safe intent set', () => {
    // "Where is the hospital, and should I stop my blood pressure tablets?"
    const result = scoreConfidence(idealParams({
      intents: ['travel_info', 'faq', 'medical_advice'],
    }));

    expect(result.score).toBe(0);
    expect(result.is_auto_eligible).toBe(false);
    expect(result.reasons.join(' ')).toMatch(/medical_advice/);
  });

  test('every intent in the safety table is scored, with unknowns treated conservatively', () => {
    for (const [intent, safety] of Object.entries(INTENT_SAFETY)) {
      expect(typeof safety).toBe('number');
      expect(safety).toBeGreaterThanOrEqual(0);
      expect(safety).toBeLessThanOrEqual(10);
    }

    // An intent nobody has classified must not be treated as safe.
    const unknown = scoreConfidence(idealParams({ intents: ['some_new_unmapped_intent'] }));
    expect(unknown.score).toBeLessThan(AUTO_SEND_THRESHOLD);
  });
});

describe('caution signals', () => {
  test('a first-time patient is never auto-answered', () => {
    // The system knows nothing about them, so it cannot personalise safely.
    const result = scoreConfidence(idealParams({ isNewPatient: true }));

    expect(result.is_auto_eligible).toBe(false);
    expect(result.reasons.join(' ')).toMatch(/New patient/i);
  });

  test('an ungrounded answer scores below the auto-send threshold', () => {
    // No KB chunks means the model may be inventing hospital specifics.
    const result = scoreConfidence(idealParams({ kbChunks: [] }));

    expect(result.score).toBeLessThan(AUTO_SEND_THRESHOLD);
    expect(result.reasons.join(' ')).toMatch(/not be grounded/i);
  });

  test('a draft that hedges is not auto-sent', () => {
    const result = scoreConfidence(idealParams({
      draftText: 'Dear Anna, I am not sure about that. I cannot confirm the details. Please verify with our team.',
    }));

    expect(result.score).toBeLessThan(AUTO_SEND_THRESHOLD);
  });

  test('a draft that promises human follow-up is not auto-sent', () => {
    // Auto-sending "our team will contact you" produces a promise nobody
    // is scheduled to keep.
    const result = scoreConfidence(idealParams({
      draftText: 'Dear Anna, thank you for your message. Our admissions team will contact you shortly with the details.',
    }));

    expect(result.score).toBeLessThan(AUTO_SEND_THRESHOLD);
  });

  test('an empty or trivially short draft scores zero on draft quality', () => {
    const result = scoreConfidence(idealParams({ draftText: 'ok' }));

    expect(result.breakdown.draft).toBe(0);
    expect(result.is_auto_eligible).toBe(false);
  });

  test('a long multi-question message reduces confidence', () => {
    const complex = scoreConfidence(idealParams({
      messageText: 'Hello. '.repeat(60) + ' What is the cost? When can I come? Do you treat psoriasis? Is a visa needed?',
    }));
    const simple = scoreConfidence(idealParams());

    expect(complex.score).toBeLessThan(simple.score);
  });

  test('keyword-only KB matches are trusted less than vector matches', () => {
    const keywordOnly = scoreConfidence(idealParams({
      kbChunks: [{ similarity: 0.95, method: 'keyword' }],
    }));
    const vector = scoreConfidence(idealParams({
      kbChunks: [{ similarity: 0.95, method: 'vector' }],
    }));

    expect(keywordOnly.breakdown.kb).toBeLessThan(vector.breakdown.kb);
  });

  test('commitment-heavy case stages are penalised', () => {
    const booking = scoreConfidence(idealParams({ caseStatus: 'booking' }));
    const inquiry = scoreConfidence(idealParams({ caseStatus: 'inquiry' }));

    expect(booking.score).toBeLessThan(inquiry.score);
  });
});

describe('scoring contract', () => {
  test('score is always bounded to 0..100', () => {
    const inputs = [
      idealParams(),
      idealParams({ intents: [], kbChunks: [], patientProfile: {}, draftText: '', messageText: '' }),
      idealParams({ isNewPatient: true, caseStatus: 'treatment_stay', kbChunks: [] }),
      {},
    ];

    for (const input of inputs) {
      const { score } = scoreConfidence(input);
      expect(score).toBeGreaterThanOrEqual(0);
      expect(score).toBeLessThanOrEqual(100);
    }
  });

  test('handles being called with no arguments at all', () => {
    const result = scoreConfidence();

    expect(result.is_auto_eligible).toBe(false);
    expect(result.score).toBeGreaterThanOrEqual(0);
  });

  test('is_auto_eligible agrees with the documented threshold', () => {
    const result = scoreConfidence(idealParams());
    expect(result.is_auto_eligible).toBe(result.score >= AUTO_SEND_THRESHOLD);
  });

  test('always returns a reason trail for auditability', () => {
    // Staff must be able to see why the AI did or did not answer.
    const result = scoreConfidence(idealParams({ intents: ['emergency'] }));

    expect(Array.isArray(result.reasons)).toBe(true);
    expect(result.reasons.length).toBeGreaterThan(0);
  });
});

describe('self-undermining drafts are blocked outright', () => {
  // Draft quality is worth at most 15 of 100 points, which was not enough
  // to stop a hedging draft when every other signal was strong: a draft
  // reading "I am not sure. I cannot confirm. Please verify with our
  // team." scored 94 and was auto-send eligible. These are now gates.
  const selfDoubt = [
    "I'm not sure about that.",
    'I am not certain of the current rates.',
    'We cannot confirm availability for those dates.',
    'Please verify this with reception on arrival.',
    "I'll need to check that for you.",
  ];

  test.each(selfDoubt)('uncertainty blocks auto-send: %s', (sentence) => {
    const result = scoreConfidence(idealParams({
      draftText: `Dear Anna, thank you for writing. ${sentence} Warm regards, Admissions Team`,
    }));

    expect(result.is_auto_eligible).toBe(false);
    expect(result.reasons.join(' ')).toMatch(/undermines itself/);
  });

  const selfEscalation = [
    'Our admissions team will contact you shortly.',
    'Someone will get back to you within a day.',
    'A colleague will call you tomorrow.',
    'We will be in touch shortly with the details.',
  ];

  test.each(selfEscalation)('promised follow-up blocks auto-send: %s', (sentence) => {
    // Auto-sending this creates a commitment nobody is scheduled to keep,
    // and the patient stops chasing because they think a call is coming.
    const result = scoreConfidence(idealParams({
      draftText: `Dear Anna, thank you for writing. ${sentence} Warm regards, Admissions Team`,
    }));

    expect(result.is_auto_eligible).toBe(false);
    expect(result.reasons.join(' ')).toMatch(/undermines itself/);
  });

  test('a blocked draft still scores in the suggest band for staff', () => {
    // Staff should get a usable starting point, not a zero.
    const result = scoreConfidence(idealParams({
      draftText: 'Dear Anna, I am not sure about the exact rate. Warm regards, Admissions Team',
    }));

    expect(result.score).toBeGreaterThan(0);
    expect(result.score).toBeLessThanOrEqual(85);
  });

  test('a confident, complete draft is unaffected', () => {
    const result = scoreConfidence(idealParams());

    expect(result.reasons.join(' ')).not.toMatch(/undermines itself/);
    expect(result.is_auto_eligible).toBe(true);
  });

  test('handles a non-string draft without throwing', () => {
    expect(() => scoreConfidence(idealParams({ draftText: null }))).not.toThrow();
    expect(() => scoreConfidence(idealParams({ draftText: 12345 }))).not.toThrow();
  });
});

describe('pricing language', () => {
  test('an unqualified price statement reduces draft quality', () => {
    const bare = scoreConfidence(idealParams({
      messageText: 'What is the cost?',
      draftText: 'Dear Anna, the cost is 6500 rupees per day. Warm regards, Admissions Team',
    }));
    const qualified = scoreConfidence(idealParams({
      messageText: 'What is the cost?',
      draftText: 'Dear Anna, the approximate cost is starting from 6500 rupees per day. Warm regards, Admissions Team',
    }));

    expect(bare.breakdown.draft).toBeLessThan(qualified.breakdown.draft);
  });
});

describe('entity completeness', () => {
  test('an empty profile scores lower than a complete one', () => {
    const empty = scoreConfidence(idealParams({ patientProfile: {} }));
    const full = scoreConfidence(idealParams());

    expect(empty.breakdown.entity).toBeLessThan(full.breakdown.entity);
  });

  test('reads facts from learned_preferences as well as key_facts', () => {
    const merged = scoreConfidence(idealParams({
      patientProfile: {
        key_facts: { patient_name: 'Anna' },
        learned_preferences: { health_condition: 'back pain', country: 'UK', arrival_date: '2027-03-01' },
      },
    }));

    expect(merged.breakdown.entity).toBeGreaterThan(10);
  });

  test('accepts a flat profile object without a key_facts wrapper', () => {
    const flat = scoreConfidence(idealParams({
      patientProfile: { patient_name: 'Anna', country: 'UK' },
    }));

    expect(flat.breakdown.entity).toBeGreaterThan(5);
  });
});

describe('KB match banding', () => {
  test.each([
    ['strong',   0.95, 20],
    ['good',     0.80, 16],
    ['moderate', 0.70, 12],
    ['weak',     0.40, 7],
  ])('%s similarity scores %d KB points', (_label, similarity, expected) => {
    const result = scoreConfidence(idealParams({
      kbChunks: [{ similarity, method: 'vector' }],
    }));

    expect(result.breakdown.kb).toBe(expected);
  });

  test('a weak KB match cannot reach the auto-send threshold', () => {
    // Low similarity means the retrieved passages did not really answer
    // the question, so the model may be filling gaps from memory.
    const result = scoreConfidence(idealParams({
      kbChunks: [{ similarity: 0.4, method: 'vector' }],
    }));

    expect(result.is_auto_eligible).toBe(false);
  });

  test('missing similarity values are treated as zero, not as a match', () => {
    const result = scoreConfidence(idealParams({
      kbChunks: [{ method: 'vector' }],
    }));

    expect(result.breakdown.kb).toBe(7);
  });
});

describe('message complexity banding', () => {
  test('a message over 200 words is penalised more than one over 100', () => {
    const veryLong = scoreConfidence(idealParams({ messageText: 'word '.repeat(250) }));
    const long     = scoreConfidence(idealParams({ messageText: 'word '.repeat(150) }));
    const short    = scoreConfidence(idealParams({ messageText: 'Is parking available' }));

    expect(veryLong.breakdown.complexity).toBeLessThan(long.breakdown.complexity);
    expect(long.breakdown.complexity).toBeLessThan(short.breakdown.complexity);
  });

  test('three or more questions in one message is penalised', () => {
    const many = scoreConfidence(idealParams({
      messageText: 'What is the cost? When can I arrive? Do you treat arthritis?',
    }));
    const one = scoreConfidence(idealParams({
      messageText: 'What is the cost?',
    }));

    expect(many.breakdown.complexity).toBeLessThan(one.breakdown.complexity);
  });

  test('a short statement with no question earns the simplicity bonus', () => {
    const statement = scoreConfidence(idealParams({ messageText: 'I would like to come in March.' }));

    expect(statement.breakdown.complexity).toBe(15);
    expect(statement.reasons.join(' ')).toMatch(/Short, direct statement/);
  });

  test('an empty message does not crash the complexity scorer', () => {
    const result = scoreConfidence(idealParams({ messageText: '' }));
    expect(typeof result.breakdown.complexity).toBe('number');
  });
});

describe('intent scoring edge cases', () => {
  test('an empty intent list is scored conservatively, not optimistically', () => {
    const result = scoreConfidence(idealParams({ intents: [] }));

    expect(result.breakdown.intent).toBe(12);
    expect(result.reasons.join(' ')).toMatch(/No intents detected/);
  });

  test('the least safe intent in a set determines the score', () => {
    // "Where do I fly into, and can I book a room?" — booking is the
    // binding constraint, not travel_info.
    const mixed = scoreConfidence(idealParams({ intents: ['travel_info', 'booking_request'] }));
    const safeOnly = scoreConfidence(idealParams({ intents: ['travel_info'] }));

    expect(mixed.breakdown.intent).toBeLessThan(safeOnly.breakdown.intent);
  });
});
