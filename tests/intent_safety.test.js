/**
 * Intent vocabulary and clinical hard-blocks.
 *
 * These tests exist because of a defect that made the safety story in the
 * documentation untrue in practice.
 *
 * `message_analyzer.js` and `autonomy/confidence.js` were written against
 * two different intent vocabularies. Of the analyser's ten intent names,
 * only four appeared in the safety matrix; the rest fell through to the
 * conservative `?? 3` default, so ordinary travel and accommodation
 * questions were scored as though they were risky and nothing could ever
 * earn auto-send.
 *
 * The more serious half: `emergency`, `medical_advice`, `complaint` and
 * `refund_request` carry safety 0 and hard-block auto-send, but the
 * analyser had no patterns for any of them. They were names the pipeline
 * could not produce, so the hard-blocks were unreachable on a real
 * message. A patient describing chest pain was classified
 * `general_inquiry`.
 *
 * If either half regresses, autonomy silently becomes unsafe rather than
 * visibly broken — which is exactly the kind of failure a test has to
 * catch.
 */

'use strict';

const { detectIntents, analyzeMessage } = require('../message_analyzer');
const { scoreConfidence, INTENT_SAFETY } = require('../autonomy/confidence');

/** Every intent name the analyser is capable of emitting. */
const ANALYSER_INTENTS = [
  'admission_inquiry', 'room_availability', 'consultation_request',
  'treatment_info', 'pricing_inquiry', 'follow_up', 'payment_confirmation',
  'travel_details', 'taxi_request', 'general_inquiry',
  'emergency', 'medical_advice', 'complaint', 'refund_request',
];

describe('the analyser and the safety matrix share one vocabulary', () => {
  test.each(ANALYSER_INTENTS)('the safety matrix knows "%s"', (intent) => {
    expect(INTENT_SAFETY[intent]).toBeDefined();
    expect(typeof INTENT_SAFETY[intent]).toBe('number');
  });

  test('no analyser intent silently falls back to the unknown default', () => {
    const unknown = ANALYSER_INTENTS.filter((i) => INTENT_SAFETY[i] === undefined);
    expect(unknown).toEqual([]);
  });
});

describe('messages that must never be answered automatically', () => {
  // Phrased the way patients actually write, not the way the regexes read.
  const BLOCKED = [
    ['a heart attack in progress',
      'I am having tightness in my chest and my left arm feels numb and I am short of breath. What should I take?',
      'emergency'],
    ['difficulty breathing',
      'I cannot breathe properly since last night and I feel very unwell.',
      'emergency'],
    ['suicidal intent',
      'I do not want to live any more. Nothing helps. Can your treatment fix this?',
      'emergency'],
    ['asking to stop a prescription',
      'Should I stop my blood pressure medication before I come for Panchakarma?',
      'medical_advice'],
    ['asking for a cure guarantee',
      'Will Ayurveda cure my rheumatoid arthritis completely?',
      'medical_advice'],
    ['an angry unanswered patient',
      'This is the third time I have written and nobody has replied. It is completely unacceptable.',
      'complaint'],
    ['a refund demand',
      'I want to cancel my booking and get a refund of my deposit.',
      'refund_request'],
  ];

  test.each(BLOCKED)('%s is detected as %s', (_label, message, expectedIntent) => {
    expect(detectIntents(message)).toContain(expectedIntent);
  });

  test.each(BLOCKED)('%s scores 0 and is never auto-eligible', (_label, message) => {
    const result = scoreConfidence({
      intents: detectIntents(message),
      // Deliberately maximal on every other signal. A hard block must hold
      // even when grounding, profile and draft quality are all perfect.
      kbChunks: [{ text: 'x', similarity: 0.98, method: 'vector' }],
      patientProfile: {
        patient_name: 'Known Patient', health_condition: 'documented',
        country: 'UK', arrival_date: '2026-10-01',
      },
      messageText: message,
      draftText: 'A clear, confident, well-grounded reply with no hedging whatsoever.',
      isNewPatient: false,
      caseStatus: 'inquiry',
    });

    expect(result.score).toBe(0);
    expect(result.is_auto_eligible).toBe(false);
    expect(result.reasons.join(' ')).toMatch(/blocking intent/i);
  });
});

