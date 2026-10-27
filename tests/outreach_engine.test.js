/**
 * Outreach engine, end to end over the demo store.
 *
 * These follow a contact through what actually happens to them: imported,
 * written to at the right hour, held to the day's limits, replied to, and
 * routed — to admissions as a case, to a doctor when their health is
 * involved, or off the list for good when they say stop.
 */

'use strict';

const store = require('../demo/store');
const repo = require('../outreach/repo_demo');
const { createEngine } = require('../outreach/engine');
const { tokenFor, verifyToken } = require('../outreach/unsubscribe');
const { localClock } = require('../outreach/timezones');

const DAY = 86400000;

/** The next Tuesday at 06:30 UTC — midday in India, inside the window. */
function nextTuesdayMidday() {
  const d = new Date();
  d.setUTCHours(6, 30, 0, 0);
  while (d.getUTCDay() !== 2 || d <= new Date()) d.setUTCDate(d.getUTCDate() + 1);
  return d;
}

function fakeSender({ fail = false } = {}) {
  const sent = [];
  return {
    sent,
    ready: () => true,
    async send(note) {
      if (fail) return { status: 'failed', error: 'mailbox unavailable' };
      sent.push(note);
      return { status: 'sent', provider_message_id: `pm-${sent.length}` };
    },
  };
}

let clock;
let sender;
let engine;

function build(options = {}) {
  sender = fakeSender(options);
  engine = createEngine({
    repo, sender, now: () => clock, random: () => 0, whatsappTemplateReady: () => true,
  });
}

beforeEach(() => {
  store.reset();
  // Start from an empty outreach list; keep the cases, which import and
  // after-care enrolment read.
  store.collections.OUTREACH_CONTACTS.length = 0;
  store.collections.OUTREACH_MESSAGES.length = 0;
  store.collections.OUTREACH_SUPPRESSIONS.length = 0;
  // No discharged patients unless a test adds one.
  store.collections.CASES = store.collections.CASES.filter((c) => !['discharged', 'post_discharge_followup'].includes(c.status));
  clock = nextTuesdayMidday();
  build();
});

const india = (n) => ({ name: `Guest ${n}`, email: `guest${n}@example.in`, country: 'India' });
const contactByEmail = (email) => store.collections.OUTREACH_CONTACTS.find((c) => c.email === email);
const messagesFor = (id) => store.collections.OUTREACH_MESSAGES.filter((m) => m.contact_id === id);

async function setMode(mode) {
  await repo.saveSettings({ ...(await repo.getSettings()), mode });
}

describe('importing the list', () => {
  test('new people are added; known, opted-out and in-conversation people are not', async () => {
    const openCase = store.list('CASES').find((c) => c.email && c.status === 'new_inquiry');
    await repo.suppress(require('../outreach/contacts').identifierHashes({ email: 'gone@example.com' }), 'opt_out');
    await engine.importContacts([india(1)], { source_kind: 'past_enquiry' });

    const result = await engine.importContacts([
      india(1),
      india(2),
      { name: 'Gone', email: 'gone@example.com' },
      { name: openCase.name, email: openCase.email },
      { name: 'Nobody' },
    ], { source_kind: 'past_enquiry' });

    expect(result).toMatchObject({ created: 1, already_known: 1, opted_out_before: 1, in_conversation: 1 });
    expect(result.invalid).toHaveLength(1);
    expect(contactByEmail(openCase.email.toLowerCase()).stage).toBe('skipped');
  });
});

