/**
 * AyuIQ — Room Management System (RMS)
 *
 * Mounted at /api/v1/roomsys
 *
 * ─────────────────────────────────────────────────────────────
 * ACCESS MODEL
 * ─────────────────────────────────────────────────────────────
 * This router serves two very different audiences, so it is split
 * explicitly rather than left open:
 *
 *   PUBLIC  — the patient-facing booking site (public/book.html).
 *             Read-only catalogue plus enquiry submission. Rate limited
 *             hard, validated strictly, and never able to confirm
 *             inventory or read another patient's data.
 *
 *   STAFF   — authenticated hospital users. Everything else: inventory,
 *             pricing, the booking register, check-in/out, housekeeping,
 *             agents and reports.
 *
 * Previously all 28 endpoints in this file were completely unauthenticated
 * while the service is deployed with --allow-unauthenticated, so anyone on
 * the internet could create rooms, read the full guest register (names,
 * emails, phones, countries), cancel bookings, or re-seed the database.
 *
 * ─────────────────────────────────────────────────────────────
 * ROUTE ORDER
 * ─────────────────────────────────────────────────────────────
 * Express matches in declaration order. `/:id` previously sat above
 * `/availability`, `/bookings`, `/doctors`, `/agents`, `/channels`,
 * `/housekeeping`, `/consultations` and `/consultation-types`, so all eight
 * of those GET endpoints were shadowed and returned a room object instead.
 * Every literal path is therefore declared BEFORE any parameterised path,
 * and that ordering must be preserved when adding routes.
 *
 * ─────────────────────────────────────────────────────────────
 * BOOKING INTEGRITY
 * ─────────────────────────────────────────────────────────────
 * POST /book previously inserted straight into `bookings` with status
 * 'confirmed', with no availability check, no transaction and no locking —
 * double-booking was guaranteed rather than merely possible. Booking now
 * runs inside a transaction that locks the room row, re-checks overlap, and
 * is additionally backed by a database-level exclusion constraint
 * (migrations/009_room_management_integrity.sql) so concurrent writers
 * cannot interleave past the application check.
 */

const express = require('express');
const demo = require('../demo/handlers');
const demoStore = require('../demo/store');
const rateLimit = require('express-rate-limit');
const { authenticate, authorise } = require('../middleware/auth');
const { auditPatientAccess } = require('../middleware/phi_audit');
const { config } = require('../config');
const { logger } = require('../utils/logger');

// ─────────────────────────────────────────────────────────────
// PUBLIC RATE LIMIT
// The patient booking site is unauthenticated, so it needs its own
// tighter budget than the general API limiter.
// ─────────────────────────────────────────────────────────────

const publicReadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please try again shortly.' },
});

const publicWriteLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10, // 10 enquiry submissions per IP per hour
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many booking requests from this address. Please contact us directly if you need help.',
  },
  handler: (req, res, next, options) => {
    logger.warn('Public booking rate limit exceeded', { ip: req.ip, path: req.path });
    res.status(429).json(options.message);
  },
});

// ─────────────────────────────────────────────────────────────
// VALIDATION HELPERS
// External input is never trusted: these run before any query.
// ─────────────────────────────────────────────────────────────

const MAX_STAY_NIGHTS = 365;
const MAX_ADVANCE_DAYS = 730;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function isIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function startOfTodayUTC() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function nightsBetween(checkIn, checkOut) {
  const a = new Date(`${checkIn}T00:00:00Z`);
  const b = new Date(`${checkOut}T00:00:00Z`);
  return Math.round((b - a) / 86400000);
}

/**
 * Validates a requested stay window.
 * @returns {string|null} an error message, or null when valid
 */
function validateStayWindow(checkIn, checkOut) {
  if (!isIsoDate(checkIn) || !isIsoDate(checkOut)) {
    return 'check_in_date and check_out_date must be valid YYYY-MM-DD dates';
  }

  const nights = nightsBetween(checkIn, checkOut);
  if (nights < 1) return 'check_out_date must be at least one night after check_in_date';
  if (nights > MAX_STAY_NIGHTS) return `Stay cannot exceed ${MAX_STAY_NIGHTS} nights`;

  const today = startOfTodayUTC();
  const inDate = new Date(`${checkIn}T00:00:00Z`);
  if (inDate < today) return 'check_in_date cannot be in the past';

  const maxDate = new Date(today.getTime() + MAX_ADVANCE_DAYS * 86400000);
  if (inDate > maxDate) return `check_in_date cannot be more than ${MAX_ADVANCE_DAYS} days ahead`;

  return null;
}

function cleanString(value, maxLength) {
  if (value === undefined || value === null) return null;
  const s = String(value).trim();
  if (s.length === 0) return null;
  return s.slice(0, maxLength);
}

// Statuses that hold inventory. A cancelled or no-show booking frees
// the room; anything else blocks it.
const BLOCKING_BOOKING_STATUSES = ['provisional', 'confirmed', 'checked_in'];

