/**
 * The AI team picture: names, and the outreach room's state.
 *
 * The names are display text a hospital types into System Settings, so
 * they are cleaned and bounded like any other input. The outreach room is
 * a drawing of the outreach engine's state; these tests pin it to the
 * engine's own rules — whether a clock shows day or night is the engine's
 * `isWithinWindow`, and where a reply is drawn going is where the engine
 * sends it.
 */

'use strict';

const { normaliseTeam, loadTeam, saveTeam, ROLES, NAME_MAX, TAGLINE_MAX } = require('../agent_team/config');
const { buildRoomState, groupContacts, topLikely, destinationsOf } = require('../agent_team/outreach_room');

describe('the team names', () => {
  test('an empty config gets the original team', () => {
    const team = normaliseTeam(null);
    expect(team.display).toBe('both');
    expect(team.pace).toBe('normal');
    expect(team.time).toBe('auto');
    expect(Object.keys(team.members)).toEqual(ROLES.map((r) => r.id));
    expect(team.members.front).toEqual({ name: 'Tulsi', tagline: 'First to say Namaskar', colour: 'leaf' });
    expect(team.members.outreach.name).toBe('Elaichi');
  });

  test('names are cleaned and bounded', () => {
    const team = normaliseTeam({
      members: {
        front: { name: '  <b>Meera</b>\u0007  ', tagline: 'x'.repeat(200) },
        sorter: { name: 'A'.repeat(50) },
      },
    });
    expect(team.members.front.name).toBe('bMeera/b');
    expect(team.members.front.tagline).toHaveLength(TAGLINE_MAX);
    expect(team.members.sorter.name).toHaveLength(NAME_MAX);
  });

  test('a name cleared on purpose stays cleared', () => {
    expect(normaliseTeam({ members: { writer: { name: '' } } }).members.writer.name).toBe('');
  });

  test('unknown options, colours and helpers fall back or are dropped', () => {
    const team = normaliseTeam({
      display: 'everything', pace: 'warp', time: 'dusk',
      members: { manager: { colour: 'neon' }, intruder: { name: 'Mallory' } },
    });
    expect(team.display).toBe('both');
    expect(team.pace).toBe('normal');
    expect(team.time).toBe('auto');
    expect(team.members.manager.colour).toBe('plum');
    expect(team.members.intruder).toBeUndefined();
  });

  test('saved names round-trip in demo mode, per tenant', async () => {
    await saveTeam(null, 'tenant-a', { members: { front: { name: 'Meera' } } }, 'Admin');
    expect((await loadTeam(null, 'tenant-a')).members.front.name).toBe('Meera');
    expect((await loadTeam(null, 'tenant-b')).members.front.name).toBe('Tulsi');
  });
});

describe('where a reply is drawn going', () => {
  const cases = [
    ['opt_out', 'prospect', {}, ['never']],
    ['wrong_person', 'post_discharge', {}, ['never']],
    ['positive', 'post_discharge', {}, ['doctors']],
    ['emergency', 'post_discharge', { needs_doctor: true }, ['doctors', 'admissions']],
    ['clinical_concern', 'prospect', { needs_doctor: true }, ['doctors']],
    ['wants_consultation', 'prospect', { needs_doctor: false }, ['admissions']],
    ['wants_consultation', 'post_discharge', { needs_doctor: true }, ['doctors', 'admissions']],
    ['ready_to_book', 'prospect', {}, ['admissions']],
    ['question', 'prospect', {}, ['admissions']],
    ['not_now', 'prospect', {}, ['later']],
    ['not_now', 'post_discharge', {}, ['doctors']],
    ['unclear', 'prospect', {}, ['admissions']],
  ];

  test.each(cases)('%s from a %s contact', (category, track, extra, expected) => {
    expect(destinationsOf({ category, ...extra }, track)).toEqual(expected);
  });
});

