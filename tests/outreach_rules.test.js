/**
 * Outreach rules.
 *
 * The parts of outreach that decide whether a real person receives a
 * message: what time it is where they live, how often they hear from us,
 * which channel they agreed to, what the note says, and how their reply
 * is read. Each of these is a promise to a patient or a prospect — "we
 * will not write at night", "we will stop when you say stop", "if you
 * tell us the pain is back, a doctor will know" — so each is pinned here.
 */

'use strict';

const { zoneFor, localClock } = require('../outreach/timezones');
const cadence = require('../outreach/cadence');
const pacing = require('../outreach/pacing');
const { composeMessage, STEP_KEYS } = require('../outreach/compose');
const { analyseReply } = require('../outreach/reply_analysis');
const { scoreLikelihood } = require('../outreach/likelihood');
const contacts = require('../outreach/contacts');

const SETTINGS = { ...pacing.DEFAULT_SETTINGS };
const DAY = 86400000;

describe('the recipient\'s own clock', () => {
  test('countries resolve in every shape the system stores them', () => {
    expect(zoneFor({ country: '🇯🇵 JP' })).toBe('Asia/Tokyo');
    expect(zoneFor({ country: 'united kingdom' })).toBe('Europe/London');
    expect(zoneFor({ country: 'India' })).toBe('Asia/Kolkata');
    expect(zoneFor({ country: 'UAE' })).toBe('Asia/Dubai');
  });

  test('an unknown country falls back to the village\'s own time', () => {
    expect(zoneFor({ country: 'Atlantis' })).toBe('Asia/Kolkata');
  });

  test('an explicit timezone on the contact wins over the country', () => {
    expect(zoneFor({ country: 'United States', timezone: 'America/Los_Angeles' })).toBe('America/Los_Angeles');
    expect(zoneFor({ country: 'United States', timezone: 'Not/AZone' })).toBe('America/New_York');
  });

  test('local hour is computed in the recipient\'s zone', () => {
    // 06:30 UTC is 12:00 in India and 15:30 in Japan.
    const at = new Date('2026-10-27T06:30:00Z');
    expect(localClock(at, 'Asia/Kolkata').hour).toBe(12);
    expect(localClock(at, 'Asia/Tokyo').hour).toBe(15);
  });
});

describe('the sending window', () => {
  const india = { country: 'India' };
  const germany = { country: 'Germany' };

  test('midday in their country is inside the window; early morning is not', () => {
    const at = new Date('2026-10-27T06:30:00Z'); // Tuesday: 12:00 IST, 07:30 CET
    expect(cadence.isWithinWindow(at, india, SETTINGS)).toBe(true);
    expect(cadence.isWithinWindow(at, germany, SETTINGS)).toBe(false);
  });

  test('nobody is written to on a Sunday', () => {
    const sundayNoonIst = new Date('2026-11-01T06:30:00Z');
    expect(cadence.isWithinWindow(sundayNoonIst, india, SETTINGS)).toBe(false);
  });

  test('a note due on Saturday evening waits for Monday morning', () => {
    const saturdayNight = new Date('2026-10-31T14:30:00Z'); // 20:00 IST
    const slot = cadence.nextOpenSlot(saturdayNight, india, SETTINGS, () => 0);
    expect(localClock(slot, 'Asia/Kolkata')).toEqual({ weekday: 1, hour: 10 });
  });

  test('slots are jittered so a day\'s notes do not all leave on the hour', () => {
    const saturdayNight = new Date('2026-10-31T14:30:00Z');
    const slot = cadence.nextOpenSlot(saturdayNight, india, SETTINGS, () => 0.99);
    expect(slot.getUTCMinutes()).toBeGreaterThan(0);
    expect(cadence.isWithinWindow(slot, india, SETTINGS)).toBe(true);
  });
});

