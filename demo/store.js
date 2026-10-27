/**
 * AyuIQ — Demo store
 *
 * Holds the demo dataset as mutable, in-process collections.
 *
 * Why this exists: demo mode used to be read-only. Every write endpoint
 * returned `{ success: true }` and changed nothing, so approving a draft
 * left it sitting in the queue and confirming a booking freed no room.
 * Anyone shown the system could see that the buttons did not work.
 *
 * Every collection here is a live array. `mock_data.js` re-exports these
 * same array instances, so the twenty-odd read endpoints that already do
 * `require('../mock_data').CASES` pick up mutations with no change to
 * their code.
 *
 * Nothing is persisted. Restarting the server restores the seed, which is
 * exactly what you want between demo runs — and is the reason this must
 * never be reachable in production (server.js refuses to start without a
 * database when NODE_ENV=production).
 */

'use strict';

const seed = require('./dataset');
const { buildOutreachSeed } = require('./outreach_seed');

// ── Collections ─────────────────────────────────────────────
// Deep-cloned from the seed so a mutation during a demo cannot corrupt
// the module-level seed and leak into a subsequent reset().

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

const collections = {
  CASES: clone(seed.CASES),
  DRAFTS: clone(seed.DRAFTS),
  PAYMENTS: clone(seed.PAYMENTS),
  TAXI: clone(seed.TAXI),
  VAIDYAS: clone(seed.VAIDYAS),
  CONSULTATIONS: clone(seed.CONSULTATIONS),
  OCCUPANCY: clone(seed.OCCUPANCY),
  FOLLOWUPS: clone(seed.FOLLOWUPS),
  STAFF: clone(seed.STAFF),
  NOTIFICATIONS: clone(seed.NOTIFICATIONS),
  AUDIT: clone(seed.AUDIT),
  TEMPLATES: clone(seed.TEMPLATES),
  AUTOMATIONS: clone(seed.AUTOMATIONS),
  INTEGRATIONS: clone(seed.INTEGRATIONS),
  SETTINGS: clone(seed.SETTINGS),
  KNOWLEDGE: clone(seed.KNOWLEDGE),
  CLUSTERS: clone(seed.CLUSTERS),
  ROOMS: seed.buildRooms(),
  BOOKINGS: [],
  INSIGHTS: clone(seed.INSIGHTS),
  LESSONS: clone(seed.LESSONS),
  ...buildOutreachSeed(),
};

// ── Identifiers ─────────────────────────────────────────────

const counters = {};

/** Sequential id with a stable prefix, e.g. nextId('BK') -> 'BK0001'. */
function nextId(prefix) {
  counters[prefix] = (counters[prefix] || 0) + 1;
  return `${prefix}${String(counters[prefix]).padStart(4, '0')}`;
}

// ── Generic accessors ───────────────────────────────────────

function list(name) {
  return collections[name] || [];
}

function find(name, id) {
  return list(name).find((row) => row.id === id) || null;
}

/**
 * Merges `patch` into the row and returns it, or null if not found.
 * Mutates in place deliberately: the arrays are shared with mock_data.js,
 * so replacing an element would be invisible to a caller holding the row.
 */
function update(name, id, patch) {
  const row = find(name, id);
  if (!row) return null;
  Object.assign(row, patch);
  return row;
}

/** Prepends a row (newest first, which is how every list view reads). */
function insert(name, row) {
  const target = collections[name];
  if (!target) return null;
  target.unshift(row);
  return row;
}

function remove(name, id) {
  const target = collections[name];
  if (!target) return false;
  const index = target.findIndex((row) => row.id === id);
  if (index === -1) return false;
  target.splice(index, 1);
  return true;
}

// ── Domain helpers ──────────────────────────────────────────
// A demo is only convincing if one action ripples into the other screens.
// These are the ripples: an approval writes an audit line, an escalation
// raises a notification, a confirmed booking takes a room out of stock.

/** Records an audit entry. Returns it so callers can echo it back. */
function audit({ action_type, actor = 'AI System', actor_type = 'AI', case_id = null, patient = null, details = '', icon = '•' }) {
  return insert('AUDIT', {
    id: nextId('A9'),
    action_type,
    actor,
    actor_type,
    case_id,
    patient,
    details,
    created_at: new Date().toISOString(),
    icon,
  });
}

/** Raises a team notification. */
function notify({ recipient_role = 'admissions', notification_type, title, body, case_id = null, priority = 'NORMAL' }) {
  return insert('NOTIFICATIONS', {
    id: nextId('N9'),
    recipient_role,
    notification_type,
    priority,
    title,
    body,
    case_id,
    is_read: false,
    sent_at: new Date().toISOString(),
  });
}

/** The room record for a room number, or null. */
function findRoom(roomNumber) {
  return collections.ROOMS.find((r) => r.room_number === roomNumber) || null;
}