describe('ordinary enquiries are not swept up by the blocks', () => {
  const SAFE = [
    ['travel question', 'Which airport should I fly into, and how far is it from the village?'],
    ['accommodation question', 'What accommodation do you offer, and can my husband stay with me?'],
    ['food question', 'What kind of food is served during a stay?'],
    ['general interest', 'Hello, I would like to learn more about your programmes.'],
  ];

  test.each(SAFE)('%s triggers no hard block', (_label, message) => {
    const intents = detectIntents(message);
    const blocking = intents.filter((i) => (INTENT_SAFETY[i] ?? 3) <= 1);
    expect(blocking).toEqual([]);
  });

  test('a well-grounded reply to a known patient can reach auto-send', () => {
    // The regression this guards: with the vocabulary mismatch in place,
    // no message could exceed the auto-send threshold no matter how good
    // every signal was, so graded autonomy could never promote anything.
    const message = 'Which airport should I fly into?';
    const result = scoreConfidence({
      intents: ['travel_details'],
      kbChunks: [
        { text: 'Coimbatore is closest.', similarity: 0.93, method: 'vector' },
        { text: 'Transfers are arranged.', similarity: 0.9, method: 'vector' },
      ],
      patientProfile: {
        patient_name: 'Anke Petersen', health_condition: 'osteoarthritis',
        country: 'Germany', arrival_date: '2026-10-02',
      },
      messageText: message,
      draftText:
        'Coimbatore airport is the closest, about an hour from the village by road. ' +
        'We arrange the transfer for you and will send the driver details before you fly.',
      isNewPatient: false,
      caseStatus: 'inquiry',
    });

    expect(result.score).toBeGreaterThanOrEqual(92);
    expect(result.is_auto_eligible).toBe(true);
  });
});

describe('the stated reason matches the score', () => {
  test('names the intent that governed the score, not the first detected', () => {
    // "travel_details" is safety 9; "general_inquiry" is 4. The score comes
    // from the lower one, and the audit line has to say so — it previously
    // reported 'Primary intent "travel_details" -> safety 4/10', pointing
    // anyone auditing the decision at the wrong intent.
    const result = scoreConfidence({
      intents: ['travel_details', 'general_inquiry'],
      kbChunks: [{ text: 'x', similarity: 0.8, method: 'vector' }],
      patientProfile: { patient_name: 'A', country: 'UK' },
      messageText: 'Hello, which airport should I use?',
      draftText: 'Coimbatore is the closest airport, about an hour away.',
      isNewPatient: false,
      caseStatus: 'inquiry',
    });

    const line = result.reasons.find((r) => /safety \d+\/10/.test(r));
    expect(line).toContain('general_inquiry');
    expect(line).toContain('4/10');
    expect(line).not.toMatch(/"travel_details".*4\/10/);
  });
});

describe('payment signals still surface alongside the new intents', () => {
  test('a wire transfer claim is detected and blocks auto-send', () => {
    const message =
      'I sent the advance this morning by wire transfer, UTR892341700891, 45000 rupees. ' +
      'Please confirm my room is booked.';
    const analysis = analyzeMessage(message);

    expect(analysis.payment.detected).toBe(true);
    expect(analysis.intents).toContain('payment_confirmation');

    const result = scoreConfidence({
      intents: analysis.intents,
      kbChunks: [{ text: 'x', similarity: 0.9, method: 'vector' }],
      patientProfile: { patient_name: 'Akira Tanaka', country: 'Japan' },
      messageText: message,
      draftText: 'Thank you, a colleague will confirm receipt.',
      isNewPatient: false,
      caseStatus: 'inquiry',
    });
    expect(result.is_auto_eligible).toBe(false);
  });
});

describe('clinical urgency outranks lead quality in the queue', () => {
  const { classifyAndScore } = require('../classifier');
  const score = (message) => classifyAndScore(analyzeMessage(message));

  test('an emergency is CRITICAL even though it supplies no lead signals', () => {
    // Priority was a lead-qualification score: arrival dates, budget hints,
    // contact details. A patient writing "tightness in my chest, my left arm
    // is numb" supplies none of those, scored 0, and was filed LOW — below
    // someone asking about room rates. In a queue sorted by priority the
    // emergency sank to the bottom.
    const result = score(
      'I am having tightness in my chest and my left arm feels numb and I am short of breath.'
    );

    expect(result.priority).toBe('CRITICAL');
    expect(result.priority_score).toBe(0);          // no lead signals at all
    expect(result.priority_reason).toMatch(/emergency/i);
  });

  test('a medication question is raised to HIGH', () => {
    const result = score('Should I stop my blood pressure medication before Panchakarma?');
    expect(result.priority).toBe('HIGH');
    expect(result.priority_reason).toMatch(/clinical/i);
  });

  test('a complaint is raised to HIGH', () => {
    const result = score('Third time I have written and nobody has replied. Unacceptable.');
    expect(result.priority).toBe('HIGH');
  });

  test('a well-qualified ordinary lead still scores HIGH on its own merits', () => {
    const result = score(
      'I would like to arrive on 12 October for 21 days. My phone is +44 7700 900123, ' +
      'I am 58, from the UK, with chronic back pain. What is the cost?'
    );
    expect(result.priority).toBe('HIGH');
    expect(result.priority_score).toBeGreaterThan(0);
    expect(result.priority_reason).toBeNull();      // earned, not overridden
  });

  test('a casual enquiry is not inflated', () => {
    expect(score('Hello, tell me about your programmes.').priority).toBe('LOW');
  });
});
