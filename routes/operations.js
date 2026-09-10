/**
 * AyuIQ — Operations Routes
 * Taxi, Consultations, Occupancy, Follow-ups
 * Auth applied on every endpoint.
 */

const express = require('express');
const demo = require('../demo/handlers');
const router = express.Router();
const { authenticate, authorise } = require('../middleware/auth');

module.exports = function (db) {

  // ════════════════════════════════════════════════════════════
  // TAXI COORDINATION
  // ════════════════════════════════════════════════════════════

  router.get('/taxi', authenticate, authorise('operations:read'), async (req, res) => {
    if (!db) return res.json(require('../mock_data').TAXI || []);
    try {
      const r = await db.query(`
        SELECT t.*, p.name, p.country, p.phone AS patient_phone
        FROM taxi_coordination t
        JOIN cases c ON t.case_id = c.id
        JOIN patients p ON c.patient_id = p.id
        ORDER BY t.arrival_datetime ASC
      `);
      res.json(r.rows);
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  router.post('/taxi', authenticate, authorise('operations:write'), async (req, res) => {
    const { case_id, pickup_location, flight_number, arrival_datetime } = req.body;
    if (!case_id) return res.status(400).json({ error: 'case_id is required' });
    if (!db) return res.json({ success: true, id: 'mock-taxi' });

    try {
      const r = await db.query(
        'INSERT INTO taxi_coordination (case_id, pickup_location, flight_number, arrival_datetime) VALUES ($1,$2,$3,$4) RETURNING id',
        [case_id, pickup_location, flight_number, arrival_datetime]
      );
      await db.query("UPDATE cases SET status='taxi_required', updated_at=NOW() WHERE id=$1", [case_id]);
      await db.query(
        'INSERT INTO audit_logs (action_type, actor, actor_type, case_id, details) VALUES ($1,$2,$3,$4,$5)',
        ['taxi_requested', req.user?.id || 'system', 'STAFF', case_id, JSON.stringify({ flight_number, arrival_datetime })]
      );
      res.json({ success: true, id: r.rows[0].id });
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  router.patch('/taxi/:id', authenticate, authorise('operations:write'), async (req, res) => {
    const { driver_name, driver_phone, status, patient_confirmed } = req.body;
    if (!db) {
      const r = demo.updateTaxi(req.params.id, req.body, { actor: req.user?.name || 'Demo User' });
      return res.status(r.status).json(r.body);
    }

    const updates = [], params = []; let idx = 1;
    if (driver_name)          { updates.push(`driver_name=$${idx++}`);          params.push(driver_name); }
    if (driver_phone)         { updates.push(`driver_phone=$${idx++}`);         params.push(driver_phone); }
    if (status)               { updates.push(`status=$${idx++}`);               params.push(status); }
    if (patient_confirmed !== undefined) { updates.push(`patient_confirmed=$${idx++}`); params.push(patient_confirmed); }

    if (updates.length === 0) return res.status(400).json({ error: 'No fields to update' });

    updates.push('updated_at=NOW()');
    params.push(req.params.id);

    try {
      await db.query(`UPDATE taxi_coordination SET ${updates.join(',')} WHERE id=$${idx}`, params);
      res.json({ success: true });
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  // ═══════════════════════════════════════════════════════════=
  // TAXI BOOKINGS V2 (enhanced - using taxi_bookings table)
  // ═══════════════════════════════════════════════════════════=

  router.get('/taxi-bookings', authenticate, authorise('operations:read'), async (req, res) => {
    const { status, from_date, to_date } = req.query;
    
    if (!db) return res.json([]);

    let query = `
      SELECT tb.*, p.name as patient_name, p.phone as patient_phone, p.country,
             c.health_condition
      FROM taxi_bookings tb
      JOIN cases c ON tb.case_id = c.id
      JOIN patients p ON c.patient_id = p.id
      WHERE 1=1
    `;
    const params = [];
    let idx = 1;

    if (status) { query += ` AND tb.status = $${idx++}`; params.push(status); }
    if (from_date) { query += ` AND tb.arrival_datetime >= $${idx++}`; params.push(from_date); }
    if (to_date) { query += ` AND tb.arrival_datetime <= $${idx++}`; params.push(to_date); }

    query += ' ORDER BY tb.arrival_datetime ASC';

    try {
      const r = await db.query(query, params);
      res.json(r.rows);
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  router.post('/taxi-bookings', authenticate, authorise('operations:write'), async (req, res) => {
    const { case_id, patient_id, pickup_location, flight_number, arrival_datetime, vehicle_type, notes } = req.body;
    
    if (!case_id || !pickup_location || !arrival_datetime) {
      return res.status(400).json({ error: 'case_id, pickup_location, and arrival_datetime are required' });
    }
    if (!db) return res.json({ success: true, id: 'mock-taxi' });

    try {
      const r = await db.query(
        `INSERT INTO taxi_bookings (case_id, patient_id, pickup_location, flight_number, arrival_datetime, vehicle_type, notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        [case_id, patient_id, pickup_location, flight_number, arrival_datetime, vehicle_type, notes]
      );
      await db.query("UPDATE cases SET status='taxi_required', updated_at=NOW() WHERE id=$1", [case_id]);
      res.json({ success: true, id: r.rows[0].id });
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  router.patch('/taxi-bookings/:id', authenticate, authorise('operations:write'), async (req, res) => {
    const { driver_name, driver_phone, status, patient_confirmed, confirmation_sent_to_patient, vehicle_type, notes } = req.body;
    if (!db) {
      const r = demo.updateTaxi(req.params.id, req.body, { actor: req.user?.name || 'Demo User' });
      return res.status(r.status).json(r.body);
    }

    const updates = [], params = []; let idx = 1;
    if (driver_name) { updates.push(`driver_name=$${idx++}`); params.push(driver_name); }
    if (driver_phone) { updates.push(`driver_phone=$${idx++}`); params.push(driver_phone); }
    if (status) { updates.push(`status=$${idx++}`); params.push(status); }
    if (patient_confirmed !== undefined) { updates.push(`patient_confirmed=$${idx++}`); params.push(patient_confirmed); }
    if (confirmation_sent_to_patient !== undefined) { updates.push(`confirmation_sent_to_patient=$${idx++}`); params.push(confirmation_sent_to_patient); }
    if (vehicle_type) { updates.push(`vehicle_type=$${idx++}`); params.push(vehicle_type); }
    if (notes) { updates.push(`notes=$${idx++}`); params.push(notes); }

    if (updates.length === 0) return res.status(400).json({ error: 'No fields to update' });
    updates.push('updated_at=NOW()');
    params.push(req.params.id);

    try {
      await db.query(`UPDATE taxi_bookings SET ${updates.join(',')} WHERE id=$${idx}`, params);
      res.json({ success: true });
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  // Auto-trigger taxi from pre-arrival form travel info
  router.post('/taxi-auto-trigger', authenticate, async (req, res) => {
    const { case_id, travel_info, patient_id } = req.body;
    
    if (!case_id || !travel_info) {
      return res.status(400).json({ error: 'case_id and travel_info are required' });
    }

    const flightMatch = travel_info.match(/([A-Z]{2}\d{3,4})/i);
    const flight_number = flightMatch ? flightMatch[1].toUpperCase() : null;

    if (!db) return res.json({ success: true });

    try {
      const existing = await db.query(
        'SELECT id FROM taxi_bookings WHERE case_id = $1 AND status NOT IN ($2,$3)',
        [case_id, 'cancelled', 'completed']
      );

      if (existing.rows.length > 0) {
        return res.json({ success: false, message: 'Taxi already booked' });
      }

      const result = await db.query(
        `INSERT INTO taxi_bookings (case_id, patient_id, pickup_location, flight_number, status, notes)
         VALUES ($1,$2,$3,$4,'pending',$5) RETURNING id`,
        [case_id, patient_id, 'Coimbatore Airport', flight_number, `Auto-triggered. Travel info: ${travel_info}`]
      );

      await db.query("UPDATE cases SET status='taxi_required', updated_at=NOW() WHERE id=$1", [case_id]);

      res.json({ success: true, id: result.rows[0].id, flight_number });
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  // ════════════════════════════════════════════════════════════
  // CONSULTATIONS
  // ════════════════════════════════════════════════════════════

  router.get('/consultations', authenticate, authorise('operations:read'), async (req, res) => {
    if (!db) return res.json(require('../mock_data').CONSULTATIONS || []);
    try {
      const r = await db.query(`
        SELECT co.*, p.name, p.country, p.email
        FROM consultations co
        JOIN patients p ON co.patient_id = p.id
        ORDER BY co.scheduled_at DESC
        LIMIT 100
      `);
      res.json(r.rows);
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  router.post('/consultations', authenticate, authorise('operations:write'), async (req, res) => {
    if (!db) {
      const r = demo.createConsultation(req.body, { actor: req.user?.name || 'Demo User' });
      return res.status(r.status).json(r.body);
    }
    const { case_id, patient_id, vaidya_name, scheduled_at, duration_minutes, mode, fee, meeting_link } = req.body;
    if (!case_id || !patient_id) return res.status(400).json({ error: 'case_id and patient_id are required' });
    if (!db) return res.json({ success: true, id: 'mock-consult' });

    try {
      const r = await db.query(
        `INSERT INTO consultations (case_id, patient_id, vaidya_name, scheduled_at, duration_minutes, mode, fee, meeting_link)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [case_id, patient_id, vaidya_name, scheduled_at, duration_minutes || 30, mode || 'ZOOM', fee, meeting_link]
      );
      await db.query("UPDATE cases SET status='consultation_scheduled', updated_at=NOW() WHERE id=$1", [case_id]);
      await db.query(
        'INSERT INTO audit_logs (action_type, actor, actor_type, case_id, details) VALUES ($1,$2,$3,$4,$5)',
        ['consultation_scheduled', req.user?.id || 'system', 'STAFF', case_id,
          JSON.stringify({ vaidya_name, mode, scheduled_at })]
      );
      res.json({ success: true, id: r.rows[0].id });
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  router.patch('/consultations/:id', authenticate, authorise('operations:write'), async (req, res) => {
    if (!db) {
      const r = demo.updateConsultation(req.params.id, req.body);
      return res.status(r.status).json(r.body);
    }
    const { status, notes, fee_collected, meeting_link } = req.body;
    if (!db) return res.json({ success: true });

    const updates = [], params = []; let idx = 1;
    if (status)                 { updates.push(`status=$${idx++}`);        params.push(status); }
    if (notes)                  { updates.push(`notes=$${idx++}`);         params.push(notes); }
    if (fee_collected !== undefined) { updates.push(`fee_collected=$${idx++}`); params.push(fee_collected); }
    if (meeting_link)           { updates.push(`meeting_link=$${idx++}`);  params.push(meeting_link); }

    if (updates.length === 0) return res.status(400).json({ error: 'No fields to update' });
    updates.push('updated_at=NOW()');
    params.push(req.params.id);

    try {
      await db.query(`UPDATE consultations SET ${updates.join(',')} WHERE id=$${idx}`, params);
      res.json({ success: true });
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  // ════════════════════════════════════════════════════════════
  // OCCUPANCY
  // ════════════════════════════════════════════════════════════

  router.get('/occupancy', authenticate, authorise('operations:read'), async (req, res) => {
    if (!db) return res.json(require('../mock_data').OCCUPANCY || []);
    try {
      const r = await db.query(`
        SELECT o.*, p.name, p.country
        FROM occupancy_records o
        JOIN patients p ON o.patient_id = p.id
        ORDER BY o.check_in DESC
        LIMIT 100
      `);
      res.json(r.rows);
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  router.post('/occupancy', authenticate, authorise('operations:write'), async (req, res) => {
    const { patient_id, case_id, room_number, check_in, check_out, rate_per_day, discount_percent, notes } = req.body;
    if (!patient_id || !room_number || !check_in || !rate_per_day) {
      return res.status(400).json({ error: 'patient_id, room_number, check_in, rate_per_day are required' });
    }
    if (!db) return res.json({ success: true });

    try {
      await db.query(
        'INSERT INTO occupancy_records (patient_id, case_id, room_number, check_in, check_out, rate_per_day, discount_percent, notes) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
        [patient_id, case_id, room_number, check_in, check_out, rate_per_day, discount_percent || 0, notes]
      );
      res.json({ success: true });
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  router.get('/occupancy/report', authenticate, authorise('operations:read'), async (req, res) => {
    if (!db) return res.json(require('../mock_data').OCCUPANCY_REPORT || { records: [], total_revenue: 0 });
    const { month, year } = req.query;

    let dateFilter = '';
    const params = [];
    let idx = 1;

    if (month && year) {
      dateFilter = ` AND EXTRACT(MONTH FROM o.check_in)=$${idx++} AND EXTRACT(YEAR FROM o.check_in)=$${idx++}`;
      params.push(parseInt(month), parseInt(year));
    } else if (year) {
      dateFilter = ` AND EXTRACT(YEAR FROM o.check_in)=$${idx++}`;
      params.push(parseInt(year));
    }

    try {
      const r = await db.query(`
        SELECT o.room_number, p.name, p.country, o.check_in, o.check_out,
               o.rate_per_day, o.discount_percent,
               (COALESCE(o.check_out, CURRENT_DATE) - o.check_in) AS days,
               (COALESCE(o.check_out, CURRENT_DATE) - o.check_in)
                 * o.rate_per_day
                 * (1 - o.discount_percent / 100.0) AS revenue
        FROM occupancy_records o
        JOIN patients p ON o.patient_id = p.id
        WHERE 1=1 ${dateFilter}
        ORDER BY o.check_in DESC
      `, params);

      const totalRevenue = r.rows.reduce((s, row) => s + parseFloat(row.revenue || 0), 0);
      const totalDays = r.rows.reduce((s, row) => s + parseInt(row.days || 0), 0);

      res.json({
        records: r.rows,
        total_revenue: parseFloat(totalRevenue.toFixed(2)),
        total_patient_days: totalDays,
        record_count: r.rows.length,
      });
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  // ════════════════════════════════════════════════════════════
  // FOLLOW-UPS
  // ════════════════════════════════════════════════════════════

  router.get('/followups', authenticate, authorise('operations:read'), async (req, res) => {
    const { status } = req.query;
    if (!db) return res.json(require('../mock_data').FOLLOWUPS || []);

    let query = `SELECT f.*, p.name, p.country, p.email FROM followups f JOIN patients p ON f.patient_id = p.id WHERE 1=1`;
    const params = []; let idx = 1;
    if (status) { query += ` AND f.status=$${idx++}`; params.push(status); }
    query += ' ORDER BY f.scheduled_date ASC';

    try {
      res.json((await db.query(query, params)).rows);
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  router.post('/followups', authenticate, authorise('operations:write'), async (req, res) => {
    const { case_id, patient_id, followup_type, scheduled_date, content } = req.body;
    if (!case_id || !patient_id || !followup_type) {
      return res.status(400).json({ error: 'case_id, patient_id, followup_type are required' });
    }
    if (!db) return res.json({ success: true });

    try {
      await db.query(
        'INSERT INTO followups (case_id, patient_id, followup_type, scheduled_date, content) VALUES ($1,$2,$3,$4,$5)',
        [case_id, patient_id, followup_type, scheduled_date, content]
      );
      res.json({ success: true });
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  router.patch('/followups/:id', authenticate, authorise('operations:write'), async (req, res) => {
    const { status, response, forwarded_to, completed_date, sent_via } = req.body;
    if (!db) {
      const r = demo.updateFollowup(req.params.id, req.body, { actor: req.user?.name || 'Demo User' });
      return res.status(r.status).json(r.body);
    }

    const updates = [], params = []; let idx = 1;
    if (status)         { updates.push(`status=$${idx++}`);         params.push(status); }
    if (response)       { updates.push(`response=$${idx++}`);       params.push(response); }
    if (forwarded_to)   { updates.push(`forwarded_to=$${idx++}`);   params.push(forwarded_to); }
    if (completed_date) { updates.push(`completed_date=$${idx++}`); params.push(completed_date); }
    if (sent_via)       { updates.push(`sent_via=$${idx++}`);       params.push(sent_via); }

    if (updates.length === 0) return res.status(400).json({ error: 'No fields to update' });
    params.push(req.params.id);

    try {
      await db.query(`UPDATE followups SET ${updates.join(',')} WHERE id=$${idx}`, params);
      res.json({ success: true });
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  return router;
};
