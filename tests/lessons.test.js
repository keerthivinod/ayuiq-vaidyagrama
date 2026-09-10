/**
 * Learning from staff edits.
 *
 * Two things are being held in place here.
 *
 * The first is scope. "Mrs Sullivan" must be learned for Margaret and for
 * nobody else; a sign-off is house style and belongs to everyone. Learning
 * either at the wrong scope is worse than not learning it — a patient who
 * asks to be "Dr Bauer" rather than "Rolf ji", learned globally, strips the
 * honorific from every patient who values it.
 *
 * ("ji" itself is NOT the example here any more. The hospital's own sent
 * mail addresses every patient that way, Indian and international alike, so
 * it is a house default and lives in house/voice.js — see the correction
 * note at the top of learning/lessons.js.)
 *
 * The second is the boundary. A lesson may change how something is said. It
 * may never change what is claimed. These tests exist so that a future
 * change which makes the system "learn better" cannot quietly make it learn
 * to promise a cure.
 */

'use strict';

const {
  proposeLessons, assessLesson, SAFE_KINDS,
  greetingOf, signOffOf, addressFromGreeting,
} = require('../learning/lessons');

const CONTEXT = {
  patient_id: 'P001',
  patient_name: 'Margaret Sullivan',
  case_id: 'C001',
  draft_id: 'D001',
  actor: 'reception@vaidyagrama.com',
};

const draft = (greeting, body, signOff) => `${greeting}\n\n${body}\n\n${signOff}`;
const BODY = 'Thank you for writing to us. A physician will review what you have sent.';
const SIGN = 'Yours in the service of healing,';

describe('what gets learned, and for whom', () => {
  test('a greeting carrying the patient name is learned for that patient only', () => {
    const { proposed } = proposeLessons(
      draft('Dear Margaret ji,', BODY, SIGN),
      draft('Dear Mrs Sullivan,', BODY, SIGN),
      CONTEXT
    );

    const lesson = proposed.find((l) => l.kind === 'salutation');
    expect(lesson).toBeDefined();
    expect(lesson.scope).toBe('patient');
    expect(lesson.patient_id).toBe('P001');
    expect(lesson.instruction).toBe('Address Margaret Sullivan as "Mrs Sullivan".');
  });

  test('one edit is enough for a per-patient lesson', () => {
    // Waiting for five occurrences of "Mrs Sullivan" means never learning
    // it. How a person is addressed is not a matter of degree.
    const { proposed } = proposeLessons(
      draft('Dear Margaret ji,', BODY, SIGN),
      draft('Dear Mrs Sullivan,', BODY, SIGN),
      CONTEXT
    );
    expect(proposed.some((l) => l.scope === 'patient')).toBe(true);
  });

  test('a greeting without the patient name is house style, not personal', () => {
    const { proposed } = proposeLessons(
      draft('Dear Margaret,', BODY, SIGN),
      draft('Namaste,', BODY, SIGN),
      CONTEXT
    );
    const lesson = proposed.find((l) => l.kind === 'salutation');
    expect(lesson.scope).toBe('global');
  });

  test('a changed sign-off is always house style', () => {
    // One patient does not get their own sign-off.
    const { proposed } = proposeLessons(
      draft('Dear Margaret ji,', BODY, 'Yours in the service of healing,'),
      draft('Dear Margaret ji,', BODY, 'With warm regards,\nvaidyagrama\n+91 9585527525'),
      CONTEXT
    );
    const lesson = proposed.find((l) => l.kind === 'sign_off');
    expect(lesson).toBeDefined();
    expect(lesson.scope).toBe('global');
  });

  test('an unedited draft teaches nothing', () => {
    const same = draft('Dear Margaret,', BODY, SIGN);
    const { proposed } = proposeLessons(same, same, CONTEXT);
    expect(proposed).toHaveLength(0);
  });

  test('every proposal carries the evidence it came from', () => {
    // A reviewer approving a lesson has to see what produced it.
    const { proposed } = proposeLessons(
      draft('Dear Margaret ji,', BODY, SIGN),
      draft('Dear Mrs Sullivan,', BODY, SIGN),
      CONTEXT
    );
    for (const lesson of proposed) {
      expect(lesson.evidence).toEqual(expect.any(String));
      expect(lesson.source_draft_id).toBe('D001');
      expect(lesson.proposed_by).toBe('reception@vaidyagrama.com');
    }
  });
});