describe('where a reply is drawn going matches where the engine sends it', () => {
  // Each reply is recorded through the real outreach engine (demo storage),
  // and the destinations the picture draws are compared with the routing
  // notes the engine itself wrote.
  const store = require('../demo/store');
  const { engineFor } = require('../outreach');
  const repo = require('../outreach/repo_demo');

  function engineDestinations(notes) {
    const text = notes.join(' ');
    const out = [];
    if (/never be written to again/.test(text)) return ['never'];
    if (/Doctors alerted|Sent to their vaidya|Shared with the doctors/.test(text)) out.push('doctors');
    if (/Admissions notified/.test(text)) out.push('admissions');
    if (/Will check back around/.test(text)) out.push('later');
    if (!out.length && /Filed as a case/.test(text)) out.push('admissions');
    return out;
  }

  const replies = [
    'Please stop writing to me', 'Wrong number, this is not me', 'Doing well, thank you so much!',
    'I have chest pain and cannot breathe', 'The pain is back since last week and there is swelling',
    'Can I get more of the medicines you prescribed?', 'I would like an online consultation with a vaidya',
    'We plan to come in March for three weeks', 'What does a 21 day stay cost?',
    'Not now, maybe next year', 'ok',
  ];

  test.each(['prospect', 'post_discharge'])('for a %s contact', async (track) => {
    for (const text of replies) {
      store.reset();
      // Someone mid-sequence on this track (the demo's after-care patients
      // have all finished or replied, so one is put back in sequence).
      const contact = (await repo.listContacts({ track })).find((c) => c.stage !== 'opted_out');
      await repo.updateContact(contact.id, { stage: 'active' });
      const result = await engineFor(null).recordReply(contact.id, text, { actor: 'test' });
      const drawn = destinationsOf(result.analysis, track);
      expect({ text, drawn }).toEqual({ text, drawn: engineDestinations(result.routed) });
    }
  });
});

