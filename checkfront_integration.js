/**
 * AyuIQ — Checkfront Booking System Integration
 * Checks real-time room availability from Checkfront.
 *
 * Checkfront setup:
 *   Dashboard → Manage → Developer → Add Application
 *   Set CHECKFRONT_API_KEY, CHECKFRONT_API_SECRET, CHECKFRONT_HOST in .env
 */

const { config } = require('./config');
const { logger } = require('./utils/logger');

// ─────────────────────────────────────────────────────────────
// CHECKFRONT API CLIENT
// ─────────────────────────────────────────────────────────────

async function checkfrontRequest(endpoint, params = {}) {
  if (!config.checkfront.enabled || !config.checkfront.api_key) {
    throw new Error('Checkfront integration is not configured. Set CHECKFRONT_ENABLED=true and credentials in .env');
  }

  const url = new URL(`${config.checkfront.host}/api/3.0/${endpoint}`);
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));

  const credentials = Buffer.from(`${config.checkfront.api_key}:${config.checkfront.api_secret}`).toString('base64');

  const response = await fetch(url.toString(), {
    method: 'GET',
    headers: {
      'Authorization': `Basic ${credentials}`,
      'Accept': 'application/json',
    },
  });

  if (!response.ok) {
    throw new Error(`Checkfront API error ${response.status}: ${response.statusText}`);
  }

  return response.json();
}

// ─────────────────────────────────────────────────────────────
// CHECK AVAILABILITY
// Returns structured availability status for AI context.
// ─────────────────────────────────────────────────────────────

async function checkAvailability(startDate, endDate, partySize = 1) {
  // Return mock if not configured
  if (!config.checkfront.enabled) {
    logger.debug('Checkfront not configured — returning mock availability');
    return {
      availability_status: 'rooms_available',
      room_count: 5,
      manual_review_needed: false,
      response_hint: 'Confirm availability. Staff to verify exact room allocation.',
      mock: true,
    };
  }

  try {
    const data = await checkfrontRequest('availability', {
      start_date: startDate,
      end_date: endDate,
      param: partySize,
    });

    return parseAvailabilityResponse(data);
  } catch (err) {
    logger.error('Checkfront availability check failed', { error: err.message });
    // Graceful degradation — tell AI to ask staff to verify
    return {
      availability_status: 'unknown',
      room_count: 0,
      manual_review_needed: true,
      response_hint: 'Availability system unavailable. Staff must check manually and confirm to patient.',
      error: err.message,
    };
  }
}

// ─────────────────────────────────────────────────────────────
// PARSE AVAILABILITY RESPONSE
// Works both as standalone and as n8n code node.
// ─────────────────────────────────────────────────────────────

function parseAvailabilityResponse(data) {
  const items = data.items || data.checkfront_response?.items || {};

  let available = false;
  let limited = false;
  let roomCount = 0;
  const availableRooms = [];

  for (const [id, item] of Object.entries(items)) {
    if (item.status === 'available') {
      available = true;
      const stock = item.stock || 0;
      roomCount += stock;
      availableRooms.push({ id, name: item.name, stock, rate: item.rate });
    }
  }

  if (available && roomCount < 3) limited = true;

  let status = 'fully_booked';
  if (available) status = limited ? 'limited_availability' : 'rooms_available';

  return {
    availability_status: status,
    room_count: roomCount,
    available_rooms: availableRooms,
    manual_review_needed: status === 'fully_booked',
    response_hint: status === 'fully_booked'
      ? 'Inform patient we are currently fully booked. Staff will review for any cancellations or alternative dates.'
      : limited
        ? `Limited availability — only ${roomCount} room(s) available. Encourage patient to confirm dates soon.`
        : `Good availability — ${roomCount} room(s) available for requested dates.`,
  };
}

// ─────────────────────────────────────────────────────────────
// GET ITEM DETAILS (room/package info)
// ─────────────────────────────────────────────────────────────

async function getItemDetails(itemId) {
  if (!config.checkfront.enabled) return null;

  try {
    return await checkfrontRequest(`item/${itemId}`);
  } catch (err) {
    logger.error('Checkfront item fetch failed', { error: err.message, item_id: itemId });
    return null;
  }
}

// ─────────────────────────────────────────────────────────────
// CREATE BOOKING
// ─────────────────────────────────────────────────────────────

async function createBooking({ itemId, startDate, endDate, guestName, guestEmail, guestPhone, notes }) {
  if (!config.checkfront.enabled) {
    return { success: true, booking_id: 'mock-booking', mock: true };
  }

  try {
    const data = await checkfrontRequest('booking', {
      item_id: itemId,
      start_date: startDate,
      end_date: endDate,
      customer_name: guestName,
      customer_email: guestEmail,
      customer_phone: guestPhone,
      note: notes || '',
    });

    logger.info('Checkfront booking created', {
      booking_id: data.booking?.booking_id,
      guest: guestName,
    });

    return {
      success: true,
      booking_id: data.booking?.booking_id,
      confirmation_code: data.booking?.code,
    };
  } catch (err) {
    logger.error('Checkfront booking creation failed', { error: err.message });
    return { success: false, error: err.message };
  }
}

module.exports = {
  checkAvailability,
  parseAvailabilityResponse,
  getItemDetails,
  createBooking,
};