describe('the rhythm of a sequence', () => {
  test('the prospect track is four notes over about three and a half weeks', () => {
    expect(cadence.TRACKS.prospect.map((s) => s.day)).toEqual([0, 4, 11, 25]);
  });

  test('after-care checks in on day 3, 14, 45 and 180 after discharge', () => {
    expect(cadence.TRACKS.post_discharge.map((s) => s.day)).toEqual([3, 14, 45, 180]);
  });

  test('two notes are never closer than the minimum gap', () => {
    const now = new Date('2026-10-27T06:30:00Z');
    // Anchor long ago: by plan the next note is already overdue.
    const contact = { track: 'prospect', step_index: 0, country: 'India', anchor_at: new Date(now - 30 * DAY).toISOString() };
    const next = cadence.scheduleNext(contact, SETTINGS, now, () => 0);
    expect(next - now).toBeGreaterThanOrEqual(SETTINGS.min_days_between * DAY - 3600000);
  });

  test('a late note does not push every later note late', () => {
    const anchor = new Date('2026-10-01T06:30:00Z');
    const now = new Date('2026-10-07T06:30:00Z'); // second note went two days late
    const contact = { track: 'prospect', step_index: 1, country: 'India', anchor_at: anchor.toISOString() };
    const next = cadence.scheduleNext(contact, SETTINGS, now, () => 0);
    // Third note is planned for day 11 = 2026-10-12, a Monday.
    expect(next.toISOString().slice(0, 10)).toBe('2026-10-12');
  });

  test('there is nothing after the last note', () => {
    const contact = { track: 'prospect', step_index: 3, country: 'India', anchor_at: new Date().toISOString() };
    expect(cadence.scheduleNext(contact, SETTINGS, new Date(), () => 0)).toBeNull();
  });
});

describe('joining after-care late', () => {
  const now = new Date('2026-10-27T06:30:00Z');
  const daysAgo = (n) => new Date(now - n * DAY).toISOString().slice(0, 10);

  test('a patient discharged a week ago still gets the welfare check', () => {
    expect(cadence.afterCareEntry(daysAgo(7), now).index).toBe(0);
  });

  test('a patient discharged seven weeks ago joins at the progress check, not "reached home well"', () => {
    const entry = cadence.afterCareEntry(daysAgo(50), now);
    expect(cadence.TRACKS.post_discharge[entry.index].key).toBe('progress_check');
  });

  test('a patient discharged too long ago is not enrolled at all', () => {
    expect(cadence.afterCareEntry(daysAgo(200), now)).toBeNull();
  });

  test('an upcoming step is scheduled on its day, not immediately', () => {
    const entry = cadence.afterCareEntry(daysAgo(1), now);
    expect(entry.index).toBe(0);
    expect(entry.due.getTime()).toBeGreaterThan(now.getTime());
  });
});

describe('channels and consent', () => {
  test('WhatsApp is never used for someone who has not agreed to it', () => {
    const result = pacing.chooseChannel({ phone: '+919900112233', whatsapp_opt_in: false }, { whatsappTemplateReady: true });
    expect(result.channel).toBeNull();
    expect(result.reason).toMatch(/not agreed/);
  });

  test('a first WhatsApp message needs an approved template', () => {
    const contact = { phone: '+919900112233', whatsapp_opt_in: true };
    expect(pacing.chooseChannel(contact, { whatsappTemplateReady: false }).channel).toBeNull();
    expect(pacing.chooseChannel(contact, { whatsappTemplateReady: true }).channel).toBe('whatsapp');
  });

  test('within 24 hours of their own message, WhatsApp free text is allowed', () => {
    const now = new Date();
    const contact = { phone: '+919900112233', whatsapp_opt_in: true, last_reply_at: new Date(now - 3600000).toISOString() };
    expect(pacing.chooseChannel(contact, { whatsappTemplateReady: false, now }).channel).toBe('whatsapp');
  });

  test('prospects hear first by email; patients at home by WhatsApp', () => {
    const both = { email: 'a@example.com', phone: '+919900112233', whatsapp_opt_in: true };
    expect(pacing.chooseChannel({ ...both, track: 'prospect' }, { whatsappTemplateReady: true }).channel).toBe('email');
    expect(pacing.chooseChannel({ ...both, track: 'post_discharge' }, { whatsappTemplateReady: true }).channel).toBe('whatsapp');
  });
});

