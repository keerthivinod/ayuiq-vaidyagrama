/**
 * AyuIQ — Demo-mode room booking lifecycle
 *
 * Availability search, the public booking request, and the reception-side
 * transitions that follow it: confirm, cancel, check in, check out.
 *
 * The rule this module exists to enforce is that a booking from the public
 * website lands as `provisional`, never `confirmed`. A Panchakarma stay is
 * a clinical admission — a physician screens for suitability first — and an
 * anonymous web form must not take real inventory out of stock on its own.
 * Confirmation is a staff action, and only confirmation commits the room.
 */

'use strict';

const store = require('./store');

const nowIso = () => new Date().toISOString();

// ── How rooms are described to a prospective patient ────────
//
// Deliberately plain, and deliberately consistent with the knowledge base
// the agent quotes: no air conditioning, mud and lime construction. The
// booking page previously advertised "✓ AC" on every room, contradicting
// the answer the agent gives when asked the same question.

const CATEGORY_LABEL = {
  COTTAGE: 'Cottage',
  SUITE: 'Suite',
  STANDARD: 'Standard room',
};

const CATEGORY_DESCRIPTION = {
  COTTAGE: 'A traditional cottage of mud and lime, opening onto the courtyard. Naturally cool, no air conditioning by design.',
  SUITE: 'A larger cottage with a private verandah and sitting area, suited to a longer stay or a patient travelling with a companion.',
  STANDARD: 'A simple single room with a shared verandah, for patients who prefer to spend their days in the common areas.',
};

const AMENITIES = {
  COTTAGE: ['Attached bath', 'Natural ventilation', 'Daily housekeeping', 'Courtyard access'],
  SUITE: ['Attached bath', 'Private verandah', 'Sitting area', 'Companion bed available'],
  STANDARD: ['Attached bath', 'Natural ventilation', 'Daily housekeeping'],
};

const CLUSTER_VIEW = {
  CL1: 'Facing the central courtyard',
  CL2: 'Bordering the herb garden',
  CL3: 'Private verandah',
  CL4: 'Shared verandah',
};

const todayIso = () => new Date().toISOString().slice(0, 10);

function findBooking(idOrReference) {
  return store.list('BOOKINGS').find(
    (b) => b.id === idOrReference || b.booking_reference === idOrReference
  ) || null;
}

function caseForBooking(booking) {
  return store.list('CASES').find((c) => c.booking_reference === booking.booking_reference) || null;
}

// ── Availability ────────────────────────────────────────────

/** Rooms free for the window, shaped the way the public page expects. */
function searchAvailability({ check_in, check_out, category, adults }) {
  const partySize = adults ? parseInt(adults, 10) : 1;
  const nights = store.nights(check_in, check_out);

  const rooms = store
    .availableRooms(check_in, check_out, category)
    .filter((room) => room.max_occupancy >= partySize)
    .map((room) => ({
      id: room.id,
      room_number: room.room_number,
      room_type: room.category.toLowerCase(),
      category_name: CATEGORY_LABEL[room.category] || room.category,
      cluster_name: room.cluster_name,
      view_description: CLUSTER_VIEW[room.cluster_id] || null,
      description: CATEGORY_DESCRIPTION[room.category] || null,
      amenities: AMENITIES[room.category] || AMENITIES.STANDARD,
      max_occupancy: room.max_occupancy,
      rate_inr: room.rate_per_day,
      nights,
      total_inr: room.rate_per_day * nights,
    }));

  return { status: 200, body: { available: rooms.length > 0, count: rooms.length, nights, rooms } };
}

// ── Public booking request ──────────────────────────────────