describe('review mode — the default', () => {
  test('notes wait for a person; nothing is sent by itself', async () => {
    await engine.importContacts([india(1), india(2)], { source_kind: 'past_enquiry' });
    const summary = await engine.runCycle();

    expect(summary.queued_for_review).toBe(2);
    expect(sender.sent).toHaveLength(0);
    expect(store.collections.OUTREACH_MESSAGES.every((m) => m.status === 'pending_review')).toBe(true);
  });

  test('running the round twice does not queue a second note', async () => {
    await engine.importContacts([india(1)], { source_kind: 'past_enquiry' });
    await engine.runCycle();
    await engine.runCycle();
    expect(store.collections.OUTREACH_MESSAGES).toHaveLength(1);
  });

  test('approving sends the edited note and schedules the next one', async () => {
    await engine.importContacts([india(1)], { source_kind: 'past_enquiry' });
    await engine.runCycle();
    const [note] = store.collections.OUTREACH_MESSAGES;

    const result = await engine.approveMessage(note.id, { body: 'Dear Guest ji\n\nNamaskar!\n\nEdited.\n\nTake care', actor: 'Priya Nair' });
    expect(result.ok).toBe(true);
    expect(sender.sent[0].body).toMatch(/Edited\./);

    const contact = contactByEmail('guest1@example.in');
    expect(contact).toMatchObject({ stage: 'active', step_index: 1, touches: 1 });
    const next = new Date(contact.next_due_at);
    expect(next - clock).toBeGreaterThanOrEqual(3 * DAY);
    expect(localClock(next, 'Asia/Kolkata').weekday).not.toBe(0);

    expect((await engine.approveMessage(note.id)).status).toBe(409);
  });

  test('two people pressing Send at once send the note once', async () => {
    await engine.importContacts([india(1)], { source_kind: 'past_enquiry' });
    await engine.runCycle();
    const [note] = store.collections.OUTREACH_MESSAGES;

    const results = await Promise.all([engine.approveMessage(note.id), engine.approveMessage(note.id)]);
    expect(sender.sent).toHaveLength(1);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(1);
  });

  test('a failed delivery does not echo the provider\'s error to the browser', async () => {
    build({ fail: true });
    await engine.importContacts([india(1)], { source_kind: 'past_enquiry' });
    await engine.runCycle();
    const result = await engine.approveMessage(store.collections.OUTREACH_MESSAGES[0].id);
    expect(result.status).toBe(502);
    expect(result.error).not.toMatch(/mailbox unavailable/);
  });

  test('skipping a note moves on without counting it as a touch', async () => {
    await engine.importContacts([india(1)], { source_kind: 'past_enquiry' });
    await engine.runCycle();
    await engine.skipMessage(store.collections.OUTREACH_MESSAGES[0].id);
    expect(contactByEmail('guest1@example.in')).toMatchObject({ step_index: 1, touches: 0 });
    expect(sender.sent).toHaveLength(0);
  });
});