describe('daily limits', () => {
  const candidate = (id, track = 'prospect', extra = {}) => ({
    contact: { id, track, likelihood: 10, next_due_at: '2026-10-01T00:00:00Z' },
    channel: 'email', isFirstTouch: track === 'prospect', ...extra,
  });

  test('patients at home are written to before prospects', () => {
    const { selected } = pacing.selectBatch([candidate('p1'), candidate('care', 'post_discharge')], {}, { ...SETTINGS, daily_total_limit: 1 });
    expect(selected.map((c) => c.contact.id)).toEqual(['care']);
  });

  test('first notes to new people have their own, lower limit', () => {
    const many = Array.from({ length: 15 }, (_, i) => candidate(`n${i}`));
    const { selected, deferred } = pacing.selectBatch(many, {}, SETTINGS);
    expect(selected).toHaveLength(SETTINGS.daily_new_limit);
    expect(deferred.every((d) => d.reason === 'new_contact_limit')).toBe(true);
  });

  test('what was already sent today counts against the limit', () => {
    const { selected } = pacing.selectBatch([candidate('a')], { total: SETTINGS.daily_total_limit }, SETTINGS);
    expect(selected).toHaveLength(0);
  });

  test('settings are clamped, and a window too narrow to send in is refused', () => {
    expect(pacing.applySettingsPatch(SETTINGS, { daily_total_limit: 100000 }).settings.daily_total_limit).toBe(200);
    expect(pacing.applySettingsPatch(SETTINGS, { window_start_hour: 17, window_end_hour: 18 }).error).toMatch(/two hours/);
    expect(pacing.applySettingsPatch(SETTINGS, { mode: 'blast' }).error).toBeTruthy();
  });
});

describe('the notes are in the house voice', () => {
  const people = [
    { name: 'Margaret Ellis', country: 'United Kingdom', source_kind: 'past_enquiry', condition_hint: 'Psoriasis' },
    { name: 'Lakshmi Iyer', country: 'India', source_kind: 'event', source: 'the Chennai talk' },
    { name: '', country: 'Germany', source_kind: 'referral' },
  ];
  const CLOSINGS = ['Yours in the service of healing,', 'Thank you & take good care.', 'Take care'];
  const FORBIDDEN = /book now|discount|special offer|limited|guarantee|\bcure|world-class|resort|\bspa\b|package|₹|\$|€|Vaidyagrama Admissions|price/i;

  for (const person of people) {
    for (const step of STEP_KEYS) {
      test(`${step} to ${person.name || 'an unnamed contact'} (${person.country})`, () => {
        const { subject, body } = composeMessage(person, step);
        const lines = body.split('\n').filter(Boolean);

        if (person.name) expect(body.startsWith(`Dear ${person.name.split(' ')[0]} ji\n\nNamaskar!`)).toBe(true);
        else expect(body.startsWith('Namaskar!')).toBe(true);

        expect(CLOSINGS).toContain(lines[lines.length - 1]);
        expect(body).not.toMatch(FORBIDDEN);
        expect(body).not.toMatch(/Vaidyagrama/); // lower case in running prose
        expect(subject).toBeTruthy();
      });
    }
  }

  test('a first note tells people how to make it stop', () => {
    expect(composeMessage(people[0], 'introduction').body).toMatch(/reply "stop"/);
  });

  test('India and international get their own first-note closing', () => {
    expect(composeMessage(people[0], 'introduction').body).toMatch(/Yours in the service of healing,$/);
    expect(composeMessage(people[1], 'introduction').body).toMatch(/Thank you & take good care\.$/);
  });

  test('after-care names the patient\'s own vaidya', () => {
    expect(composeMessage({ name: 'Anil Kumar', vaidya_name: 'Vaidya Ravi Pillai' }, 'welfare_check').body)
      .toMatch(/Vaidya Ravi Pillai/);
  });
});