function createBooking(body, reference) {
  const room = store
    .list('ROOMS')
    .find((r) => r.id === body.room_id || r.room_number === body.room_id);
  if (!room) return { status: 404, body: { error: 'Room not found' } };

  // Re-check availability at write time. The guest may have been sitting
  // on the results page while somebody else took the room.
  const stillFree = store
    .availableRooms(body.check_in_date, body.check_out_date)
    .some((r) => r.id === room.id);
  if (!stillFree) {
    return {
      status: 409,
      body: { error: 'That room was taken for those dates while you were booking. Please choose another.' },
    };
  }

  const nights = store.nights(body.check_in_date, body.check_out_date);

  const booking = store.insert('BOOKINGS', {
    id: store.nextId('BK'),
    booking_reference: reference,
    guest_name: body.guest_name,
    guest_email: body.guest_email || null,
    guest_phone: body.guest_phone || null,
    guest_country: body.guest_country || null,
    room_id: room.id,
    room_number: room.room_number,
    cluster_name: room.cluster_name,
    check_in: body.check_in_date,
    check_out: body.check_out_date,
    check_in_date: body.check_in_date,
    check_out_date: body.check_out_date,
    number_of_nights: nights,
    adults: body.adults || 1,
    children: body.children || 0,
    rate_inr: room.rate_per_day,
    total_inr: room.rate_per_day * nights,
    source: body.source || 'WEBSITE',
    status: 'provisional',
    created_at: nowIso(),
  });

  // A booking request is also an admissions enquiry. Filing it only in the
  // booking table is how web requests end up unanswered: nobody working
  // the admissions queue would ever see it.
  const initials = String(body.guest_name || '?')
    .split(/\s+/).slice(0, 2)
    .map((word) => word[0] || '')
    .join('')
    .toUpperCase();

  const kase = store.insert('CASES', {
    id: store.nextId('C9'),
    patient_id: store.nextId('P9'),
    name: body.guest_name,
    country: body.guest_country || '—',
    city: null,
    gender: null,
    age: null,
    email: body.guest_email || null,
    phone: body.guest_phone || null,
    health_condition: 'Room request via website — not yet clinically screened',
    status: 'new_inquiry',
    priority: 'HIGH',
    persona: 'SERIOUS ADMISSION',
    channel: 'WEBSITE_FORM',
    referral_source: 'WEBSITE',
    initials,
    color: '#0f766e',
    room_number: room.room_number,
    rate_per_day: room.rate_per_day,
    sla_breached: false,
    first_response_at: null,
    created_at: nowIso(),
    last_message_at: nowIso(),
    arrival_request_date: body.check_in_date,
    stay_nights: nights,
    booking_reference: reference,
  });

  store.audit({
    action_type: 'booking_requested',
    actor: 'Website',
    actor_type: 'SYSTEM',
    case_id: kase.id,
    patient: body.guest_name,
    details: [
      room.room_number,
      `${body.check_in_date} to ${body.check_out_date}`,
      `${nights} nights`,
      `ref ${reference}`,
    ].join(' · '),
    icon: '🏨',
  });

  store.notify({
    recipient_role: 'admissions',
    notification_type: 'booking_request',
    priority: 'HIGH',
    title: `🏨 New booking request — ${body.guest_name}`,
    body: `${room.room_number}, ${nights} nights from ${body.check_in_date}. Needs physician screening before the room is confirmed.`,
    case_id: kase.id,
  });

  return {
    status: 200,
    body: {
      success: true,
      booking_reference: reference,
      status: 'provisional',
      room_number: room.room_number,
      nights,
      total_inr: booking.total_inr,
      case_id: kase.id,
      message: 'Request received. A physician will review it before the room is confirmed.',
    },
  };
}

// ── Reception transitions ───────────────────────────────────