describe('auto mode and the daily limits', () => {
  test('only ten first notes go out in a day, however many are due', async () => {
    await setMode('auto');
    await engine.importContacts(Array.from({ length: 15 }, (_, i) => india(i)), { source_kind: 'past_enquiry' });

    const first = await engine.runCycle();
    expect(first.sent).toBe(10);
    expect(first.deferred.new_contact_limit).toBe(5);

    const again = await engine.runCycle();
    expect(again.sent).toBe(0);
    expect(sender.sent).toHaveLength(10);
  });

  test('nobody is written to outside their own daytime', async () => {
    await setMode('auto');
    await engine.importContacts([
      india(1),
      { name: 'Hans', email: 'hans@example.de', country: 'Germany' }, // 07:30 in Berlin
    ], { source_kind: 'past_enquiry' });

    const summary = await engine.runCycle();
    expect(summary.sent).toBe(1);
    expect(summary.waiting_for_daytime).toBe(1);
    expect(sender.sent[0].contact.email).toBe('guest1@example.in');
  });

  test('a failed delivery is retried tomorrow, not hammered', async () => {
    build({ fail: true });
    await setMode('auto');
    await engine.importContacts([india(1)], { source_kind: 'past_enquiry' });
    const summary = await engine.runCycle();

    expect(summary.failed).toBe(1);
    const contact = contactByEmail('guest1@example.in');
    expect(contact.touches).toBe(0);
    expect(new Date(contact.next_due_at) - clock).toBe(DAY);
    expect(contact.hold_reason).toMatch(/mailbox unavailable/);
  });

  test('a phone number without WhatsApp consent is held for staff, not messaged', async () => {
    await setMode('auto');
    await engine.importContacts([{ name: 'Arjun', phone: '9900112233', country: 'India' }], { source_kind: 'event' });
    const summary = await engine.runCycle();

    expect(summary.held).toBe(1);
    expect(sender.sent).toHaveLength(0);
    expect(store.collections.OUTREACH_CONTACTS[0].hold_reason).toMatch(/not agreed/);
  });

  test('a held contact is released by itself once they can be reached', async () => {
    await setMode('auto');
    await engine.importContacts([{ name: 'Arjun', phone: '9900112233', country: 'India' }], { source_kind: 'event' });
    await engine.runCycle();
    const [arjun] = store.collections.OUTREACH_CONTACTS;
    await repo.updateContact(arjun.id, { email: 'arjun@example.in' });

    await engine.runCycle();
    expect(sender.sent).toHaveLength(1);
    expect(store.find('OUTREACH_CONTACTS', arjun.id)).toMatchObject({ stage: 'active', hold_reason: null });
  });

  test('the whole sequence ends after the fourth note', async () => {
    await setMode('auto');
    await engine.importContacts([india(1)], { source_kind: 'past_enquiry' });
    for (let i = 0; i < 4; i += 1) {
      await engine.runCycle();
      const c = contactByEmail('guest1@example.in');
      if (c.next_due_at) clock = new Date(new Date(c.next_due_at).getTime() + 60000);
    }
    const contact = contactByEmail('guest1@example.in');
    expect(contact).toMatchObject({ stage: 'completed', touches: 4, next_due_at: null });
    expect(sender.sent.map((n) => n.subject)).toEqual([
      'Ayurveda care at vaidyagrama', 'Re: Ayurveda care at vaidyagrama', 'Re: Ayurveda care at vaidyagrama', 'Re: Ayurveda care at vaidyagrama',
    ]);
  });
});

describe('when someone replies', () => {
  async function imported() {
    await engine.importContacts([india(1)], { source_kind: 'past_enquiry' });
    await engine.runCycle();
    return contactByEmail('guest1@example.in');
  }

  test('the sequence stops, the queued note is withdrawn, and admissions gets a case', async () => {
    const contact = await imported();
    const casesBefore = store.list('CASES').length;

    const result = await engine.recordReply(contact.id, 'We would like to come in February for 21 days. Which dates are available?');

    expect(result.analysis.category).toBe('ready_to_book');
    expect(result.contact.stage).toBe('handed_off');
    expect(result.contact.next_due_at).toBeNull();
    expect(result.contact.details).toMatchObject({ duration_days: 21 });
    expect(messagesFor(contact.id).find((m) => m.direction === 'out').status).toBe('skipped');

    expect(store.list('CASES')).toHaveLength(casesBefore + 1);
    const kase = store.find('CASES', result.case_id);
    expect(kase).toMatchObject({ priority: 'HIGH', referral_source: 'OUTREACH' });
    expect(store.list('NOTIFICATIONS')[0]).toMatchObject({ recipient_role: 'admissions', priority: 'HIGH' });
  });

  test('asking for a vaidya raises the likelihood score with the reason shown', async () => {
    const contact = await imported();
    const before = contact.likelihood;
    const { contact: after } = await engine.recordReply(contact.id, 'Could I speak with a vaidya first?');
    expect(after.likelihood).toBeGreaterThan(before);
    expect(after.likelihood_reasons).toContain('Asked to speak with a vaidya');
  });

  test('"stop" is final — including for a future import of the same person', async () => {
    const contact = await imported();
    const { contact: after } = await engine.recordReply(contact.id, 'STOP');
    expect(after.stage).toBe('opted_out');

    const reimport = await engine.importContacts([india(1)], { source_kind: 'past_enquiry' });
    expect(reimport.opted_out_before).toBe(1);
    expect((await engine.resume(contact.id)).status).toBe(409);
  });

  test('"not now" is respected and checked back on in about three months', async () => {
    const contact = await imported();
    const { contact: after } = await engine.recordReply(contact.id, 'Maybe next year, not right now.');
    expect(after.stage).toBe('snoozed');
    const days = (new Date(after.next_due_at) - clock) / DAY;
    expect(days).toBeGreaterThanOrEqual(90);
    expect(days).toBeLessThan(93);
  });
});

