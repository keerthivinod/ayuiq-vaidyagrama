/**
 * AyuIQ — Consultation Booking Routes
 * Calendly-style booking for Zoom consultations with Vaidyas
 */

const express = require('express');
const router = express.Router();
const { authenticate, authorise } = require('../middleware/auth');

module.exports = function (db) {

  // ═══════════════════════════════════════════════════════════=
  // VAIDYAS (Doctors)
  // ═══════════════════════════════════════════════════════════=

  // List all vaidyas
  router.get('/vaidyas', authenticate, async (req, res) => {
    if (!db) return res.json([
      { id: 'v1', name: 'Dr. M. Ramkumar Kutty', role: 'medical_director', consultation_fee_inr: 1000, consultation_fee_usd: 95 },
      { id: 'v2', name: 'Dr. Sanjeev S. Nair', role: 'medical_officer', consultation_fee_inr: 500, consultation_fee_usd: 60 }
    ]);
    
    try {
      const result = await db.query('SELECT * FROM vaidyas WHERE is_active = TRUE ORDER BY display_order ASC');
      res.json(result.rows);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Get single vaidya
  router.get('/vaidyas/:id', authenticate, async (req, res) => {
    if (!db) return res.json({});
    try {
      const result = await db.query('SELECT * FROM vaidyas WHERE id = $1', [req.params.id]);
      if (result.rows.length === 0) return res.status(404).json({ error: 'Vaidya not found' });
      res.json(result.rows[0]);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Create vaidya
  router.post('/vaidyas', authenticate, authorise('consultations:write'), async (req, res) => {
    const { name, role, specialization, email, phone, consultation_fee_inr, consultation_fee_usd, display_order } = req.body;
    
    if (!name) return res.status(400).json({ error: 'name is required' });
    if (!db) return res.json({ success: true, id: 'mock-vaidya' });

    try {
      const result = await db.query(
        `INSERT INTO vaidyas (name, role, specialization, email, phone, consultation_fee_inr, consultation_fee_usd, display_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [name, role || 'medical_officer', specialization, email, phone, 
         consultation_fee_inr || 500, consultation_fee_usd || 60, display_order || 0]
      );
      res.json({ success: true, id: result.rows[0].id });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Update vaidya
  router.patch('/vaidyas/:id', authenticate, authorise('consultations:write'), async (req, res) => {
    const { name, role, specialization, email, phone, consultation_fee_inr, consultation_fee_usd, is_active, display_order } = req.body;
    
    if (!db) return res.json({ success: true });

    const updates = [], params = [];
    let idx = 1;
    const fields = ['name', 'role', 'specialization', 'email', 'phone', 'consultation_fee_inr', 'consultation_fee_usd', 'is_active', 'display_order'];
    
    for (const field of fields) {
      if (req.body[field] !== undefined) {
        updates.push(`${field}=$${idx++}`);
        params.push(req.body[field]);
      }
    }

    if (updates.length === 0) return res.status(400).json({ error: 'No fields to update' });
    params.push(req.params.id);

    try {
      await db.query(`UPDATE vaidyas SET ${updates.join(', ')} WHERE id=$${idx}`, params);
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ═════════��═════════════════════════════════════════════════=
  // CONSULTATION SLOTS
  // ═══════════════════════════════════════════════════════════=

  // Get available slots for a vaidya
  router.get('/slots/available', authenticate, async (req, res) => {
    const { vaidya_id, date } = req.query;
    
    if (!vaidya_id || !date) {
      return res.status(400).json({ error: 'vaidya_id and date are required' });
    }

    const dayOfWeek = new Date(date).getDay();

    if (!db) {
      return res.json([
        { id: 's1', start_time: '09:00', end_time: '09:30', available: true },
        { id: 's2', start_time: '09:30', end_time: '10:00', available: false },
        { id: 's3', start_time: '10:00', end_time: '10:30', available: true }
      ]);
    }

    try {
      // Get slots for this day of week
      const slotResult = await db.query(
        `SELECT * FROM consultation_slots 
         WHERE vaidya_id = $1 AND day_of_week = $2 AND is_active = TRUE`,
        [vaidya_id, dayOfWeek]
      );

      if (slotResult.rows.length === 0) {
        return res.json({ slots: [], message: 'No slots configured for this day' });
      }

      // Get already booked slots for the date
      const dateStart = new Date(date);
      dateStart.setHours(0, 0, 0, 0);
      const dateEnd = new Date(date);
      dateEnd.setHours(23, 59, 59, 999);

      const bookedResult = await db.query(
        `SELECT scheduled_at FROM consultation_bookings 
         WHERE vaidya_id = $1 AND scheduled_at >= $2 AND scheduled_at <= $3 AND status != 'cancelled'`,
        [vaidya_id, dateStart, dateEnd]
      );

      const bookedTimes = bookedResult.rows.map(b => 
        new Date(b.scheduled_at).toTimeString().substring(0, 5)
      );

      // Generate time slots
      const baseSlot = slotResult.rows[0];
      const slots = [];
      let currentTime = baseSlot.start_time;
      
      while (currentTime < baseSlot.end_time) {
        const endTime = addMinutes(currentTime, baseSlot.slot_duration_minutes || 30);
        slots.push({
          start_time: currentTime,
          end_time: endTime,
          available: !bookedTimes.includes(currentTime)
        });
        currentTime = endTime;
      }

      res.json({ date, vaidya_id, slots });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Add consultation slots for a vaidya
  router.post('/slots', authenticate, authorise('consultations:write'), async (req, res) => {
    const { vaidya_id, day_of_week, start_time, end_time, slot_duration_minutes } = req.body;
    
    if (!vaidya_id || day_of_week === undefined || !start_time || !end_time) {
      return res.status(400).json({ error: 'vaidya_id, day_of_week, start_time, and end_time are required' });
    }
    if (!db) return res.json({ success: true, id: 'mock-slot' });

    try {
      const result = await db.query(
        `INSERT INTO consultation_slots (vaidya_id, day_of_week, start_time, end_time, slot_duration_minutes)
         VALUES ($1,$2,$3,$4,$5) RETURNING id`,
        [vaidya_id, day_of_week, start_time, end_time, slot_duration_minutes || 30]
      );
      res.json({ success: true, id: result.rows[0].id });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ═══════════════════════════════════════════════════════════=
  // CONSULTATION BOOKINGS
  // ═══════════════════════════════════════════════════════════=

  // List consultations with filters
  router.get('/', authenticate, authorise('consultations:read'), async (req, res) => {
    const { vaidya_id, status, from_date, to_date, patient_id } = req.query;
    
    if (!db) return res.json([]);

    let query = `
      SELECT cb.*, v.name as vaidya_name, v.role as vaidya_role,
             p.name as patient_name, p.email as patient_email, p.phone as patient_phone
      FROM consultation_bookings cb
      LEFT JOIN vaidyas v ON cb.vaidya_id = v.id
      LEFT JOIN patients p ON cb.patient_id = p.id
      WHERE 1=1
    `;
    const params = [];
    let idx = 1;

    if (vaidya_id) { query += ` AND cb.vaidya_id = $${idx++}`; params.push(vaidya_id); }
    if (status) { query += ` AND cb.status = $${idx++}`; params.push(status); }
    if (patient_id) { query += ` AND cb.patient_id = $${idx++}`; params.push(patient_id); }
    if (from_date) { query += ` AND cb.scheduled_at >= $${idx++}`; params.push(from_date); }
    if (to_date) { query += ` AND cb.scheduled_at <= $${idx++}`; params.push(to_date); }

    query += ' ORDER BY cb.scheduled_at DESC';

    try {
      const result = await db.query(query, params);
      res.json(result.rows);
    } catch (err) {
      res.status(500).json({ error: err.country });
    }
  });

  // Get single consultation
  router.get('/:id', authenticate, authorise('consultations:read'), async (req, res) => {
    if (!db) return res.json({});
    try {
      const result = await db.query(
        `SELECT cb.*, v.name as vaidya_name, v.role as vaidya_role,
                p.name as patient_name, p.email as patient_email
         FROM consultation_bookings cb
         LEFT JOIN vaidyas v ON cb.vaidya_id = v.id
         LEFT JOIN patients p ON cb.patient_id = p.id
         WHERE cb.id = $1`,
        [req.params.id]
      );
      if (result.rows.length === 0) return res.status(404).json({ error: 'Consultation not found' });
      res.json(result.rows[0]);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Create/book consultation
  router.post('/', authenticate, authorise('consultations:write'), async (req, res) => {
    const { case_id, patient_id, vaidya_id, scheduled_at, duration_minutes, platform, patient_country } = req.body;
    
    if (!case_id || !patient_id || !vaidya_id || !scheduled_at) {
      return res.status(400).json({ error: 'case_id, patient_id, vaidya_id, and scheduled_at are required' });
    }

    if (!db) return res.json({ success: true, id: 'mock-consult' });

    try {
      // Get vaidya fee
      const vaidyaResult = await db.query('SELECT * FROM vaidyas WHERE id = $1', [vaidya_id]);
      if (vaidyaResult.rows.length === 0) {
        return res.status(400).json({ error: 'Vaidya not found' });
      }
      
      const vaidya = vaidyaResult.rows[0];
      const fee = patient_country && patient_country !== 'India' 
        ? vaidya.consultation_fee_usd 
        : vaidya.consultation_fee_inr;
      const currency = patient_country && patient_country !== 'India' ? 'USD' : 'INR';

      // Check slot availability
      const scheduledDate = new Date(scheduled_at);
      const existing = await db.query(
        `SELECT id FROM consultation_bookings 
         WHERE vaidya_id = $1 AND scheduled_at = $2 AND status != 'cancelled'`,
        [vaidya_id, scheduled_at]
      );

      if (existing.rows.length > 0) {
        return res.status(400).json({ error: 'This slot is already booked' });
      }

      const result = await db.query(
        `INSERT INTO consultation_bookings (case_id, patient_id, vaidya_id, scheduled_at, duration_minutes, platform, fee_amount, fee_currency)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [case_id, patient_id, vaidya_id, scheduled_at, duration_minutes || 30, platform || 'zoom', fee, currency]
      );

      // Update case status
      await db.query(
        "UPDATE cases SET status='consultation_scheduled', updated_at=NOW() WHERE id=$1",
        [case_id]
      );

      res.json({ 
        success: true, 
        id: result.rows[0].id,
        fee_amount: fee,
        fee_currency: currency
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Update consultation status
  router.patch('/:id', authenticate, authorise('consultations:write'), async (req, res) => {
    const { status, fee_collected, meeting_link, notes } = req.body;
    
    if (!db) return res.json({ success: true });

    const updates = [], params = [];
    let idx = 1;
    const fields = ['status', 'fee_collected', 'meeting_link', 'notes'];

    for (const field of fields) {
      if (req.body[field] !== undefined) {
        updates.push(`${field}=$${idx++}`);
        params.push(req.body[field]);
      }
    }

    if (updates.length === 0) return res.status(400).json({ error: 'No fields to update' });
    updates.push('updated_at=NOW()');
    params.push(req.params.id);

    try {
      await db.query(`UPDATE consultation_bookings SET ${updates.join(', ')} WHERE id=$${idx}`, params);

      // If completed, update case status
      if (status === 'completed') {
        const consult = await db.query('SELECT case_id FROM consultation_bookings WHERE id = $1', [req.params.id]);
        if (consult.rows.length > 0) {
          await db.query(
            "UPDATE cases SET status='consultation_completed', updated_at=NOW() WHERE id=$1",
            [consult.rows[0].case_id]
          );
        }
      }

      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Cancel consultation
  router.post('/:id/cancel', authenticate, authorise('consultations:write'), async (req, res) => {
    if (!db) return res.json({ success: true });
    try {
      await db.query(
        "UPDATE consultation_bookings SET status='cancelled', updated_at=NOW() WHERE id=$1",
        [req.params.id]
      );
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ═══════════════════════════════════════════════════════════=
  // PATIENT VIEW: AVAILABLE SLOTS & BOOK
  // ═══════════════════════════════════════════════════════════=

  // Get all available slots for a vaidya (for patient booking page)
  router.get('/book/available', authenticate, async (req, res) => {
    const { vaidya_id, date } = req.query;
    
    if (!vaidya_id || !date) {
      return res.status(400).json({ error: 'vaidya_id and date are required' });
    }

    // Delegate to slots endpoint
    return require('./routes/consultations')(db).getSlotsAvailable(req, res);
  });

  // Seed default vaidyas
  router.post('/seed', authenticate, authorise('admin'), async (req, res) => {
    if (!db) return res.json({ success: true, message: 'Mock mode' });

    const defaultVaidyas = [
      { name: 'Dr. M. Ramkumar Kutty', role: 'medical_director', consultation_fee_inr: 1000, consultation_fee_usd: 95 },
      { name: 'Dr. Sanjeev S. Nair', role: 'medical_officer', consultation_fee_inr: 500, consultation_fee_usd: 60 },
      { name: 'Dr. R. Meera', role: 'medical_officer', consultation_fee_inr: 500, consultation_fee_usd: 60 }
    ];

    try {
      for (const v of defaultVaidyas) {
        await db.query(
          `INSERT INTO vaidyas (name, role, consultation_fee_inr, consultation_fee_usd)
           VALUES ($1,$2,$3,$4)
           ON CONFLICT DO NOTHING`,
          [v.name, v.role, v.consultation_fee_inr, v.consultation_fee_usd]
        );
      }
      res.json({ success: true, message: 'Vaidyas seeded successfully' });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  return router;
};

// Helper function
function addMinutes(timeStr, minutes) {
  const [hours, mins] = timeStr.split(':').map(Number);
  const totalMins = hours * 60 + mins + minutes;
  const newHours = Math.floor(totalMins / 60);
  const newMins = totalMins % 60;
  return `${String(newHours).padStart(2, '0')}:${String(newMins).padStart(2, '0')}`;
}