function confirmBooking(id, { actor = 'Demo User' } = {}) {
  const booking = findBooking(id);
  if (!booking) return { status: 404, body: { error: 'Booking not found' } };
  if (booking.status === 'cancelled') {
    return { status: 409, body: { error: 'A cancelled booking cannot be confirmed.' } };
  }

  booking.status = 'confirmed';
  booking.confirmed_by = actor;
  booking.confirmed_at = nowIso();

  const kase = caseForBooking(booking);
  if (kase) store.update('CASES', kase.id, { status: 'booking_confirmed' });

  store.audit({
    action_type: 'booking_confirmed',
    actor,
    actor_type: 'STAFF',
    case_id: kase ? kase.id : null,
    patient: booking.guest_name,
    details: `${booking.room_number} confirmed for ${booking.check_in} to ${booking.check_out}`,
    icon: '✅',
  });

  store.notify({
    recipient_role: 'reception',
    notification_type: 'booking_confirmed',
    title: `✅ Booking confirmed — ${booking.guest_name}`,
    body: `${booking.room_number} is now committed from ${booking.check_in}.`,
    case_id: kase ? kase.id : null,
  });

  return { status: 200, body: { success: true, status: 'confirmed', booking } };
}

function cancelBooking(id, { reason = '', actor = 'Demo User' } = {}) {
  const booking = findBooking(id);
  if (!booking) return { status: 404, body: { error: 'Booking not found' } };

  booking.status = 'cancelled';
  booking.cancellation_reason = reason;
  store.syncRoomStatus();

  store.audit({
    action_type: 'booking_cancelled',
    actor,
    actor_type: 'STAFF',
    patient: booking.guest_name,
    details: reason
      ? `${booking.room_number} released — ${reason}`
      : `${booking.room_number} released`,
    icon: '🚫',
  });

  return { status: 200, body: { success: true, status: 'cancelled' } };
}

function checkinBooking(id, { actor = 'Demo User' } = {}) {
  const booking = findBooking(id);
  if (!booking) return { status: 404, body: { error: 'Booking not found' } };
  if (booking.status !== 'confirmed') {
    return { status: 409, body: { error: 'Only a confirmed booking can be checked in.' } };
  }

  booking.status = 'checked_in';
  const kase = caseForBooking(booking);

  store.insert('OCCUPANCY', {
    id: store.nextId('OC9'),
    case_id: kase ? kase.id : null,
    patient_id: kase ? kase.patient_id : null,
    name: booking.guest_name,
    country: booking.guest_country || '',
    room_number: booking.room_number,
    check_in: todayIso(),
    check_out: null,
    rate_per_day: booking.rate_inr,
    discount_percent: 0,
    days: 0,
    status: 'IN_HOUSE',
  });

  if (kase) store.update('CASES', kase.id, { status: 'treatment_stay' });
  store.syncRoomStatus();

  store.audit({
    action_type: 'checkin',
    actor,
    actor_type: 'STAFF',
    case_id: kase ? kase.id : null,
    patient: booking.guest_name,
    details: `Checked in to ${booking.room_number}`,
    icon: '🏥',
  });

  return { status: 200, body: { success: true, status: 'checked_in' } };
}

/**
 * Checkout releases the room but leaves the stay in `checkout_pending`
 * rather than closed: the bill is settled separately, and marking a stay
 * complete before payment is reconciled loses revenue quietly.
 */
function checkoutBooking(id, { actor = 'Demo User' } = {}) {
  const booking = findBooking(id);
  if (!booking) return { status: 404, body: { error: 'Booking not found' } };

  booking.status = 'checkout_pending';

  const stay = store.list('OCCUPANCY').find(
    (row) => row.room_number === booking.room_number && row.status === 'IN_HOUSE'
  );
  if (stay) {
    stay.check_out = todayIso();
    stay.days = Math.max(1, store.nights(stay.check_in, stay.check_out));
    stay.status = 'CHECKED_OUT';
  }

  const room = store.findRoom(booking.room_number);
  if (room) room.housekeeping = 'DIRTY';
  store.syncRoomStatus();

  store.audit({
    action_type: 'checkout',
    actor,
    actor_type: 'STAFF',
    patient: booking.guest_name,
    details: `${booking.room_number} released — billing pending, housekeeping notified`,
    icon: '🧾',
  });

  return { status: 200, body: { success: true, status: 'checkout_pending' } };
}

module.exports = {
  searchAvailability, createBooking,
  confirmBooking, cancelBooking,
  checkinBooking, checkoutBooking,
};