describe('reading a reply', () => {
  const cases = [
    ['STOP', 'prospect', 'opt_out'],
    ['Please stop', 'prospect', 'opt_out'],
    ['Not interested, thanks.', 'prospect', 'opt_out'],
    ['Please remove me from your list.', 'prospect', 'opt_out'],
    ['Wrong number, who is this?', 'prospect', 'wrong_person'],
    ['I had to stop the medicines because of a rash', 'post_discharge', 'clinical_concern'],
    ['The back pain has come back since yesterday', 'post_discharge', 'clinical_concern'],
    ['I am doing well, no pain at all now. Thank you!', 'post_discharge', 'positive'],
    ['The itching has much reduced, thank you', 'post_discharge', 'positive'],
    ['I have chest pain and feel short of breath', 'post_discharge', 'emergency'],
    ['Sleeping better. The medicines will run out next week, can I get more?', 'post_discharge', 'medicine_request'],
    ['Could you send more of the oil?', 'post_discharge', 'medicine_request'],
    ['I am out of my tablets', 'post_discharge', 'medicine_request'],
    ['The oil is finished and now the pain is worse', 'post_discharge', 'clinical_concern'],
    // One symptom easing must not hide another one starting.
    ['The fever is gone but the pain is back', 'post_discharge', 'clinical_concern'],
    ['Pain much less today but vomiting started', 'post_discharge', 'clinical_concern'],
    ["Please don't send me any more", 'prospect', 'opt_out'],
    ['stop texting me', 'prospect', 'opt_out'],
    ['Take me off your list', 'prospect', 'opt_out'],
    ['No thanks', 'prospect', 'opt_out'],
    ['Could I speak with a vaidya first about my knee?', 'prospect', 'wants_consultation'],
    ['We would like to come in February for 21 days. Which dates are available?', 'prospect', 'ready_to_book'],
    ['Maybe next year, not right now.', 'prospect', 'not_now'],
    ['How much does a three week stay cost?', 'prospect', 'question'],
    ['Thank you for the kind note.', 'prospect', 'positive'],
    ['That fits my schedule well', 'prospect', 'unclear'],
  ];

  test.each(cases)('"%s" (%s) -> %s', (text, track, expected) => {
    expect(analyseReply(text, { track }).category).toBe(expected);
  });

  test('an emergency is urgent and goes to a doctor even mid-unsubscribe', () => {
    const result = analyseReply('Stop messaging me, I cannot breathe properly', { track: 'post_discharge' });
    expect(result.category).toBe('emergency');
    expect(result.urgency).toBe('urgent');
    expect(result.needs_doctor).toBe(true);
  });

  test('details are collected so nobody has to ask twice', () => {
    const { details } = analyseReply('We plan to come next month for 3 weeks with my wife — I have psoriasis.', { track: 'prospect' });
    expect(details).toMatchObject({ duration_days: 21, condition: 'psoriasis', timeframe: 'next month' });
    expect(details.companions).toMatch(/wife/);
  });

  test('a patient at home is not mistaken for someone planning a trip', () => {
    const { details } = analyseReply('The medicines run out next week, for 3 weeks I have taken them.', { track: 'post_discharge' });
    expect(details.timeframe).toBeUndefined();
    expect(details.duration_days).toBeUndefined();
  });
});

