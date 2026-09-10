/**
 * The house voice, the two tracks, and the two guards around them.
 *
 * These tests hold three things in place.
 *
 * The first is that the voice actually reaches the model. A prompt that
 * silently loses its voice block still produces fluent English, so nothing
 * fails loudly — the drafts just quietly stop sounding like vaidyagrama
 * and nobody notices until a patient does.
 *
 * The second is the split between the two tracks. Sending a German patient
 * instructions about reimbursement from ICICI Lombard, or telling an Indian
 * patient in Chennai to allow three weeks for a medical eVisa, is the kind
 * of mistake that costs the reader their confidence in everything else in
 * the letter.
 *
 * The third is the pair of guards. The tariff goes stale and the agent must
 * stop quoting it; payment identifiers must never come out of a model at
 * all. Both are asserted against the house's own real text, because a guard
 * that fires on the house signature is a guard staff will learn to ignore.
 */

'use strict';

const {
  residencyOf, voicePromptBlock,
  INTERNATIONAL_TRACK, INDIA_TRACK,
} = require('../house/voice');

const {
  TARIFF, tariffAge, tariffPromptBlock, monthsBetween,
} = require('../house/tariff');

const { matchSopAnswers, sopPromptBlock, VACCINATION } = require('../house/sop_answers');

const { paymentDetailsIn } = require('../routes/agent');

// ─────────────────────────────────────────────────────────────

describe('which track a patient is on', () => {
  test.each(['India', 'india', ' INDIA ', 'Bharat'])('%s is the India track', (country) => {
    expect(residencyOf(country)).toBe('india');
  });

  test.each(['Germany', 'United Kingdom', 'Indiana', 'British Indian Ocean Territory'])(
    '%s is the international track', (country) => {
      expect(residencyOf(country)).toBe('international');
    });

  test('an unknown country is treated as international', () => {
    // The international track is the safer default: it withholds the
    // insurance paragraph rather than inventing one, and mentioning a visa
    // to someone who does not need it is a smaller error than the reverse.
    expect(residencyOf('')).toBe('international');
    expect(residencyOf(undefined)).toBe('international');
    expect(residencyOf(null)).toBe('international');
  });
});

describe('the voice block', () => {
  const international = voicePromptBlock({ country: 'Germany' });
  const indian = voicePromptBlock({ country: 'India' });

  test('addresses every patient as "ji", on both tracks', () => {
    // The templates open "Dear ……… ji" for foreign and Indian patients
    // alike. This is the fact that corrected the learning module, so it is
    // asserted rather than left to a comment.
    for (const block of [international, indian]) {
      expect(block).toMatch(/Dear <first name> ji/);
    }
  });

  test('keeps the house name lower case in prose', () => {
    expect(international).toMatch(/lower case in running prose/);
  });

  test('permits exclamation marks in greetings but not on factual claims', () => {
    expect(international).toMatch(/Namaskar!/);
    expect(international).toMatch(/Never on a clinical, factual or\s+commercial sentence/);
  });

  test('never instructs the old "Vaidyagrama Admissions" sign-off', () => {
    expect(international).toMatch(/"Vaidyagrama Admissions" is NOT a sign-off this house uses/);
    expect(international).toMatch(/Yours in the service of healing,/);
    // The model was intermittently appending it beneath a correct closing
    // line, so the instruction has to rule out that shape too.
    expect(international).toMatch(/Nothing follows it/);
  });

  test('gives an international enquirer visa guidance and no Indian insurance', () => {
    expect(international).toContain(INTERNATIONAL_TRACK);
    expect(international).toMatch(/medical eVisa/);
    expect(international).not.toMatch(/ICICI Lombard/);
  });

  test('gives an Indian enquirer insurance guidance and no visa content', () => {
    expect(indian).toContain(INDIA_TRACK);
    expect(indian).toMatch(/ICICI Lombard/);
    expect(indian).toMatch(/Do NOT mention visas/);
  });

  test('shows the first-reply shape only on a first reply', () => {
    expect(voicePromptBlock({ country: 'Germany', kind: 'first_reply' }))
      .toMatch(/THE SHAPE OF A FIRST REPLY/);
    expect(voicePromptBlock({ country: 'Germany', kind: 'follow_up' }))
      .not.toMatch(/THE SHAPE OF A FIRST REPLY/);
  });

  test('shows the follow-up example on a follow-up, not the long first reply', () => {
    const followUp = voicePromptBlock({ country: 'Germany', kind: 'follow_up' });
    expect(followUp).toMatch(/Trust all is well with you & all with you/);
    expect(followUp).not.toMatch(/You may need a medical Evisa/);
  });
});

// ─────────────────────────────────────────────────────────────