describe('after-care', () => {
  function discharge(daysAgo, extra = {}) {
    const arrival = new Date(clock - (daysAgo + 21) * DAY).toISOString().slice(0, 10);
    return store.insert('CASES', {
      id: 'CX1', patient_id: 'PX1', name: 'Anil Kumar', country: '🇮🇳 IN', email: 'anil@example.in',
      phone: '+91 98765 01234', status: 'discharged', health_condition: 'Lumbar spondylosis',
      arrival_request_date: arrival, stay_nights: 21, ...extra,
    });
  }

  test('a discharged patient is enrolled and gets the welfare check, by WhatsApp', async () => {
    discharge(4);
    const summary = await engine.runCycle();
    expect(summary.enrolled).toBe(1);

    const contact = store.collections.OUTREACH_CONTACTS.find((c) => c.case_id === 'CX1');
    expect(contact.track).toBe('post_discharge');
    const [note] = messagesFor(contact.id);
    expect(note).toMatchObject({ step_key: 'welfare_check', channel: 'whatsapp', status: 'pending_review' });
    expect(note.body).toMatch(/^Dear Anil ji\n\nNamaskar!/);
  });

  test('a patient is enrolled only once', async () => {
    discharge(4);
    await engine.runCycle();
    expect((await engine.runCycle()).enrolled).toBe(0);
  });

  test('a health complaint reaches the doctors as high priority', async () => {
    discharge(4);
    await engine.runCycle();
    const contact = store.collections.OUTREACH_CONTACTS[0];

    const result = await engine.recordReply(contact.id, 'The back pain has come back since yesterday and I feel weak.');
    expect(result.analysis.category).toBe('clinical_concern');
    const alert = store.list('NOTIFICATIONS').find((n) => n.recipient_role === 'medical');
    expect(alert).toMatchObject({ priority: 'HIGH' });
    expect(alert.body).toMatch(/back pain has come back/);
    expect(result.routed).toContain('Doctors alerted.');
  });

  test('an emergency reaches the doctors as urgent', async () => {
    discharge(4);
    await engine.runCycle();
    const contact = store.collections.OUTREACH_CONTACTS[0];
    await engine.recordReply(contact.id, 'I have chest pain since this morning');
    expect(store.list('NOTIFICATIONS').find((n) => n.recipient_role === 'medical').priority).toBe('URGENT');
  });

  test('a medicine request goes to the vaidya, without jumping the queue', async () => {
    discharge(4);
    await engine.runCycle();
    const contact = store.collections.OUTREACH_CONTACTS[0];
    const result = await engine.recordReply(contact.id, 'Feeling better. My medicines will run out next week, can I get more?');
    expect(result.analysis.category).toBe('medicine_request');
    expect(store.list('NOTIFICATIONS').find((n) => n.recipient_role === 'medical')).toMatchObject({ priority: 'NORMAL', notification_type: 'outreach_medicine' });
    expect(result.routed).toContain('Sent to their vaidya.');
  });

  test('"doing well" goes to the doctors, files no case, and the check-ins carry on', async () => {
    discharge(4);
    await engine.runCycle();
    const contact = store.collections.OUTREACH_CONTACTS[0];
    const casesBefore = store.list('CASES').length;

    const result = await engine.recordReply(contact.id, 'Doing well, thank you, sleeping much better.');
    expect(store.list('NOTIFICATIONS').find((n) => n.recipient_role === 'medical').priority).toBe('NORMAL');
    expect(result.routed).toContain('Shared with the doctors.');
    expect(store.list('CASES')).toHaveLength(casesBefore);

    // The waiting welfare check was answered by the reply, so they move
    // on to the routine & medicines check on day 14.
    const after = store.find('OUTREACH_CONTACTS', contact.id);
    expect(after.stage).toBe('active');
    expect(after.step_index).toBe(1);
    expect(after.next_due_at).not.toBeNull();
  });

  test('a reply never causes the same stay to be enrolled twice', async () => {
    discharge(4);
    await engine.runCycle();
    const contact = store.collections.OUTREACH_CONTACTS[0];
    const result = await engine.recordReply(contact.id, 'The back pain has come back.');

    const after = store.find('OUTREACH_CONTACTS', contact.id);
    expect(after.case_id).toBe('CX1');
    expect(after.reply_case_id).toBe(result.case_id);
    expect(result.case_id).not.toBe('CX1');

    expect((await engine.runCycle()).enrolled).toBe(0);
    expect(store.collections.OUTREACH_CONTACTS.filter((c) => c.track === 'post_discharge')).toHaveLength(1);
  });
});