function buildRouter(db) {
  const router = express.Router();

  // ── Reference generation ──────────────────────────────────
  // Uses crypto rather than Math.random: the previous 4-digit random
  // suffix collided roughly every ~40 bookings per year (birthday bound)
  // and booking_reference is what patients quote in correspondence.
  const crypto = require('crypto');

  function generateReference(prefix) {
    const year = new Date().getFullYear();
    const suffix = crypto.randomBytes(4).toString('hex').toUpperCase();
    return `${prefix}-${year}-${suffix}`;
  }

  const generateBookingReference = () => generateReference('VG');
  const generateConsultationReference = () => generateReference('CON');

  // Shared 500 handler: logs the real error, returns a safe message.
  // Raw err.message was previously returned to callers, leaking table
  // and column names from PostgreSQL errors.
  function fail(res, err, context) {
    logger.error(`RMS: ${context}`, { error: err.message, stack: err.stack });
    res.status(500).json({ error: 'An internal error occurred. Please try again.' });
  }

  // ═══════════════════════════════════════════════════════════
  // SECTION 1 — PUBLIC ENDPOINTS (patient booking site)
  // Literal paths only. No authentication, tight rate limits.
  // ═══════════════════════════════════════════════════════════

  // ── Doctor directory ───────────────────────────────────────
  router.get('/doctors', publicReadLimiter, async (req, res) => {
    if (!db) {
      return res.json(demoStore.list('VAIDYAS').map((v) => ({
        id: v.id,
        full_name: v.name,
        specializations: v.specialisation.split(',').map((x) => x.trim()),
        languages: v.languages,
        is_available_online: v.is_available_online !== false,
      })));
    }
    try {
      // Explicit column list: SELECT * would expose internal notes and
      // any private contact columns on the doctors table to the public site.
      const result = await db.query(`
        SELECT id, full_name, qualifications, specializations,
               is_available_online, sort_order
        FROM doctors
        WHERE is_active = TRUE
        ORDER BY sort_order, full_name
      `);
      res.json(result.rows);
    } catch (err) { fail(res, err, 'list doctors'); }
  });

  // ── Consultation fee catalogue ─────────────────────────────
  router.get('/consultation-types', publicReadLimiter, async (req, res) => {
    if (!db) {
      return res.json([
        { id: '1', name: 'Initial Full Online Consultation', fee_inr: 1000, fee_usd: 95, duration_minutes: 30 },
        { id: '2', name: 'Follow Up Consultation', fee_inr: 500, fee_usd: 60, duration_minutes: 30 },
        { id: '3', name: 'Free 15-Minute Chat', fee_inr: 0, fee_usd: 0, duration_minutes: 15 },
      ]);
    }
    try {
      const result = await db.query(`
        SELECT id, name, description, fee_inr, fee_usd, duration_minutes
        FROM consultation_types
        WHERE is_active = TRUE
        ORDER BY fee_inr
      `);
      res.json(result.rows);
    } catch (err) { fail(res, err, 'list consultation types'); }
  });

  // ── Room availability search ───────────────────────────────
  router.get('/availability', publicReadLimiter, async (req, res) => {
    const { check_in, check_out, category_id, property_id, adults } = req.query;

    const windowError = validateStayWindow(check_in, check_out);
    if (windowError) return res.status(400).json({ error: windowError });

    if (!db) {
      const r = demo.searchAvailability({
        check_in, check_out, category: category_id, adults,
      });
      return res.status(r.status).json(r.body);
    }

    // Placeholder numbering is built incrementally. The previous version
    // hardcoded $3/$4/$5 for the optional filters while pushing params
    // sequentially, so supplying property_id without category_id produced
    // a query referencing $4 with only three parameters bound.
    const params = [check_in, check_out, BLOCKING_BOOKING_STATUSES];
    const filters = [];

    if (category_id) { params.push(category_id); filters.push(`AND r.category_id = $${params.length}`); }
    if (property_id) { params.push(property_id); filters.push(`AND r.property_id = $${params.length}`); }
    if (adults) {
      const n = parseInt(adults, 10);
      if (Number.isNaN(n) || n < 1 || n > 20) {
        return res.status(400).json({ error: 'adults must be between 1 and 20' });
      }
      params.push(n);
      filters.push(`AND r.max_occupancy >= $${params.length}`);
    }

    try {
      const result = await db.query(`
        SELECT r.id, r.room_number, r.room_type, r.room_facing, r.rate_inr,
               r.max_occupancy, p.name AS property_name, c.name AS category_name
        FROM rms_rooms r
        LEFT JOIN properties p      ON r.property_id = p.id
        LEFT JOIN room_categories c ON r.category_id = c.id
        WHERE r.is_active = TRUE
          AND r.status NOT IN ('maintenance', 'blocked')
          ${filters.join('\n          ')}
          AND NOT EXISTS (
            SELECT 1 FROM bookings b
            WHERE b.room_id = r.id
              AND b.status = ANY($3)
              AND b.check_in_date < $2
              AND b.check_out_date > $1
          )
        ORDER BY r.rate_inr ASC, r.room_number ASC
      `, params);

      res.json({ available: result.rows.length > 0, rooms: result.rows });
    } catch (err) { fail(res, err, 'availability search'); }
  });

  // ── Public booking request ─────────────────────────────────
  //
  // Lands as 'provisional', NOT 'confirmed'.
  //
  // Vaidyagrama is an authentic Panchakarma hospital: a stay is a clinical
  // admission, not a hotel reservation. Treatment suitability, duration and
  // room type all depend on a physician's assessment, so an anonymous web
  // form must never be able to commit a confirmed admission. It also stops
  // an unauthenticated endpoint from being used to exhaust real inventory.
  //
  // Staff confirm via PATCH /bookings/:id/confirm once screening is done.
  router.post('/book', publicWriteLimiter, async (req, res) => {
    const {
      room_id, check_in_date, check_out_date,
      adults, children, source,
    } = req.body;

    const guest_name    = cleanString(req.body.guest_name, 200);
    const guest_email   = cleanString(req.body.guest_email, 200);
    const guest_phone   = cleanString(req.body.guest_phone, 40);
    const guest_country = cleanString(req.body.guest_country, 100);

    if (!room_id || !guest_name || !check_in_date || !check_out_date) {
      return res.status(400).json({
        error: 'room_id, guest_name, check_in_date and check_out_date are required',
      });
    }
    if (!guest_email && !guest_phone) {
      return res.status(400).json({ error: 'An email address or phone number is required so we can reply' });
    }
    if (guest_email && !EMAIL_RE.test(guest_email)) {
      return res.status(400).json({ error: 'guest_email is not a valid email address' });
    }

    const windowError = validateStayWindow(check_in_date, check_out_date);
    if (windowError) return res.status(400).json({ error: windowError });

    const adultCount = Number.isInteger(adults) ? adults : parseInt(adults || '1', 10);
    const childCount = Number.isInteger(children) ? children : parseInt(children || '0', 10);
    if (Number.isNaN(adultCount) || adultCount < 1 || adultCount > 20) {
      return res.status(400).json({ error: 'adults must be between 1 and 20' });
    }
    if (Number.isNaN(childCount) || childCount < 0 || childCount > 20) {
      return res.status(400).json({ error: 'children must be between 0 and 20' });
    }

    const nights = nightsBetween(check_in_date, check_out_date);
    const reference = generateBookingReference();

    if (!db) {
      const r = demo.createBooking({
        room_id, check_in_date, check_out_date, adults: adultCount, children: childCount,
        guest_name, guest_email, guest_phone, guest_country, source,
      }, reference);
      return res.status(r.status).json(r.body);
    }

    // ── Transactional booking ────────────────────────────────
    const client = await db.connect();
    try {
      await client.query('BEGIN');

      // Lock the room row for the duration of the transaction so two
      // concurrent requests for the same room serialise here rather than
      // both passing the overlap check.
      const roomResult = await client.query(
        `SELECT id, rate_inr, max_occupancy, status, is_active
         FROM rms_rooms WHERE id = $1 FOR UPDATE`,
        [room_id]
      );

      if (roomResult.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Room not found' });
      }

      const room = roomResult.rows[0];

      // The previous code fell back to a hardcoded 2500/night whenever the
      // room lookup returned nothing, so a booking against a non-existent
      // room silently succeeded at an invented price.
      if (!room.is_active || ['maintenance', 'blocked'].includes(room.status)) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'This room is not currently available for booking' });
      }
      if (room.rate_inr === null || room.rate_inr === undefined) {
        await client.query('ROLLBACK');
        logger.error('RMS: room has no rate configured', { room_id });
        return res.status(409).json({ error: 'This room has no rate configured. Please contact us directly.' });
      }
      if (room.max_occupancy && adultCount + childCount > room.max_occupancy) {
        await client.query('ROLLBACK');
        return res.status(409).json({
          error: `This room accommodates a maximum of ${room.max_occupancy} guests`,
        });
      }

      // Re-check overlap while holding the lock.
      const clash = await client.query(`
        SELECT booking_reference, check_in_date, check_out_date
        FROM bookings
        WHERE room_id = $1
          AND status = ANY($4)
          AND check_in_date < $3
          AND check_out_date > $2
        LIMIT 1
      `, [room_id, check_in_date, check_out_date, BLOCKING_BOOKING_STATUSES]);

      if (clash.rows.length > 0) {
        await client.query('ROLLBACK');
        return res.status(409).json({
          error: 'This room is no longer available for the selected dates',
          code: 'ROOM_UNAVAILABLE',
        });
      }

      const rate = Number(room.rate_inr);
      const total = rate * nights;

      const inserted = await client.query(`
        INSERT INTO bookings (
          booking_reference, room_id, guest_name, guest_email, guest_phone,
          guest_country, check_in_date, check_out_date, number_of_nights,
          adults, children, room_rate_inr, room_total_inr, total_inr,
          status, source
        )
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'provisional',$15)
        RETURNING id
      `, [
        reference, room_id, guest_name, guest_email, guest_phone, guest_country,
        check_in_date, check_out_date, nights, adultCount, childCount,
        rate, total, total, cleanString(source, 50) || 'website',
      ]);

      await client.query('COMMIT');

      logger.info('RMS: booking request received', {
        booking_reference: reference,
        room_id,
        nights,
        status: 'provisional',
      });

      res.status(201).json({
        success: true,
        booking_reference: reference,
        id: inserted.rows[0].id,
        status: 'provisional',
        nights,
        estimated_total_inr: total,
        message: 'Thank you. Your request has been received and our admissions team '
               + 'will confirm availability and treatment suitability shortly.',
      });
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});

      // 23P01 = exclusion_violation, raised by the database-level overlap
      // constraint if two transactions still manage to race.
      if (err.code === '23P01') {
        return res.status(409).json({
          error: 'This room is no longer available for the selected dates',
          code: 'ROOM_UNAVAILABLE',
        });
      }
      fail(res, err, 'create booking');
    } finally {
      client.release();
    }
  });

  // ── Consultation booking request ───────────────────────────
  router.post('/consultations', publicWriteLimiter, async (req, res) => {
    const { doctor_id, consultation_type_id, consultation_date, start_time, platform } = req.body;

    const guest_name      = cleanString(req.body.guest_name, 200);
    const guest_email     = cleanString(req.body.guest_email, 200);
    const guest_phone     = cleanString(req.body.guest_phone, 40);
    const chief_complaint = cleanString(req.body.chief_complaint, 2000);

    if (!guest_name || !doctor_id || !consultation_type_id || !consultation_date || !start_time) {
      return res.status(400).json({
        error: 'guest_name, doctor_id, consultation_type_id, consultation_date and start_time are required',
      });
    }
    if (!isIsoDate(consultation_date)) {
      return res.status(400).json({ error: 'consultation_date must be a valid YYYY-MM-DD date' });
    }
    if (new Date(`${consultation_date}T00:00:00Z`) < startOfTodayUTC()) {
      return res.status(400).json({ error: 'consultation_date cannot be in the past' });
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(String(start_time))) {
      return res.status(400).json({ error: 'start_time must be in HH:MM format' });
    }
    if (guest_email && !EMAIL_RE.test(guest_email)) {
      return res.status(400).json({ error: 'guest_email is not a valid email address' });
    }
    if (!guest_email && !guest_phone) {
      return res.status(400).json({ error: 'An email address or phone number is required so we can reply' });
    }

    const reference = generateConsultationReference();
    // Demo mode files it for real: a case, a scheduled consultation
    // against a named vaidya, an audit line and a notification for the
    // medical team. Returning a bare reference meant the patient saw a
    // booking confirmation for something no one would ever act on.
    if (!db) {
      const result = require('../demo/handlers').requestConsultation(req.body, reference);
      return res.status(result.status).json(result.body);
    }

    const client = await db.connect();
    try {
      await client.query('BEGIN');

      // Fee comes from the catalogue, never from the request body — a
      // client-supplied fee would let a caller book at any price.
      const typeResult = await client.query(
        'SELECT id, duration_minutes, fee_inr, fee_usd FROM consultation_types WHERE id = $1 AND is_active = TRUE',
        [consultation_type_id]
      );
      if (typeResult.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Unknown consultation type' });
      }
      const type = typeResult.rows[0];

      const doctorResult = await client.query(
        'SELECT id FROM doctors WHERE id = $1 AND is_active = TRUE',
        [doctor_id]
      );
      if (doctorResult.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Unknown or inactive doctor' });
      }

      // Prevent double-booking the same physician slot.
      const slotClash = await client.query(`
        SELECT 1 FROM rms_consultations
        WHERE doctor_id = $1
          AND consultation_date = $2
          AND start_time = $3
          AND status NOT IN ('cancelled', 'no_show')
        LIMIT 1
      `, [doctor_id, consultation_date, start_time]);

      if (slotClash.rows.length > 0) {
        await client.query('ROLLBACK');
        return res.status(409).json({
          error: 'That time slot has just been taken. Please choose another.',
          code: 'SLOT_TAKEN',
        });
      }

      await client.query(`
        INSERT INTO rms_consultations (
          consultation_reference, guest_name, guest_email, guest_phone,
          doctor_id, consultation_type_id, consultation_date, start_time,
          duration_minutes, platform, chief_complaint, fee_inr, fee_usd, status
        )
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'scheduled')
      `, [
        reference, guest_name, guest_email, guest_phone, doctor_id,
        consultation_type_id, consultation_date, start_time,
        type.duration_minutes || 30, cleanString(platform, 50),
        chief_complaint, type.fee_inr || 0, type.fee_usd || 0,
      ]);

      await client.query('COMMIT');
      logger.info('RMS: consultation booked', { reference, doctor_id, consultation_date });
      res.status(201).json({ success: true, reference, status: 'scheduled' });
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      fail(res, err, 'book consultation');
    } finally {
      client.release();
    }
  });

  // ── Free 15-minute session request ─────────────────────────
  router.post('/free-sessions', publicWriteLimiter, async (req, res) => {
    const guest_name  = cleanString(req.body.guest_name, 200);
    const guest_email = cleanString(req.body.guest_email, 200);
    const guest_phone = cleanString(req.body.guest_phone, 40);
    const summary     = cleanString(req.body.health_issue_summary, 2000);

    if (!guest_name || !guest_email) {
      return res.status(400).json({ error: 'guest_name and guest_email are required' });
    }
    if (!EMAIL_RE.test(guest_email)) {
      return res.status(400).json({ error: 'guest_email is not a valid email address' });
    }

    // Same reasoning as the consultation path: a request for help that
    // reaches no queue is the failure this product exists to prevent.
    if (!db) {
      const result = require('../demo/handlers').requestFreeSession(req.body);
      return res.status(result.status).json(result.body);
    }
    try {
      await db.query(
        'INSERT INTO free_sessions (guest_name, guest_email, guest_phone, health_issue_summary) VALUES ($1,$2,$3,$4)',
        [guest_name, guest_email, guest_phone, summary]
      );
      logger.info('RMS: free session requested', { guest_email });
      res.status(201).json({ success: true, message: 'Request submitted' });
    } catch (err) { fail(res, err, 'free session request'); }
  });

  // ═══════════════════════════════════════════════════════════
  // SECTION 2 — STAFF ENDPOINTS (literal paths)
  // All require a valid JWT plus an explicit permission.
  // ═══════════════════════════════════════════════════════════

  // ── Properties ─────────────────────────────────────────────
  router.get('/properties', authenticate, authorise('operations:read'), async (req, res) => {
    if (!db) {
      return res.json([
        { id: '1', name: 'Cluster 1', code: 'C1', total_rooms: 12 },
        { id: '2', name: 'Cluster 2', code: 'C2', total_rooms: 12 },
        { id: '3', name: 'Ekanta', code: 'EK', total_rooms: 8 },
        { id: '4', name: 'Nivrittigrama', code: 'NG', total_rooms: 19 },
      ]);
    }
    try {
      const result = await db.query('SELECT * FROM properties WHERE is_active = TRUE ORDER BY sort_order');
      res.json(result.rows);
    } catch (err) { fail(res, err, 'list properties'); }
  });

  router.post('/properties', authenticate, authorise('admin:write'), async (req, res) => {
    const name = cleanString(req.body.name, 200);
    if (!name) return res.status(400).json({ error: 'name is required' });
    if (!db) return res.json({ success: true, id: 'mock-property' });
    try {
      const result = await db.query(
        'INSERT INTO properties (name, code, description, floors, sort_order) VALUES ($1,$2,$3,$4,$5) RETURNING id',
        [
          name,
          cleanString(req.body.code, 20),
          cleanString(req.body.description, 1000),
          parseInt(req.body.floors, 10) || 1,
          parseInt(req.body.sort_order, 10) || 0,
        ]
      );
      res.status(201).json({ success: true, id: result.rows[0].id });
    } catch (err) { fail(res, err, 'create property'); }
  });

  // ── Room categories ────────────────────────────────────────
  router.get('/categories', authenticate, authorise('operations:read'), async (req, res) => {
    if (!db) {
      return res.json([
        { id: '1', name: 'Economy Room', base_rate_inr: 1500, level: 'standard' },
        { id: '2', name: 'Standard Room', base_rate_inr: 2500, level: 'standard' },
        { id: '3', name: 'Deluxe Room', base_rate_inr: 3500, level: 'standard' },
        { id: '4', name: 'Suite', base_rate_inr: 5000, level: 'vip' },
        { id: '5', name: 'VIP Room', base_rate_inr: 6000, level: 'vip' },
      ]);
    }
    try {
      const result = await db.query('SELECT * FROM room_categories WHERE is_active = TRUE ORDER BY sort_order');
      res.json(result.rows);
    } catch (err) { fail(res, err, 'list categories'); }
  });

  router.post('/categories', authenticate, authorise('admin:write'), async (req, res) => {
    const name = cleanString(req.body.name, 200);
    const baseRate = Number(req.body.base_rate_inr);
    if (!name || !Number.isFinite(baseRate) || baseRate < 0) {
      return res.status(400).json({ error: 'name and a non-negative base_rate_inr are required' });
    }
    if (!db) return res.json({ success: true, id: 'mock-category' });
    try {
      const result = await db.query(`
        INSERT INTO room_categories
          (name, code, description, base_rate_inr, base_rate_usd,
           max_occupancy, bed_type, room_level, sort_order)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id
      `, [
        name,
        cleanString(req.body.code, 20),
        cleanString(req.body.description, 1000),
        baseRate,
        Number(req.body.base_rate_usd) || 0,
        parseInt(req.body.max_occupancy, 10) || 2,
        cleanString(req.body.bed_type, 50),
        cleanString(req.body.room_level, 50) || 'standard',
        parseInt(req.body.sort_order, 10) || 0,
      ]);
      res.status(201).json({ success: true, id: result.rows[0].id });
    } catch (err) { fail(res, err, 'create category'); }
  });

  // ── Booking register ───────────────────────────────────────
  // Contains guest names, emails, phone numbers and countries, so this is
  // staff-only. It was previously readable by anyone on the internet.
  router.get('/bookings', authenticate, authorise('operations:read'), auditPatientAccess('booking_register'), async (req, res) => {
    const { status, date } = req.query;

    if (!db) {
      const rows = demoStore.list('BOOKINGS');
      return res.json(status ? rows.filter((b) => b.status === status) : rows);
    }

    const params = [];
    const clauses = [];

    if (status) { params.push(status); clauses.push(`AND b.status = $${params.length}`); }
    if (date) {
      if (!isIsoDate(date)) return res.status(400).json({ error: 'date must be a valid YYYY-MM-DD date' });
      params.push(date);
      clauses.push(`AND b.check_in_date <= $${params.length} AND b.check_out_date >= $${params.length}`);
    }

    // Bound the result set: this previously returned the entire booking
    // history in one unpaginated response.
    const limit = Math.min(parseInt(req.query.limit, 10) || 100, 500);
    const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
    params.push(limit, offset);

    try {
      const result = await db.query(`
        SELECT b.*, r.room_number
        FROM bookings b
        LEFT JOIN rms_rooms r ON b.room_id = r.id
        WHERE 1=1
          ${clauses.join('\n          ')}
        ORDER BY b.check_in_date DESC
        LIMIT $${params.length - 1} OFFSET $${params.length}
      `, params);
      res.json(result.rows);
    } catch (err) { fail(res, err, 'list bookings'); }
  });

  // ── Housekeeping ───────────────────────────────────────────
  router.get('/housekeeping', authenticate, authorise('operations:read'), async (req, res) => {
    if (!db) {
      return res.json(demoStore.list('ROOMS').map((r) => ({
        room_number: r.room_number,
        cluster_name: r.cluster_name,
        status: r.housekeeping,
        room_status: r.status,
        assigned_to: r.housekeeping === 'DIRTY' ? 'Housekeeping team' : null,
      })));
    }
    try {
      const result = await db.query(
        'SELECT h.*, r.room_number FROM room_housekeeping h JOIN rms_rooms r ON h.room_id = r.id ORDER BY h.status'
      );
      res.json(result.rows);
    } catch (err) { fail(res, err, 'list housekeeping'); }
  });

  router.post('/housekeeping', authenticate, authorise('operations:write'), async (req, res) => {
    const { room_id, status } = req.body;
    if (!room_id || !status) return res.status(400).json({ error: 'room_id and status are required' });
    if (!db) return res.json({ success: true });
    try {
      await db.query(
        'INSERT INTO room_housekeeping (room_id, status, notes) VALUES ($1, $2, $3)',
        [room_id, cleanString(status, 50), cleanString(req.body.notes, 1000)]
      );
      res.status(201).json({ success: true });
    } catch (err) { fail(res, err, 'record housekeeping'); }
  });

  // ── Consultation register ──────────────────────────────────
  // Contains chief_complaint — patient health information. Restricted to
  // roles that may read case data.
  router.get('/consultations', authenticate, authorise('cases:read'), auditPatientAccess('consultation_register'), async (req, res) => {
    if (!db) {
      return res.json(demoStore.list('CONSULTATIONS').map((c) => ({
        id: c.id,
        consultation_reference: c.id,
        guest_name: c.name,
        doctor_name: c.vaidya_name,
        consultation_date: String(c.scheduled_at).slice(0, 10),
        start_time: new Date(c.scheduled_at).toISOString().slice(11, 16),
        mode: c.mode,
        status: String(c.status).toLowerCase(),
      })));
    }
    const limit = Math.min(parseInt(req.query.limit, 10) || 100, 500);
    const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
    try {
      const result = await db.query(`
        SELECT c.*, d.full_name AS doctor_name
        FROM rms_consultations c
        LEFT JOIN doctors d ON c.doctor_id = d.id
        ORDER BY c.consultation_date DESC
        LIMIT $1 OFFSET $2
      `, [limit, offset]);
      res.json(result.rows);
    } catch (err) { fail(res, err, 'list consultations'); }
  });

  // ── Travel agents / group leaders ──────────────────────────
  router.get('/agents', authenticate, authorise('operations:read'), async (req, res) => {
    if (!db) {
      return res.json([
        { id: '1', name: 'Saji Kumar', company_name: 'Travel Connect', commission_percent: 10 },
        { id: '2', name: 'Rajesh Menon', company_name: 'Ayur Tours', commission_percent: 10 },
      ]);
    }
    try {
      const result = await db.query('SELECT * FROM agents WHERE is_active = TRUE ORDER BY name');
      res.json(result.rows);
    } catch (err) { fail(res, err, 'list agents'); }
  });

  router.post('/agents', authenticate, authorise('admin:write'), async (req, res) => {
    const name = cleanString(req.body.name, 200);
    if (!name) return res.status(400).json({ error: 'name is required' });

    const commission = req.body.commission_percent === undefined
      ? 10
      : Number(req.body.commission_percent);
    if (!Number.isFinite(commission) || commission < 0 || commission > 100) {
      return res.status(400).json({ error: 'commission_percent must be between 0 and 100' });
    }

    if (!db) return res.json({ success: true });
    try {
      const result = await db.query(
        'INSERT INTO agents (name, code, company_name, email, phone, commission_percent) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
        [
          name,
          cleanString(req.body.code, 20),
          cleanString(req.body.company_name, 200),
          cleanString(req.body.email, 200),
          cleanString(req.body.phone, 40),
          commission,
        ]
      );
      res.status(201).json({ success: true, id: result.rows[0].id });
    } catch (err) { fail(res, err, 'create agent'); }
  });

  // ── Booking channels ───────────────────────────────────────
  router.get('/channels', authenticate, authorise('operations:read'), async (req, res) => {
    if (!db) {
      return res.json([
        { name: 'Website', code: 'WEB' },
        { name: 'Phone', code: 'PHONE' },
        { name: 'WhatsApp', code: 'WA' },
        { name: 'Email', code: 'EMAIL' },
      ]);
    }
    try {
      const result = await db.query('SELECT * FROM booking_channels WHERE is_active = TRUE ORDER BY sort_order');
      res.json(result.rows);
    } catch (err) { fail(res, err, 'list channels'); }
  });

  // ── Occupancy report ───────────────────────────────────────
  router.get('/reports/occupancy', authenticate, authorise('operations:read'), async (req, res) => {
    if (!db) {
      const rooms = demoStore.list('ROOMS');
      return res.json({
        occupancy_percent: demoStore.occupancyRate(),
        occupied: rooms.filter((r) => r.status === 'OCCUPIED').length,
        available: rooms.filter((r) => r.status === 'AVAILABLE').length,
        maintenance: rooms.filter((r) => r.status === 'MAINTENANCE').length,
        total: rooms.length,
        revenue_to_date: Math.round(demoStore.revenueToDate()),
      });
    }
    try {
      const result = await db.query(`
        SELECT
          COUNT(*) FILTER (WHERE status = 'occupied') AS occupied,
          COUNT(*)                                     AS total
        FROM rms_rooms
        WHERE is_active = TRUE
      `);
      const { occupied, total } = result.rows[0];
      res.json({
        occupied: parseInt(occupied, 10),
        total: parseInt(total, 10),
        occupancy_percent: total > 0 ? Math.round((occupied / total) * 100) : 0,
      });
    } catch (err) { fail(res, err, 'occupancy report'); }
  });

  // ── Seed demo data ─────────────────────────────────────────
  // Destructive. Restricted to hospital_admin and blocked outright in
  // production, where it would overwrite live inventory.
  router.post('/seed', authenticate, authorise('admin:write'), async (req, res) => {
    if (config.app.env === 'production') {
      logger.warn('RMS: seed attempted in production', { user_id: req.user?.id, ip: req.ip });
      return res.status(403).json({ error: 'Seeding is disabled in production.' });
    }
    if (!db) return res.json({ success: true, message: 'Seed skipped (mock mode)' });

    logger.warn('RMS: seed invoked', { user_id: req.user?.id, env: config.app.env });
    try {
      const { seedRooms } = require('../scripts/seed_rooms');
      const result = typeof seedRooms === 'function'
        ? await seedRooms(db)
        : { note: 'seed_rooms did not export seedRooms(db); run `npm run seed-rooms` from the CLI instead' };
      res.json({ success: true, result });
    } catch (err) { fail(res, err, 'seed'); }
  });

  // ── Room inventory list ────────────────────────────────────
  router.get('/', authenticate, authorise('operations:read'), async (req, res) => {
    if (!db) {
      return res.json(demoStore.list('ROOMS').map((r) => ({
        id: r.id,
        room_number: r.room_number,
        cluster_name: r.cluster_name,
        category_name: r.category,
        status: r.status.toLowerCase(),
        housekeeping: r.housekeeping,
        max_occupancy: r.max_occupancy,
        rate_inr: r.rate_per_day,
      })));
    }
    try {
      const result = await db.query(`
        SELECT r.*, p.name AS property_name, c.name AS category_name
        FROM rms_rooms r
        LEFT JOIN properties p      ON r.property_id = p.id
        LEFT JOIN room_categories c ON r.category_id = c.id
        WHERE r.is_active = TRUE
        ORDER BY r.room_number
      `);
      res.json(result.rows);
    } catch (err) { fail(res, err, 'list rooms'); }
  });

  router.post('/', authenticate, authorise('admin:write'), async (req, res) => {
    const room_number = cleanString(req.body.room_number, 50);
    const { property_id } = req.body;
    if (!room_number || !property_id) {
      return res.status(400).json({ error: 'room_number and property_id are required' });
    }

    const rate = req.body.rate_inr === undefined ? null : Number(req.body.rate_inr);
    if (rate !== null && (!Number.isFinite(rate) || rate < 0)) {
      return res.status(400).json({ error: 'rate_inr must be a non-negative number' });
    }

    if (!db) return res.json({ success: true, id: 'mock-room' });
    try {
      const result = await db.query(`
        INSERT INTO rms_rooms
          (room_number, property_id, category_id, room_type, room_level,
           room_facing, max_occupancy, rate_inr, directions, status)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'available') RETURNING id
      `, [
        room_number, property_id, req.body.category_id || null,
        cleanString(req.body.room_type, 50) || 'standard',
        cleanString(req.body.room_level, 50) || 'standard',
        cleanString(req.body.room_facing, 50) || 'front',
        parseInt(req.body.max_occupancy, 10) || 2,
        rate,
        cleanString(req.body.directions, 1000),
      ]);
      res.status(201).json({ success: true, id: result.rows[0].id });
    } catch (err) { fail(res, err, 'create room'); }
  });

  // ═══════════════════════════════════════════════════════════
  // SECTION 3 — PARAMETERISED PATHS
  //
  // These MUST stay below every literal path above. Adding a new
  // literal route beneath this line will make it unreachable.
  // ═══════════════════════════════════════════════════════════

  // ── Doctor availability (public) ───────────────────────────
  router.get('/doctors/:id/availability', publicReadLimiter, async (req, res) => {
    const { date } = req.query;
    if (!isIsoDate(date)) {
      return res.status(400).json({ error: 'date query parameter must be a valid YYYY-MM-DD date' });
    }

    if (!db) {
      return res.json({ available: true, slots: ['09:00', '09:30', '10:00', '10:30', '11:00', '14:00', '14:30', '15:00'] });
    }

    try {
      const dayOfWeek = new Date(`${date}T00:00:00Z`).getUTCDay();
      const windows = await db.query(
        `SELECT start_time, end_time FROM doctor_availability
         WHERE doctor_id = $1 AND day_of_week = $2 AND is_available = TRUE
         ORDER BY start_time`,
        [req.params.id, dayOfWeek]
      );
      if (windows.rows.length === 0) return res.json({ available: false, slots: [] });

      // Slots already taken must not be offered. The previous version
      // generated the full grid and ignored existing bookings entirely,
      // so patients were routinely offered slots that were gone.
      const taken = await db.query(
        `SELECT start_time FROM rms_consultations
         WHERE doctor_id = $1 AND consultation_date = $2
           AND status NOT IN ('cancelled', 'no_show')`,
        [req.params.id, date]
      );
      const takenSet = new Set(taken.rows.map(r => String(r.start_time).slice(0, 5)));

      // Build every 30-minute slot across all availability windows,
      // not just the first one.
      const slots = [];
      for (const w of windows.rows) {
        let cursor = new Date(`2000-01-01T${String(w.start_time).slice(0, 8)}Z`);
        const end  = new Date(`2000-01-01T${String(w.end_time).slice(0, 8)}Z`);
        while (cursor < end) {
          const hhmm = cursor.toISOString().slice(11, 16);
          if (!takenSet.has(hhmm)) slots.push(hhmm);
          cursor = new Date(cursor.getTime() + 30 * 60000);
        }
      }

      res.json({ available: slots.length > 0, slots });
    } catch (err) { fail(res, err, 'doctor availability'); }
  });

  // ── Booking lifecycle (staff) ──────────────────────────────

  // Confirm a provisional request after clinical screening.
  router.patch('/bookings/:id/confirm', authenticate, authorise('operations:write'), async (req, res) => {
    if (!db) { const r = demo.confirmBooking(req.params.id, { actor: req.user?.name || 'Demo User' }); return res.status(r.status).json(r.body); }

    const client = await db.connect();
    try {
      await client.query('BEGIN');

      const current = await client.query(
        'SELECT id, room_id, check_in_date, check_out_date, status FROM bookings WHERE id = $1 FOR UPDATE',
        [req.params.id]
      );
      if (current.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Booking not found' });
      }
      const booking = current.rows[0];
      if (booking.status !== 'provisional') {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: `Booking is already ${booking.status}` });
      }

      // Re-verify the room is still free — another booking may have been
      // confirmed for these dates while this one awaited review.
      const clash = await client.query(`
        SELECT booking_reference FROM bookings
        WHERE room_id = $1 AND id <> $2
          AND status IN ('confirmed', 'checked_in')
          AND check_in_date < $4 AND check_out_date > $3
        LIMIT 1
      `, [booking.room_id, booking.id, booking.check_in_date, booking.check_out_date]);

      if (clash.rows.length > 0) {
        await client.query('ROLLBACK');
        return res.status(409).json({
          error: `Room is already committed for these dates (${clash.rows[0].booking_reference})`,
          code: 'ROOM_UNAVAILABLE',
        });
      }

      await client.query(
        "UPDATE bookings SET status = 'confirmed', confirmed_at = NOW(), confirmed_by = $2 WHERE id = $1",
        [req.params.id, req.user?.id || null]
      );
      await client.query('COMMIT');

      logger.info('RMS: booking confirmed', { booking_id: req.params.id, by: req.user?.id });
      res.json({ success: true, status: 'confirmed' });
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      fail(res, err, 'confirm booking');
    } finally {
      client.release();
    }
  });

  router.patch('/bookings/:id/cancel', authenticate, authorise('operations:write'), async (req, res) => {
    if (!db) { const r = demo.cancelBooking(req.params.id, { reason: req.body?.reason, actor: req.user?.name || 'Demo User' }); return res.status(r.status).json(r.body); }
    try {
      const result = await db.query(`
        UPDATE bookings
        SET status = 'cancelled', cancelled_at = NOW(), cancellation_reason = $1
        WHERE id = $2 AND status NOT IN ('cancelled', 'checked_out')
        RETURNING id
      `, [cleanString(req.body.cancellation_reason, 1000), req.params.id]);

      if (result.rows.length === 0) {
        return res.status(409).json({ error: 'Booking not found, or already cancelled/checked out' });
      }
      logger.info('RMS: booking cancelled', { booking_id: req.params.id, by: req.user?.id });
      res.json({ success: true });
    } catch (err) { fail(res, err, 'cancel booking'); }
  });

  router.post('/bookings/:id/checkin', authenticate, authorise('operations:write'), async (req, res) => {
    if (!db) { const r = demo.checkinBooking(req.params.id, { actor: req.user?.name || 'Demo User' }); return res.status(r.status).json(r.body); }

    const client = await db.connect();
    try {
      await client.query('BEGIN');

      // Only a confirmed booking may check in — this previously accepted
      // any booking in any state, including cancelled ones.
      const updated = await client.query(`
        UPDATE bookings SET status = 'checked_in', check_in_time = NOW()
        WHERE id = $1 AND status = 'confirmed'
        RETURNING room_id
      `, [req.params.id]);

      if (updated.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'Booking not found, or not in a confirmed state' });
      }

      await client.query(
        "UPDATE rms_rooms SET status = 'occupied' WHERE id = $1",
        [updated.rows[0].room_id]
      );
      await client.query('COMMIT');

      logger.info('RMS: guest checked in', { booking_id: req.params.id, by: req.user?.id });
      res.json({ success: true });
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      fail(res, err, 'check in');
    } finally {
      client.release();
    }
  });

  router.post('/bookings/:id/checkout', authenticate, authorise('operations:write'), async (req, res) => {
    if (!db) { const r = demo.checkoutBooking(req.params.id, { actor: req.user?.name || 'Demo User' }); return res.status(r.status).json(r.body); }

    const client = await db.connect();
    try {
      await client.query('BEGIN');

      const updated = await client.query(`
        UPDATE bookings SET status = 'checked_out', check_out_time = NOW()
        WHERE id = $1 AND status = 'checked_in'
        RETURNING room_id
      `, [req.params.id]);

      if (updated.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'Booking not found, or guest is not checked in' });
      }

      const roomId = updated.rows[0].room_id;

      // A vacated room goes to 'checkout_pending', not straight to 'available'.
      // Marking it available immediately allowed the next guest to be
      // assigned a room that had not yet been cleaned — which in a
      // Panchakarma setting is a hygiene and infection-control issue.
      await client.query("UPDATE rms_rooms SET status = 'checkout_pending' WHERE id = $1", [roomId]);
      await client.query(
        "INSERT INTO room_housekeeping (room_id, status, notes) VALUES ($1, 'dirty', $2)",
        [roomId, 'Auto-created on guest checkout']
      );

      await client.query('COMMIT');
      logger.info('RMS: guest checked out', { booking_id: req.params.id, by: req.user?.id });
      res.json({ success: true, room_status: 'checkout_pending' });
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      fail(res, err, 'check out');
    } finally {
      client.release();
    }
  });

  // ── Property update ────────────────────────────────────────
  router.patch('/properties/:id', authenticate, authorise('admin:write'), async (req, res) => {
    if (!db) return res.json({ success: true });

    // Column names come from this fixed allow-list, never from request
    // keys, so the interpolated SET clause cannot be influenced by input.
    const allowed = ['name', 'code', 'description', 'is_active', 'sort_order'];
    const updates = [];
    const params = [];

    for (const field of allowed) {
      if (req.body[field] !== undefined) {
        params.push(req.body[field]);
        updates.push(`${field}=$${params.length}`);
      }
    }
    if (updates.length === 0) return res.status(400).json({ error: 'No updatable fields supplied' });

    params.push(req.params.id);
    try {
      const result = await db.query(
        `UPDATE properties SET ${updates.join(', ')} WHERE id=$${params.length} RETURNING id`,
        params
      );
      if (result.rows.length === 0) return res.status(404).json({ error: 'Property not found' });
      res.json({ success: true });
    } catch (err) { fail(res, err, 'update property'); }
  });

  // ── Room detail / update ───────────────────────────────────
  router.get('/:id', authenticate, authorise('operations:read'), async (req, res) => {
    if (!db) return res.json({ id: '1', room_number: 'C1-101', status: 'available' });
    try {
      const result = await db.query(`
        SELECT r.*, p.name AS property_name, c.name AS category_name
        FROM rms_rooms r
        LEFT JOIN properties p      ON r.property_id = p.id
        LEFT JOIN room_categories c ON r.category_id = c.id
        WHERE r.id = $1
      `, [req.params.id]);
      if (result.rows.length === 0) return res.status(404).json({ error: 'Room not found' });
      res.json(result.rows[0]);
    } catch (err) { fail(res, err, 'get room'); }
  });

  router.patch('/:id', authenticate, authorise('admin:write'), async (req, res) => {
    if (!db) return res.json({ success: true });

    const allowed = [
      'property_id', 'category_id', 'room_type', 'room_level', 'room_name',
      'room_facing', 'directions', 'rate_inr', 'status', 'is_active',
    ];
    const updates = [];
    const params = [];

    for (const field of allowed) {
      if (req.body[field] !== undefined) {
        params.push(req.body[field]);
        updates.push(`${field}=$${params.length}`);
      }
    }
    if (updates.length === 0) return res.status(400).json({ error: 'No updatable fields supplied' });

    params.push(req.params.id);
    try {
      const result = await db.query(
        `UPDATE rms_rooms SET ${updates.join(', ')} WHERE id=$${params.length} RETURNING id`,
        params
      );
      if (result.rows.length === 0) return res.status(404).json({ error: 'Room not found' });
      logger.info('RMS: room updated', { room_id: req.params.id, by: req.user?.id, fields: Object.keys(req.body) });
      res.json({ success: true });
    } catch (err) { fail(res, err, 'update room'); }
  });

  return router;
}

module.exports = buildRouter;

// Exposed for unit tests. These guard money and clinical scheduling, so
// they are worth testing directly rather than only through HTTP.
module.exports._internals = {
  isIsoDate,
  nightsBetween,
  validateStayWindow,
  cleanString,
  BLOCKING_BOOKING_STATUSES,
  MAX_STAY_NIGHTS,
  MAX_ADVANCE_DAYS,
  EMAIL_RE,
};