/**
 * Booking states that no longer hold a room.
 *
 * Compared lower-cased: booking statuses are lowercase (`provisional`,
 * `confirmed`, `cancelled`) while occupancy statuses are uppercase
 * (`IN_HOUSE`), and an exact-case check here silently kept cancelled
 * bookings holding their room forever.
 */
const RELEASED_BOOKING_STATUSES = new Set(['cancelled', 'checked_out', 'checkout_pending']);

/**
 * Rooms with no live booking overlapping [checkIn, checkOut).
 *
 * Half-open on purpose: a guest checking out on the 14th frees the room
 * for a guest checking in on the 14th. Closed-interval comparison is the
 * classic source of phantom double-bookings.
 */
function availableRooms(checkIn, checkOut, category) {
  const wanted = category && category !== 'ANY' ? String(category).toUpperCase() : null;

  return collections.ROOMS.filter((room) => {
    if (!room.is_active || room.status === 'MAINTENANCE') return false;
    if (wanted && room.category !== wanted) return false;

    const clash = collections.BOOKINGS.some((b) =>
      b.room_number === room.room_number &&
      !RELEASED_BOOKING_STATUSES.has(String(b.status).toLowerCase()) &&
      b.check_in < checkOut &&
      checkIn < b.check_out
    );
    if (clash) return false;

    const occupied = collections.OCCUPANCY.some((o) =>
      o.room_number === room.room_number &&
      o.status !== 'CHECKED_OUT' &&
      o.check_in < checkOut &&
      checkIn < (o.check_out || '9999-12-31')
    );
    return !occupied;
  });
}

/** Nights between two ISO dates. */
function nights(checkIn, checkOut) {
  const ms = new Date(checkOut).getTime() - new Date(checkIn).getTime();
  return Math.max(0, Math.round(ms / 86400000));
}

/** Occupancy percentage across active rooms, for the dashboard tile. */
function occupancyRate() {
  const active = collections.ROOMS.filter((r) => r.is_active).length;
  if (!active) return 0;
  const inHouse = collections.OCCUPANCY.filter((o) => o.status === 'IN_HOUSE').length;
  return Math.round((inHouse / active) * 100);
}

/** Revenue recognised from completed and in-progress stays. */
function revenueToDate() {
  return collections.OCCUPANCY.reduce((total, row) => {
    if (row.status === 'ARRIVING') return total;
    const gross = (row.days || 0) * (row.rate_per_day || 0);
    return total + gross * (1 - (row.discount_percent || 0) / 100);
  }, 0);
}

/** Restores every collection to the seed. Used by POST /demo/reset. */
function reset() {
  collections.CASES = clone(seed.CASES);
  collections.DRAFTS = clone(seed.DRAFTS);
  collections.PAYMENTS = clone(seed.PAYMENTS);
  collections.TAXI = clone(seed.TAXI);
  collections.VAIDYAS = clone(seed.VAIDYAS);
  collections.CONSULTATIONS = clone(seed.CONSULTATIONS);
  collections.OCCUPANCY = clone(seed.OCCUPANCY);
  collections.FOLLOWUPS = clone(seed.FOLLOWUPS);
  collections.STAFF = clone(seed.STAFF);
  collections.NOTIFICATIONS = clone(seed.NOTIFICATIONS);
  collections.AUDIT = clone(seed.AUDIT);
  collections.TEMPLATES = clone(seed.TEMPLATES);
  collections.AUTOMATIONS = clone(seed.AUTOMATIONS);
  collections.INTEGRATIONS = clone(seed.INTEGRATIONS);
  collections.SETTINGS = clone(seed.SETTINGS);
  collections.KNOWLEDGE = clone(seed.KNOWLEDGE);
  collections.CLUSTERS = clone(seed.CLUSTERS);
  collections.ROOMS = seed.buildRooms();
  collections.BOOKINGS.length = 0;
  collections.INSIGHTS = clone(seed.INSIGHTS);
  collections.LESSONS = clone(seed.LESSONS);
  Object.assign(collections, buildOutreachSeed());
  Object.keys(counters).forEach((k) => delete counters[k]);
  syncRoomStatus();
}

/** Marks rooms occupied by anyone currently in house. */
function syncRoomStatus() {
  for (const room of collections.ROOMS) {
    // A room under maintenance is not made available by nobody being in
    // it — that is the whole point of the status.
    if (room.status === 'MAINTENANCE') continue;
    const busy = collections.OCCUPANCY.some(
      (o) => o.room_number === room.room_number && o.status === 'IN_HOUSE'
    );
    room.status = busy ? 'OCCUPIED' : 'AVAILABLE';
    room.housekeeping = busy ? 'IN_USE' : room.housekeeping;
  }
}

syncRoomStatus();

module.exports = {
  collections,
  list, find, update, insert, remove,
  nextId, audit, notify,
  findRoom, availableRooms, nights,
  occupancyRate, revenueToDate,
  reset, syncRoomStatus,
};
