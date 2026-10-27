/**
 * AyuIQ — The outreach room, as the console draws it
 *
 * The Live Agent Console shows the outreach agent as one helper at a desk:
 * a board of who is due which note, clocks for where those people live,
 * jars for the day's limits, and pigeonholes where replies are sorted.
 * Everything on that picture comes from here, and everything here comes
 * from the outreach engine's own state and its own rules — the same
 * `isWithinWindow` that decides whether a note may go is what lights the
 * sun or the moon over a clock. The picture cannot drift from the agent
 * because it does not keep any rules of its own.
 *
 * It reads contacts as groups — one row per (track, stage, step, country,
 * timezone) with a head count — so the database can count every contact
 * rather than the console reading a capped list (routes/agent_team.js).
 *
 * Pure: the state and the clock are passed in, so it is tested exactly.
 */

'use strict';

const cadence = require('../outreach/cadence');
const { zoneFor, DEFAULT_ZONE } = require('../outreach/timezones');

// The people the agent will still write to.
const IN_PLAY = new Set(['queued', 'active', 'held', 'snoozed']);
// Stages on the board: their next note is a step of their track.
const ON_TRACK = new Set(['queued', 'active', 'held']);

const MAX_CLOCKS = 4;
const MAX_REPLIES = 8;
const MAX_LIKELY = 3;

// Labels match the Outreach screen's own vocabulary. "Already talking to
// us" (skipped) is with the team; every stage has exactly one drawer.
const DRAWERS = [
  { key: 'to_start',      label: 'Not yet written to', stages: ['queued'] },
  { key: 'in_sequence',   label: 'In sequence',        stages: ['active'] },
  { key: 'needs_help',    label: 'Needs your help',    stages: ['held'] },
  { key: 'checking_back', label: 'Checking back later', stages: ['snoozed'] },
  { key: 'with_team',     label: 'With the team',      stages: ['handed_off', 'replied', 'skipped'] },
  { key: 'paused',        label: 'Paused',             stages: ['paused'] },
  { key: 'finished',      label: 'Sequence finished',  stages: ['completed'] },
  { key: 'opted_out',     label: 'Opted out',          stages: ['opted_out'] },
];

/**
 * Where a reply was sent, read from how it was classified. Mirrors
 * `route()` in outreach/engine.js; tests/agent_team.test.js checks the two
 * agree by recording real replies through the engine.
 */
function destinationsOf(analysis, track) {
  const category = (analysis && analysis.category) || 'unclear';
  if (category === 'opt_out' || category === 'wrong_person') return ['never'];

  const isAfterCare = track === 'post_discharge';
  if (isAfterCare && category === 'positive') return ['doctors'];

  const out = [];
  if ((analysis && analysis.needs_doctor) || isAfterCare) out.push('doctors');
  if (['wants_consultation', 'ready_to_book', 'question', 'emergency'].includes(category)) out.push('admissions');
  if (category === 'not_now' && !isAfterCare) out.push('later');
  // Anything else is still filed as a case for the team to answer.
  if (!out.length) out.push('admissions');
  return out;
}

function firstName(name) {
  const first = String(name || '').trim().split(/\s+/)[0];
  return first || 'Someone';
}

/**
 * Contacts as the groups the picture counts, for when every contact is
 * already in memory (demo mode). SQL mode gets the same rows from a GROUP BY.
 */
function groupContacts(contacts, sinceDate) {
  const groups = new Map();
  contacts.forEach((c) => {
    const key = [c.track, c.stage, c.step_index || 0, c.country || '', c.timezone || ''].join('|');
    const group = groups.get(key) || {
      track: c.track, stage: c.stage, step_index: c.step_index || 0,
      country: c.country || null, timezone: c.timezone || null, people: 0, sent_today: 0,
    };
    group.people += 1;
    if (c.last_contacted_at && new Date(c.last_contacted_at) >= sinceDate) group.sent_today += 1;
    groups.set(key, group);
  });
  return [...groups.values()];
}

/** The prospects most likely to come, as the SQL query returns them. */
function topLikely(contacts) {
  return contacts
    .filter((c) => c.track === 'prospect' && c.stage !== 'opted_out' && typeof c.likelihood === 'number')
    .sort((a, b) => b.likelihood - a.likelihood)
    .slice(0, MAX_LIKELY)
    .map((c) => ({
      name: c.name, country: c.country, likelihood: c.likelihood,
      likelihood_band: c.likelihood_band, likelihood_label: c.likelihood_label,
    }));
}

const sum = (rows) => rows.reduce((n, g) => n + Number(g.people || 0), 0);

function tracks(groups) {
  return Object.fromEntries(Object.entries(cadence.TRACKS).map(([track, steps]) => [
    track,
    steps.map((step, index) => ({
      key: step.key,
      day: step.day,
      label: step.label,
      people: sum(groups.filter((g) => g.track === track && ON_TRACK.has(g.stage) && Number(g.step_index) === index)),
    })),
  ]));
}