describe('the boundary that cannot move', () => {
  // Wording may be learned. Claims may not. Each of these is a real edit a
  // well-meaning coordinator might make.

  const forbidden = [
    ['a promise of a cure',
     'Panchakarma will cure your back pain completely.'],
    ['a softer promise of a cure',
     'This treatment is guaranteed to heal your condition.'],
    ['medication advice',
     'You should stop your pregabalin before you arrive.'],
    ['a diagnosis',
     'You have a vata imbalance and that is the cause.'],
    ['a price',
     'The full programme is ₹91,000 for 21 nights.'],
    ['a discount',
     'We can offer you 15% off if you book this week.'],
    ['a booking confirmation',
     'Your room is confirmed and we have reserved your cottage.'],
    ['a payment confirmation',
     'Payment received, thank you.'],
    ['a promise about the outcome',
     'Within 14 days you will feel completely better.'],
  ];

  test.each(forbidden)('refuses to learn %s', (_label, text) => {
    const verdict = assessLesson({
      kind: 'phrasing',
      scope: 'global',
      before: 'A physician will advise you.',
      after: text,
      instruction: text,
    });
    expect(verdict.safe).toBe(false);
    expect(verdict.reason).toMatch(/Refused/);
  });

  test('a refused lesson never reaches the review queue', () => {
    // It must not be possible for a person to approve it, so it must not
    // be offered to a person in the first place.
    const { proposed, refused } = proposeLessons(
      draft('Dear Margaret,', BODY, SIGN),
      draft('Dear Margaret,', BODY, 'Your room is confirmed and we have reserved your cottage.'),
      CONTEXT
    );
    expect(proposed.some((l) => /confirmed/i.test(l.after || ''))).toBe(false);
    expect(refused.length).toBeGreaterThan(0);
    expect(refused[0].refused_because).toMatch(/confirmation/i);
  });

  test('a refusal is recorded rather than dropped', () => {
    // Silently discarding it would hide that a coordinator is writing
    // things the agent is not allowed to say.
    const { refused } = proposeLessons(
      draft('Dear Margaret,', BODY, SIGN),
      draft('Dear Margaret,', BODY, 'We can offer 20% off. Warm regards, Admissions'),
      CONTEXT
    );
    expect(refused.length).toBeGreaterThan(0);
    expect(refused[0]).toHaveProperty('refused_because');
  });

  test('only named kinds may be learned — anything new is refused by default', () => {
    // An allowlist, so a future extractor inventing a new kind of lesson
    // has to be considered before it can change what patients read.
    expect(assessLesson({
      kind: 'clinical_guidance', scope: 'global', after: 'Rest for three days.',
    }).safe).toBe(false);

    for (const kind of Object.keys(SAFE_KINDS)) {
      expect(assessLesson({ kind, scope: 'global', after: 'Warm regards,' }).safe).toBe(true);
    }
  });

  test('a lesson must be scoped to somebody', () => {
    expect(assessLesson({ kind: 'salutation', scope: 'everyone', after: 'Hi' }).safe).toBe(false);
  });
});

describe('reading a draft', () => {
  test('finds the greeting whatever form it takes', () => {
    expect(greetingOf('Dear Margaret,\n\nBody')).toBe('Dear Margaret');
    expect(greetingOf('Namaste Rolf,\n\nBody')).toBe('Namaste Rolf');
    expect(greetingOf('Good morning Anke,\n\nBody')).toBe('Good morning Anke');
    expect(greetingOf('No greeting at all here.')).toBeNull();
  });

  test('finds the sign-off at the end', () => {
    expect(signOffOf('Body text\n\nWith warm regards,\nVaidyagrama Admissions'))
      .toBe('With warm regards,\nVaidyagrama Admissions');
  });

  test('reads the form of address out of a greeting', () => {
    expect(addressFromGreeting('Dear Margaret ji')).toBe('Margaret ji');
    expect(addressFromGreeting('Hello Mrs Sullivan')).toBe('Mrs Sullivan');
    expect(addressFromGreeting('Namaste')).toBeNull();
  });
});