describe('likelihood to come', () => {
  test('a past patient asking for a vaidya outranks an event contact who never replied', () => {
    const keen = scoreLikelihood({ track: 'prospect', source_kind: 'past_patient', details: { timeframe: 'January' } }, { category: 'wants_consultation' });
    const quiet = scoreLikelihood({ track: 'prospect', source_kind: 'event', touches: 3, details: {} });
    expect(keen.score).toBeGreaterThan(quiet.score);
    expect(keen.band).toBe('likely');
    expect(quiet.band).toBe('unlikely');
  });

  test('every score comes with its reasons', () => {
    const l = scoreLikelihood({ track: 'prospect', source_kind: 'referral', details: { duration_days: 21 } }, { category: 'question' });
    expect(l.reasons).toEqual(expect.arrayContaining(['Came through a referral', 'Asking practical questions', 'Thinking of 21 days']));
  });

  test('someone who opted out scores zero', () => {
    expect(scoreLikelihood({ stage: 'opted_out' }).score).toBe(0);
  });
});

describe('taking in the list', () => {
  test('CSV with quotes, embedded commas, a BOM and semicolons', () => {
    expect(contacts.parseCsv('﻿name,notes\n"Ellis, Margaret","said ""hello"""\n')).toEqual([
      ['name', 'notes'], ['Ellis, Margaret', 'said "hello"'],
    ]);
    expect(contacts.parseCsv('name;email\nA;a@example.com')).toEqual([['name', 'email'], ['A', 'a@example.com']]);
  });

  test('headers are matched however the spreadsheet named them', () => {
    const [row] = contacts.rowsFromCsv('Full Name,E-mail,Mobile Number,Country\nAsha Rao,ASHA@Example.com,98450 12345,India');
    expect(row).toMatchObject({ name: 'Asha Rao', email: 'ASHA@Example.com', phone: '98450 12345', country: 'India' });
  });

  test('phones are normalised; a bare ten-digit number is Indian', () => {
    expect(contacts.normalisePhone('98450 12345')).toBe('+919845012345');
    expect(contacts.normalisePhone('0044 7700 900123')).toBe('+447700900123');
    expect(contacts.normalisePhone('+1 (555) 010-2000')).toBe('+15550102000');
    expect(contacts.normalisePhone('123')).toBeNull();
  });

  test('rows that cannot be used are reported with a reason, not dropped silently', () => {
    const { contacts: ok, invalid } = contacts.prepareContacts([
      { name: 'A', email: 'a@example.com' },
      { name: 'B' },
      { name: 'C', email: 'A@example.com' },
      { name: 'D', email: 'not-an-email' },
    ], { source_kind: 'past_enquiry' });
    expect(ok).toHaveLength(1);
    expect(invalid.map((i) => i.row)).toEqual([3, 4, 5]);
    expect(invalid[1].reason).toMatch(/earlier in this file/);
  });

  test('a row that is not a contact at all is reported, not a crash', () => {
    const { invalid } = contacts.prepareContacts([null, 'text', ['a']], { source_kind: 'event' });
    expect(invalid.map((i) => i.reason)).toEqual(['Not a contact row', 'Not a contact row', 'Not a contact row']);
  });

  test('identifier hashes are keyed, not a bare SHA-256 anyone could reverse', () => {
    const plain = require('crypto').createHash('sha256').update('p:+919845012345').digest('hex');
    expect(contacts.identifierHashes({ phone: '+919845012345' })).not.toContain(plain);
  });

  test('no reason on record to write to someone means they are not imported', () => {
    const { contacts: ok, invalid } = contacts.prepareContacts([{ name: 'A', email: 'a@example.com' }]);
    expect(ok).toHaveLength(0);
    expect(invalid[0].reason).toMatch(/reason on record/);
  });

  test('WhatsApp consent is per person and needs a phone', () => {
    const { contacts: ok } = contacts.prepareContacts([
      { email: 'a@example.com', whatsapp_opt_in: 'yes' },
      { email: 'b@example.com', phone: '+919845012345', whatsapp_opt_in: 'Yes' },
      { email: 'c@example.com', phone: '+919845012346' },
    ], { source_kind: 'event' });
    expect(ok.map((c) => c.whatsapp_opt_in)).toEqual([false, true, false]);
  });
});