describe('the tariff, and when it stops being quotable', () => {
  const FRESH = new Date('2025-05-01T00:00:00Z');   // two months after publication
  const STALE = new Date('2026-09-10T00:00:00Z');   // eighteen months after

  test('counts whole months from the publication date', () => {
    expect(monthsBetween(new Date('2025-03-01'), new Date('2025-03-31'))).toBe(0);
    expect(monthsBetween(new Date('2025-03-01'), new Date('2026-03-01'))).toBe(12);
  });

  test('a fresh band may be stated, with its conditions attached', () => {
    const { block, stale } = tariffPromptBlock({ residency: 'india', now: FRESH });
    expect(stale).toBe(false);
    expect(block).toContain(TARIFF.india.band);
    expect(block).toMatch(/depends on\s+the individual medical condition/);
  });

  test('the two tracks quote their own currency and nobody else\'s', () => {
    const abroad = tariffPromptBlock({ residency: 'international', now: FRESH }).block;
    const home = tariffPromptBlock({ residency: 'india', now: FRESH }).block;
    expect(abroad).toContain('USD 140-150');
    expect(abroad).not.toContain('Rs 9000');
    expect(home).toContain('Rs 9000-11000');
    expect(home).not.toContain('USD 140');
  });

  test('a stale band is not quoted at all — no figure survives', () => {
    // The failure mode being prevented is a warmly-worded, totally
    // confident statement of a price nobody has refreshed in a year and a
    // half. So the assertion is that none of the numbers get through, not
    // merely that a warning was added alongside them.
    const { block, stale, months } = tariffPromptBlock({ residency: 'india', now: STALE });
    expect(stale).toBe(true);
    expect(months).toBe(18);
    expect(block).not.toContain('9000');
    expect(block).not.toContain('11000');
    expect(block).not.toContain('75000');
    expect(block).toMatch(/DO NOT STATE A FIGURE/);
    expect(block).toMatch(/a colleague will confirm the current daily\s*\n?rate/);
  });

  test('the published band is stale today, and the system knows it', () => {
    // Not a hypothetical. The templates are dated March 2025 and nothing
    // has replaced them, so this is the live behaviour.
    expect(tariffAge().stale).toBe(true);
  });

  test('a fresh band still forbids arithmetic', () => {
    const { block } = tariffPromptBlock({ residency: 'international', now: FRESH });
    expect(block).toMatch(/NEVER multiply the band/);
    expect(block).toMatch(/Never give a total/);
  });
});

// ─────────────────────────────────────────────────────────────

describe('the standing answers', () => {
  test('finds the settled answer a question asks for', () => {
    expect(matchSopAnswers('what is the daily routine like?').map((a) => a.id))
      .toEqual(['SOP-ROUTINE']);
    expect(matchSopAnswers('do I need vaccinations before I travel?').map((a) => a.id))
      .toEqual(['SOP-VACCINATION']);
  });

  test('finds more than one when a message asks more than one thing', () => {
    const ids = matchSopAnswers('What is the daily routine, and is there air conditioning?')
      .map((a) => a.id);
    expect(ids).toEqual(expect.arrayContaining(['SOP-ROUTINE', 'SOP-ECO']));
  });

  test('the " ac " trigger does not fire inside ordinary words', () => {
    // "contact", "back pain" and "package" all contain "ac". A standing
    // answer about air conditioning appended to a reply about back pain
    // reads as though nobody looked at it.
    for (const message of [
      'please contact me about my back pain',
      'is the package suitable for me',
      'I have had this for a decade',
    ]) {
      expect(matchSopAnswers(message)).toHaveLength(0);
    }
  });

  test('an unrelated enquiry carries no standing answers at all', () => {
    expect(sopPromptBlock('Which airport should I fly into?')).toBe('');
  });

  test('a matched answer is given to the model to reproduce, not to rewrite', () => {
    const block = sopPromptBlock('what is your view on vaccination?');
    expect(block).toContain(VACCINATION);
    expect(block).toMatch(/reproduce EXACTLY as written, do not paraphrase/);
  });
});

// ─────────────────────────────────────────────────────────────

describe('payment details never come out of a model', () => {
  const HOUSE_SIGNATURE = [
    'Let us wait to hear from you soon, & look forward to welcoming you here!',
    '',
    'With warm regards,',
    '',
    'Vaidyagrama...Ayurveda healing village',
    '+91 9585527525',
  ].join('\n');

  test('catches the identifiers that would move money', () => {
    expect(paymentDetailsIn('IFSC Code - ABCD0123456')).toContain('an IFSC code');
    expect(paymentDetailsIn('Account Number - 123456789012345, Bank of India'))
      .toContain('a bank account number');
    expect(paymentDetailsIn('You can pay at https://paypal.me/someone'))
      .toContain('a payment link');
    expect(paymentDetailsIn('Please send to DE89370400440532013000 at our bank'))
      .toContain('an IBAN');
  });

  test('does not fire on the house signature', () => {
    // +91 9585527525 is ten digits. A naive account-number rule flags it,
    // which would escalate every single draft that closes properly.
    expect(paymentDetailsIn(HOUSE_SIGNATURE)).toEqual([]);
  });

  test('does not fire on a shouted Namaskar', () => {
    // "NAMASKAR" is eight capital letters — the exact shape of a SWIFT
    // code. It is only a SWIFT code in a banking context.
    expect(paymentDetailsIn('NAMASKAR and welcome to vaidyagrama')).toEqual([]);
    expect(paymentDetailsIn('Our SWIFT is ABCDINBBXXX')).toContain('a SWIFT/BIC code');
  });

  test('does not fire on an ordinary warm reply', () => {
    expect(paymentDetailsIn([
      'Dear Anke ji', '', 'Namaskar!', '',
      'Thank you for connecting with us... We shall be happy to offer all',
      'suitable Ayurveda care here for you at vaidyagrama. Our best regards!',
      '', 'You may reach us on +91 422 2364200.',
      '', 'Yours in the service of healing,',
    ].join('\n'))).toEqual([]);
  });

  test('reports what it found rather than silently removing it', () => {
    // Silent redaction is the worse failure: a coordinator approves a
    // reply believing they have read all of it.
    const found = paymentDetailsIn('A/c 123456789012345, IFSC ABCD0123456');
    expect(found.length).toBeGreaterThan(1);
    expect(found).toEqual(expect.arrayContaining(['an IFSC code', 'a bank account number']));
  });
});