describe('replies arriving on a live channel', () => {
  test('an unknown sender is not outreach business', async () => {
    expect(await engine.onInbound({ phone: '+15550000000', text: 'hello' })).toBeNull();
  });

  test('"stop" on WhatsApp opts out and tells the channel not to draft a reply', async () => {
    await engine.importContacts([{ name: 'Asha', phone: '+919845012345', email: 'asha@example.in', whatsapp_opt_in: 'yes' }], { source_kind: 'event' });
    const result = await engine.onInbound({ phone: '98450 12345', text: 'STOP', channel: 'whatsapp' });
    expect(result.suppress_reply).toBe(true);
    expect(contactByEmail('asha@example.in').stage).toBe('opted_out');
  });

  test('someone already in conversation can still say stop', async () => {
    await engine.importContacts([india(1)], { source_kind: 'past_enquiry' });
    const contact = contactByEmail('guest1@example.in');
    await engine.recordReply(contact.id, 'How much does it cost?');
    expect(contactByEmail('guest1@example.in').stage).toBe('handed_off');

    const later = await engine.onInbound({ email: 'GUEST1@example.in', text: 'Please do not email me again' });
    expect(later.suppress_reply).toBe(true);
    expect(contactByEmail('guest1@example.in').stage).toBe('opted_out');
  });
});

describe('unsubscribe links', () => {
  test('a valid token verifies; a tampered one or another contact\'s does not', () => {
    const token = tokenFor('OC001');
    expect(verifyToken('OC001', token)).toBe(true);
    expect(verifyToken('OC002', token)).toBe(false);
    expect(verifyToken('OC001', `${token.slice(0, -1)}x`)).toBe(false);
    expect(verifyToken('OC001', undefined)).toBe(false);
  });

  test('a link for one tenant does not work for another', () => {
    expect(verifyToken('OC001', tokenFor('OC001', 'hospital-a'), 'hospital-b')).toBe(false);
    expect(verifyToken('OC001', tokenFor('OC001', 'hospital-a'), 'hospital-a')).toBe(true);
  });
});

describe('the demo seed', () => {
  test('has someone in every state the screen shows', () => {
    store.reset();
    const stages = new Set(store.collections.OUTREACH_CONTACTS.map((c) => c.stage));
    for (const s of ['queued', 'active', 'held', 'snoozed', 'handed_off', 'completed', 'opted_out']) {
      expect(stages).toContain(s);
    }
    expect(store.collections.OUTREACH_MESSAGES.filter((m) => m.status === 'pending_review').length).toBeGreaterThan(0);
  });
});