function drawers(groups) {
  return DRAWERS.map((d) => ({
    key: d.key,
    label: d.label,
    people: sum(groups.filter((g) => d.stages.includes(g.stage))),
  }));
}

/** Clocks for where the people still being written to live, busiest first. */
function clocks(groups, settings, now) {
  const byZone = new Map();
  groups.filter((g) => IN_PLAY.has(g.stage)).forEach((g) => {
    const zone = zoneFor(g);
    const entry = byZone.get(zone) || { zone, people: 0, countries: new Map(), sample: g };
    entry.people += Number(g.people);
    const country = (g.country || '').trim();
    if (country) entry.countries.set(country, (entry.countries.get(country) || 0) + Number(g.people));
    byZone.set(zone, entry);
  });
  if (!byZone.size) {
    byZone.set(DEFAULT_ZONE, { zone: DEFAULT_ZONE, people: 0, countries: new Map([['India', 1]]), sample: { country: 'India' } });
  }

  return [...byZone.values()]
    .sort((a, b) => b.people - a.people || a.zone.localeCompare(b.zone))
    .slice(0, MAX_CLOCKS)
    .map((z) => {
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: z.zone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
      }).formatToParts(now);
      const pick = (type) => (parts.find((p) => p.type === type) || {}).value;
      const country = [...z.countries.entries()].sort((a, b) => b[1] - a[1])[0];
      return {
        zone: z.zone,
        place: country ? country[0] : z.zone.split('/').pop().replace(/_/g, ' '),
        people: z.people,
        time: `${pick('hour')}:${pick('minute')}`,
        weekday: pick('weekday'),
        // The engine's own test for whether a note may go to them now.
        daytime: cadence.isWithinWindow(now, z.sample, settings),
      };
    });
}

function replies(messages) {
  return [...messages]
    .sort((a, b) => String(b.sent_at || b.created_at).localeCompare(String(a.sent_at || a.created_at)))
    .slice(0, MAX_REPLIES)
    .map((m) => {
      const track = m.contact ? m.contact.track : 'prospect';
      return {
        id: m.id,
        at: m.sent_at || m.created_at,
        first_name: firstName(m.contact && m.contact.name),
        track,
        category: (m.analysis && m.analysis.category) || 'unclear',
        label: (m.analysis && m.analysis.label) || 'Replied',
        urgent: Boolean(m.analysis && m.analysis.urgency === 'urgent'),
        destinations: destinationsOf(m.analysis, track),
      };
    });
}

/**
 * Everything the outreach room shows.
 *
 * @param {object} input
 * @param {object} input.overview    engine.overview()
 * @param {object[]} input.groups    contacts grouped as groupContacts() returns
 * @param {object[]} input.likely    topLikely() rows
 * @param {object[]} input.replies   recent inbound messages, with contact
 * @param {Date} input.now
 * @param {boolean} input.demo
 */
function buildRoomState({ overview, groups = [], likely = [], replies: inbound = [], now, demo = false }) {
  const { settings, today, counts = {}, channels = {} } = overview;
  return {
    generated_at: now.toISOString(),
    demo,
    enabled: Boolean(settings.enabled),
    mode: settings.mode,
    window: { start_hour: settings.window_start_hour, end_hour: settings.window_end_hour },
    // Counted the way the engine counts its limits: a note uses up the day's
    // allowance when it is written, even while it waits for approval.
    today: {
      notes: { used: today.total || 0, limit: today.limits.total },
      first_notes: { used: today.first_touch || 0, limit: today.limits.first_touch },
      whatsapp: { used: today.whatsapp || 0, limit: today.limits.whatsapp },
    },
    // How many people were actually sent a note today. Only a delivery
    // sets last_contacted_at, so approving a waiting note moves this and
    // writing one does not.
    sent_today: groups.reduce((n, g) => n + Number(g.sent_today || 0), 0),
    waiting_for_review: counts.pending_review || 0,
    drawers: drawers(groups),
    tracks: tracks(groups),
    checking_back: sum(groups.filter((g) => g.stage === 'snoozed')),
    clocks: clocks(groups, settings, now),
    replies: replies(inbound),
    likely: likely.slice(0, MAX_LIKELY).map((c) => ({
      first_name: firstName(c.name),
      country: c.country || null,
      score: Number(c.likelihood),
      band: c.likelihood_band || null,
      label: c.likelihood_label || null,
    })),
    channels: { email: Boolean(channels.email), whatsapp: Boolean(channels.whatsapp) },
  };
}

module.exports = { buildRoomState, groupContacts, topLikely, destinationsOf, DRAWERS };