describe('the outreach room', () => {
  // Monday 26 October 2026, 05:30 UTC: 11:00 in India, 05:30 in London,
  // 01:30 in New York. The village's day began at 18:30 UTC on the 25th.
  const now = new Date('2026-10-26T05:30:00Z');
  const since = new Date('2026-10-25T18:30:00Z');
  const settings = {
    enabled: true, mode: 'review', daily_total_limit: 25, daily_new_limit: 10,
    whatsapp_daily_limit: 10, min_days_between: 3, window_start_hour: 10, window_end_hour: 18,
  };
  const overview = {
    settings,
    today: { total: 7, first_touch: 3, whatsapp: 2, limits: { total: 25, first_touch: 10, whatsapp: 10 } },
    counts: { pending_review: 4 },
    channels: { email: true, whatsapp: false, whatsapp_template: false },
  };
  const person = (overrides) => ({
    track: 'prospect', stage: 'active', step_index: 0, country: 'India', likelihood: 40, name: 'Test Person', ...overrides,
  });
  const contacts = [
    person({ stage: 'queued', step_index: 0, country: 'United Kingdom', name: 'Margaret Ellis', likelihood: 82 }),
    person({ stage: 'queued', step_index: 0, country: 'United Kingdom', likelihood: 30 }),
    person({ stage: 'active', step_index: 1, country: 'India', likelihood: 64, last_contacted_at: '2026-10-26T04:00:00Z' }),
    person({ stage: 'held', step_index: 2, country: 'United States', likelihood: 51 }),
    person({ stage: 'snoozed', step_index: 1, country: 'India' }),
    person({ stage: 'opted_out', country: 'India', likelihood: 99, name: 'Should Not Show' }),
    person({ stage: 'skipped', country: 'India' }),
    person({ stage: 'paused', country: 'India', last_contacted_at: '2026-10-25T10:00:00Z' }),
    person({ track: 'post_discharge', stage: 'active', step_index: 0, country: 'India', last_contacted_at: '2026-10-25T19:00:00Z' }),
    person({ track: 'post_discharge', stage: 'active', step_index: 2, country: 'Germany' }),
  ];
  const replies = [
    { id: 'r1', sent_at: '2026-10-25T09:00:00Z', analysis: { category: 'question', label: 'Has questions' }, contact: { name: 'Lakshmi Iyer', track: 'prospect' } },
    { id: 'r2', sent_at: '2026-10-25T11:00:00Z', analysis: { category: 'emergency', label: 'Possible emergency', needs_doctor: true, urgency: 'urgent' }, contact: { name: 'Ravi K', track: 'post_discharge' } },
  ];

  const room = buildRoomState({
    overview, groups: groupContacts(contacts, since), likely: topLikely(contacts), replies, now, demo: true,
  });

  test("today's limits and the waiting count come from the engine's own figures", () => {
    expect(room.today).toEqual({
      notes: { used: 7, limit: 25 }, first_notes: { used: 3, limit: 10 }, whatsapp: { used: 2, limit: 10 },
    });
    expect(room.waiting_for_review).toBe(4);
    expect(room.mode).toBe('review');
  });

  test('the board counts who is due which note on each track', () => {
    expect(room.tracks.prospect.map((s) => s.people)).toEqual([2, 1, 1, 0]);
    expect(room.tracks.post_discharge.map((s) => s.people)).toEqual([1, 0, 1, 0]);
    expect(room.tracks.prospect[1]).toMatchObject({ day: 4, label: 'Gentle follow-up' });
    expect(room.checking_back).toBe(1);
  });

  test('every stage lands in exactly one drawer', () => {
    const byKey = Object.fromEntries(room.drawers.map((d) => [d.key, d.people]));
    expect(byKey).toEqual({
      to_start: 2, in_sequence: 3, needs_help: 1, checking_back: 1, with_team: 1, paused: 1, finished: 0, opted_out: 1,
    });
    expect(room.drawers.reduce((n, d) => n + d.people, 0)).toBe(contacts.length);
  });

  test("clocks show where people live, and day or night by the engine's window", () => {
    const byPlace = Object.fromEntries(room.clocks.map((c) => [c.place, c]));
    expect(room.clocks[0].place).toBe('India');          // most people first
    expect(byPlace.India).toMatchObject({ time: '11:00', weekday: 'Mon', daytime: true });
    expect(byPlace['United Kingdom']).toMatchObject({ time: '05:30', daytime: false, people: 2 });
    expect(byPlace['United States'].daytime).toBe(false);
    expect(room.clocks.length).toBeLessThanOrEqual(4);
  });

  test('replies are newest first, with first names only and where they went', () => {
    expect(room.replies.map((r) => r.id)).toEqual(['r2', 'r1']);
    expect(room.replies[0]).toMatchObject({ first_name: 'Ravi', urgent: true, destinations: ['doctors', 'admissions'] });
    expect(room.replies[1]).toMatchObject({ first_name: 'Lakshmi', destinations: ['admissions'] });
  });

  test('most likely to come leaves out anyone who opted out', () => {
    expect(room.likely.map((l) => l.score)).toEqual([82, 64, 51]);
    expect(room.likely.some((l) => l.first_name === 'Should')).toBe(false);
    expect(room.likely[0].first_name).toBe('Margaret');
  });

  test('notes sent today are counted from deliveries, not from notes written', () => {
    // Two deliveries since the village's midnight; one from the day before.
    expect(room.sent_today).toBe(2);
  });

  test('grouped rows from SQL count the same as the contacts they stand for', () => {
    const fromSql = buildRoomState({
      overview,
      groups: [
        { track: 'prospect', stage: 'queued', step_index: 0, country: 'United Kingdom', timezone: null, people: 2, sent_today: 0 },
        { track: 'prospect', stage: 'active', step_index: 1, country: 'India', timezone: null, people: 900, sent_today: 3 },
      ],
      now,
    });
    expect(fromSql.tracks.prospect[1].people).toBe(900);
    expect(fromSql.sent_today).toBe(3);
    expect(fromSql.clocks[0]).toMatchObject({ place: 'India', people: 900 });
  });

  test('with nobody to write to, the house clock still shows', () => {
    const empty = buildRoomState({ overview, now });
    expect(empty.clocks).toHaveLength(1);
    expect(empty.clocks[0]).toMatchObject({ place: 'India', people: 0 });
  });

  test('the demo engine and dataset produce a complete room', async () => {
    const store = require('../demo/store');
    store.reset();
    const { engineFor } = require('../outreach');
    const repo = require('../outreach/repo_demo');
    const all = await repo.listContacts({});
    const live = buildRoomState({
      overview: await engineFor(null).overview(),
      groups: groupContacts(all, since),
      likely: topLikely(all),
      replies: await repo.listRecentReplies(30),
      now: new Date(),
      demo: true,
    });
    expect(live.drawers).toHaveLength(8);
    expect(live.drawers.reduce((n, d) => n + d.people, 0)).toBe(all.length);
    expect(live.tracks.prospect).toHaveLength(4);
    expect(live.clocks.length).toBeGreaterThan(0);
    expect(JSON.stringify(live)).not.toMatch(/identifier_hashes|@/);
  });
});
