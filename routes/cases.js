/**
 * AyuIQ — Cases Routes
 * CRUD + status transitions + SLA tracking
 * Auth: authenticate + role-based authorise on every route
 */

const express = require('express');
const demo = require('../demo/handlers');
const router = express.Router();
const { authenticate, authorise } = require('../middleware/auth');
const { auditPatientAccess } = require('../middleware/phi_audit');

module.exports = function (db) {

  // ── LIST CASES ─────────────────────────────────────────────
  router.get('/', authenticate, authorise('cases:read'), auditPatientAccess('case_list'), async (req, res) => {
    const { status, priority, channel, search, limit = 50, offset = 0 } = req.query;

    // Demo mode applies the same filters the SQL path does. It used to
    // ignore every query parameter and return the whole list, so the
    // status, priority and channel dropdowns and the search box all
    // appeared to work and changed nothing.
    if (!db) {
      const needle = search ? String(search).toLowerCase() : null;
      const rows = require('../mock_data').CASES.filter((c) => {
        if (status && c.status !== status) return false;
        if (priority && c.priority !== priority) return false;
        if (channel && c.channel !== channel) return false;
        if (needle) {
          const haystack = [c.name, c.health_condition, c.country, c.email]
            .filter(Boolean).join(' ').toLowerCase();
          if (!haystack.includes(needle)) return false;
        }
        return true;
      });
      const from = parseInt(offset, 10) || 0;
      return res.json(rows.slice(from, from + (parseInt(limit, 10) || 50)));
    }

    const params = [];
    let idx = 1;
    let query = `
      SELECT c.*, p.name, p.email, p.phone, p.country, p.city, p.age, p.gender,
             p.referred_by, p.referral_source, p.emergency_contact_name
      FROM cases c
      JOIN patients p ON c.patient_id = p.id
      WHERE 1=1
    `;

    if (status)   { query += ` AND c.status = $${idx++}`;   params.push(status); }
    if (priority) { query += ` AND c.priority = $${idx++}`; params.push(priority); }
    if (channel)  { query += ` AND c.channel = $${idx++}`;  params.push(channel); }

    // FIXED: search uses the same param index correctly for all three columns
    if (search) {
      query += ` AND (p.name ILIKE $${idx} OR p.country ILIKE $${idx} OR c.health_condition ILIKE $${idx})`;
      params.push(`%${search}%`);
      idx++;
    }

    query += ` ORDER BY c.priority DESC, c.updated_at DESC LIMIT $${idx++} OFFSET $${idx++}`;
    params.push(parseInt(limit), parseInt(offset));

    try {
      const result = await db.query(query, params);
      res.json(result.rows);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── GET SINGLE CASE ────────────────────────────────────────
  router.get('/:id', authenticate, authorise('cases:read'), auditPatientAccess('case'), async (req, res) => {
    if (!db) {
      // Return the case actually asked for. Returning CASES[0] regardless
      // meant every case in the list opened Margaret Sullivan's record.
      const found = require('../mock_data').CASES.find((c) => c.id === req.params.id);
      if (!found) return res.status(404).json({ error: 'Case not found' });
      const store = require('../demo/store');
      return res.json({
        ...found,
        drafts: store.list('DRAFTS').filter((d) => d.case_id === found.id),
        payments: store.list('PAYMENTS').filter((p) => p.case_id === found.id),
        consultations: store.list('CONSULTATIONS').filter((c) => c.case_id === found.id),
        taxi: store.list('TAXI').filter((t) => t.case_id === found.id),
        timeline: store.list('AUDIT').filter((a) => a.case_id === found.id),
      });
    }
    try {
      const [caseData, messages, journey, context, consults, taxi, payments, followups] = await Promise.all([
        db.query(`
          SELECT c.*, p.name, p.email, p.phone, p.country, p.city, p.age, p.gender,
                 p.referred_by, p.referral_source, p.emergency_contact_name,
                 p.emergency_contact_phone, p.insurance_details, p.medical_reports
          FROM cases c JOIN patients p ON c.patient_id = p.id
          WHERE c.id = $1
        `, [req.params.id]),
        db.query('SELECT sender_type, channel, content, metadata, sent_at FROM messages WHERE case_id = $1 ORDER BY sent_at ASC', [req.params.id]),
        db.query('SELECT * FROM patient_journey WHERE case_id = $1 ORDER BY entered_at ASC', [req.params.id]),
        db.query('SELECT summary, key_facts, interaction_count, last_interaction_at FROM conversation_context WHERE case_id = $1', [req.params.id]),
        db.query('SELECT * FROM consultations WHERE case_id = $1 ORDER BY scheduled_at ASC', [req.params.id]),
        db.query('SELECT * FROM taxi_coordination WHERE case_id = $1 ORDER BY created_at DESC LIMIT 1', [req.params.id]),
        db.query('SELECT amount, currency, status, payment_method, detected_at, verified_at FROM payments WHERE case_id = $1', [req.params.id]),
        db.query('SELECT * FROM followups WHERE case_id = $1 ORDER BY scheduled_date DESC', [req.params.id]),
      ]);

      if (caseData.rows.length === 0) return res.status(404).json({ error: 'Case not found' });

      res.json({
        ...caseData.rows[0],
        messages: messages.rows,
        journey: journey.rows,
        conversation_context: context.rows[0] || null,
        consultations: consults.rows,
        taxi: taxi.rows[0] || null,
        payments: payments.rows,
        followups: followups.rows,
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── CREATE CASE ────────────────────────────────────────────
  router.post('/', authenticate, authorise('cases:write'), async (req, res) => {
    const {
      name, email, phone, country, city, gender, age,
      health_condition, channel, referred_by, referral_source,
      emergency_contact_name, emergency_contact_phone,
    } = req.body;

    // Demo mode files the case for real. Returning a fabricated id here
    // meant the case never reached the queue it was added to.
    if (!db) {
      const result = require('../demo/handlers').createCase(req.body, {
        actor: (req.user && req.user.email) || 'Demo User',
      });
      return res.status(result.status).json(result.body);
    }

    try {
      const patient = await db.query(
        `INSERT INTO patients (name, email, phone, country, city, gender, age, referred_by, referral_source, emergency_contact_name, emergency_contact_phone)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         ON CONFLICT (email) DO UPDATE SET
           name = COALESCE(EXCLUDED.name, patients.name),
           phone = COALESCE(EXCLUDED.phone, patients.phone),
           updated_at = NOW()
         RETURNING id`,
        [name, email, phone, country, city, gender, age, referred_by, referral_source || 'DIRECT', emergency_contact_name, emergency_contact_phone]
      );

      const caseResult = await db.query(
        `INSERT INTO cases (patient_id, health_condition, channel) VALUES ($1,$2,$3) RETURNING id`,
        [patient.rows[0].id, health_condition, channel || 'EMAIL']
      );

      const caseId = caseResult.rows[0].id;

      await Promise.all([
        db.query('INSERT INTO patient_journey (case_id, stage) VALUES ($1, $2)', [caseId, 'inquiry']),
        db.query(
          `INSERT INTO audit_logs (action_type, actor, actor_type, case_id, details) VALUES ($1,$2,$3,$4,$5)`,
          ['case_created', req.user?.id || 'system', 'STAFF', caseId, JSON.stringify({ channel, referral_source })]
        ),
      ]);

      res.json({ success: true, id: caseId, patient_id: patient.rows[0].id });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── UPDATE CASE STATUS ─────────────────────────────────────
  router.patch('/:id/status', authenticate, authorise('cases:write'), async (req, res) => {
    const { status, actor } = req.body;
    if (!status) return res.status(400).json({ error: 'status is required' });
    if (!db) {
      const r = demo.updateCaseStatus(req.params.id, status, { actor: req.user?.name || 'Demo User' });
      return res.status(r.status).json(r.body);
    }

    const actorId = actor || req.user?.id || 'SYSTEM';

    // Map case status → journey stage
    const stageMap = {
      new_inquiry: 'inquiry',
      qualified_inquiry: 'admission_evaluation',
      consultation_scheduled: 'consultation_scheduled',
      consultation_completed: 'consultation_completed',
      booking_confirmed: 'booking',
      awaiting_travel_details: 'travel_preparation',
      taxi_booked: 'airport_pickup',
      patient_arrived: 'arrival',
      orientation_pending: 'orientation',
      treatment_stay: 'treatment_stay',
      discharged: 'discharge',
      post_discharge_followup: 'post_discharge_followup',
    };

    try {
      await db.query('UPDATE cases SET status = $1, updated_at = NOW() WHERE id = $2', [status, req.params.id]);
      await db.query(
        'INSERT INTO audit_logs (action_type, actor, actor_type, case_id, details) VALUES ($1,$2,$3,$4,$5)',
        ['status_change', actorId, 'STAFF', req.params.id, JSON.stringify({ new_status: status })]
      );

      if (stageMap[status]) {
        await db.query('INSERT INTO patient_journey (case_id, stage) VALUES ($1,$2)', [req.params.id, stageMap[status]]);
      }

      res.json({ success: true, status });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── UPDATE CASE FIELDS ─────────────────────────────────────
  router.patch('/:id', authenticate, authorise('cases:write'), async (req, res) => {
    const ALLOWED_FIELDS = [
      'room_number', 'rate_per_day', 'expected_discharge_date',
      'discount_notes', 'special_payment_instructions',
      'advance_amount', 'advance_date', 'advance_mode',
      'health_condition', 'arrival_request_date', 'stay_duration_days',
      'travel_companions', 'priority', 'persona',
    ];

    if (!db) return res.json({ success: true });

    const updates = [];
    const params = [];
    let idx = 1;

    for (const field of ALLOWED_FIELDS) {
      if (req.body[field] !== undefined) {
        updates.push(`${field} = $${idx++}`);
        params.push(req.body[field]);
      }
    }

    if (updates.length === 0) return res.status(400).json({ error: 'No valid fields to update' });

    updates.push('updated_at = NOW()');
    params.push(req.params.id);

    try {
      await db.query(`UPDATE cases SET ${updates.join(', ')} WHERE id = $${idx}`, params);
      await db.query(
        'INSERT INTO audit_logs (action_type, actor, actor_type, case_id, details) VALUES ($1,$2,$3,$4,$5)',
        ['case_updated', req.user?.id || 'system', 'STAFF', req.params.id, JSON.stringify(req.body)]
      );
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── ADD MESSAGE TO CASE ────────────────────────────────────
  router.post('/:id/messages', authenticate, authorise('cases:write'), async (req, res) => {
    const { sender_type, channel, content, metadata } = req.body;
    if (!content) return res.status(400).json({ error: 'content is required' });
    if (!db) return res.json({ success: true });

    try {
      const result = await db.query(
        'INSERT INTO messages (case_id, sender_type, channel, content, metadata) VALUES ($1,$2,$3,$4,$5) RETURNING id',
        [req.params.id, sender_type || 'STAFF', channel || 'EMAIL', content, JSON.stringify(metadata || {})]
      );

      // Mark first response SLA if this is a staff reply
      if (sender_type === 'STAFF' || sender_type === 'AI') {
        await db.query(
          'UPDATE cases SET first_response_at = COALESCE(first_response_at, NOW()), updated_at = NOW() WHERE id = $1',
          [req.params.id]
        );
      }

      res.json({ success: true, id: result.rows[0].id });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  return router;
};
