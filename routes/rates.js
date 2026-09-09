/**
 * AyuIQ — Rate Master Routes
 * CRUD for rate masters (rooms, treatments, laundry, wifi, taxi, lab, incidentals)
 */

const express = require('express');
const router = express.Router();
const { authenticate, authorise } = require('../middleware/auth');

module.exports = function (db) {

  // ═══════════════════════════════════════════════════════════=
  // RATE MASTERS
  // ═══════════════════════════════════════════════════════════=

  // List all rates with filters
  router.get('/', authenticate, authorise('rates:read'), async (req, res) => {
    const { category, is_active, search } = req.query;
    
    if (!db) return res.json([]);

    let query = 'SELECT * FROM rate_masters WHERE 1=1';
    const params = [];
    let idx = 1;

    if (category) { query += ` AND category = $${idx++}`; params.push(category); }
    if (is_active !== undefined) { query += ` AND is_active = $${idx++}`; params.push(is_active === 'true'); }
    if (search) {
      query += ` AND (item_name ILIKE $${idx} OR description ILIKE $${idx})`;
      params.push(`%${search}%`);
    }

    query += ' ORDER BY category, item_name ASC';

    try {
      const result = await db.query(query, params);
      res.json(result.rows);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Get single rate
  router.get('/:id', authenticate, authorise('rates:read'), async (req, res) => {
    if (!db) return res.json({});
    try {
      const result = await db.query('SELECT * FROM rate_masters WHERE id = $1', [req.params.id]);
      if (result.rows.length === 0) return res.status(404).json({ error: 'Rate not found' });
      res.json(result.rows[0]);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Create rate
  router.post('/', authenticate, authorise('rates:write'), async (req, res) => {
    const {
      category, item_name, description, rate_inr, rate_usd,
      currency, unit, effective_from, effective_to
    } = req.body;

    if (!category || !item_name || !rate_inr) {
      return res.status(400).json({ error: 'category, item_name, and rate_inr are required' });
    }

    if (!db) return res.json({ success: true, id: 'mock-rate' });

    try {
      const result = await db.query(
        `INSERT INTO rate_masters (category, item_name, description, rate_inr, rate_usd, currency, unit, effective_from, effective_to)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [category, item_name, description, rate_inr, rate_usd || 0, currency || 'INR', unit, effective_from, effective_to]
      );
      res.json({ success: true, id: result.rows[0].id });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Update rate
  router.patch('/:id', authenticate, authorise('rates:write'), async (req, res) => {
    const { item_name, description, rate_inr, rate_usd, currency, unit, is_active, effective_from, effective_to } = req.body;

    if (!db) return res.json({ success: true });

    const updates = [], params = [];
    let idx = 1;
    const fields = ['item_name', 'description', 'rate_inr', 'rate_usd', 'currency', 'unit', 'is_active', 'effective_from', 'effective_to'];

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
      await db.query(`UPDATE rate_masters SET ${updates.join(', ')} WHERE id=$${idx}`, params);
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Delete rate (soft delete)
  router.delete('/:id', authenticate, authorise('rates:write'), async (req, res) => {
    if (!db) return res.json({ success: true });
    try {
      await db.query('UPDATE rate_masters SET is_active=FALSE WHERE id=$1', [req.params.id]);
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ═══════════════════════════════════════════════════════════=
  // RATE CATEGORIES
  // ═══════════════════════════════════════════════════════════=

  // Get all categories
  router.get('/categories/list', authenticate, async (req, res) => {
    if (!db) return res.json([
      { category: 'rooms', label: 'Rooms' },
      { category: 'treatments', label: 'Treatments' },
      { category: 'laundry', label: 'Laundry' },
      { category: 'wifi', label: 'Wi-Fi' },
      { category: 'taxi', label: 'Taxi' },
      { category: 'lab', label: 'Lab Tests' },
      { category: 'incidental', label: 'Incidental Expenses' }
    ]);

    try {
      const result = await db.query(`
        SELECT DISTINCT category, 
         COUNT(*) OVER (PARTITION BY category) as count
        FROM rate_masters 
        WHERE is_active = TRUE
        ORDER BY category
      `);
      res.json(result.rows);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ═══════════════════════════════════════════════════════════=
  // PATIENT BILLING
  // ═══════════════════════════════════════════════════════════=

  // Calculate patient bill
  router.post('/calculate', authenticate, authorise('rates:read'), async (req, res) => {
    const { case_id, room_id, check_in, check_out, treatments, patient_country } = req.body;
    
    if (!case_id || !check_in || !check_out) {
      return res.status(400).json({ error: 'case_id, check_in, and check_out are required' });
    }

    if (!db) {
      return res.json({
        room_charge: 2500,
        treatment_charge: 0,
        total: 2500,
        currency: patient_country === 'India' ? 'INR' : 'USD'
      });
    }

    try {
      // Get room rate
      let roomRate = 0;
      if (room_id) {
        const roomResult = await db.query('SELECT rate_inr, rate_usd FROM rooms WHERE id = $1', [room_id]);
        if (roomResult.rows.length > 0) {
          roomRate = patient_country === 'India' ? roomResult.rows[0].rate_inr : roomResult.rows[0].rate_usd;
        }
      }

      // Calculate days
      const days = Math.ceil((new Date(check_out) - new Date(check_in)) / (1000 * 60 * 60 * 24));
      
      // Get treatment rates
      let treatmentTotal = 0;
      if (treatments && treatments.length > 0) {
        for (const t of treatments) {
          const rateResult = await db.query(
            'SELECT rate_inr, rate_usd FROM rate_masters WHERE id = $1 AND is_active = TRUE',
            [t.rate_id]
          );
          if (rateResult.rows.length > 0) {
            const rate = patient_country === 'India' ? rateResult.rows[0].rate_inr : rateResult.rows[0].rate_usd;
            treatmentTotal += rate * (t.quantity || 1);
          }
        }
      }

      const roomCharge = roomRate * days;
      const total = roomCharge + treatmentTotal;

      res.json({
        check_in,
        check_out,
        days,
        room_rate: roomRate,
        room_charge: roomCharge,
        treatment_charge: treatmentTotal,
        total,
        currency: patient_country === 'India' ? 'INR' : 'USD'
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ═══════════════════════════════════════════════════════════=
  // BULK OPERATIONS
  // ═══════════════════════════════════════════════════════════=

  // Seed default rates
  router.post('/seed', authenticate, authorise('admin'), async (req, res) => {
    if (!db) return res.json({ success: true, message: 'Mock mode' });

    const defaultRates = [
      // Rooms
      { category: 'rooms', item_name: 'Standard Room (Cluster 1-3)', rate_inr: 2500, unit: 'per_day' },
      { category: 'rooms', item_name: 'Standard Room (Cluster 4-6)', rate_inr: 2000, unit: 'per_day' },
      { category: 'rooms', item_name: 'Ekanta Master Bedroom', rate_inr: 5000, unit: 'per_day' },
      { category: 'rooms', item_name: 'Ekanta Guest Bedroom', rate_inr: 3500, unit: 'per_day' },
      { category: 'rooms', item_name: 'Nivrittigrama Home', rate_inr: 8000, unit: 'per_day' },
      { category: 'rooms', item_name: 'Balagrama Room', rate_inr: 1500, unit: 'per_day' },
      
      // Treatments
      { category: 'treatments', item_name: 'Panchakarma Full', rate_inr: 3500, unit: 'per_session' },
      { category: 'treatments', item_name: 'Abhyanga', rate_inr: 1200, unit: 'per_session' },
      { category: 'treatments', item_name: 'Shirodhara', rate_inr: 1500, unit: 'per_session' },
      { category: 'treatments', item_name: 'Kati Basti', rate_inr: 800, unit: 'per_session' },
      { category: 'treatments', item_name: 'Greeva Basti', rate_inr: 800, unit: 'per_session' },
      
      // Laundry
      { category: 'laundry', item_name: 'Laundry Service', rate_inr: 150, unit: 'per_kg' },
      
      // Wi-Fi
      { category: 'wifi', item_name: 'Wi-Fi Daily', rate_inr: 200, unit: 'per_day' },
      { category: 'wifi', item_name: 'Wi-Fi Weekly', rate_inr: 1000, unit: 'per_week' },
      
      // Taxi
      { category: 'taxi', item_name: 'Airport Pickup', rate_inr: 1500, unit: 'per_trip' },
      { category: 'taxi', item_name: 'Airport Drop', rate_inr: 1500, unit: 'per_trip' },
      { category: 'taxi', item_name: 'City Tour', rate_inr: 3000, unit: 'per_trip' },
      
      // Lab Tests
      { category: 'lab', item_name: 'Blood Test Basic', rate_inr: 500, unit: 'per_test' },
      { category: 'lab', item_name: 'Blood Test Complete', rate_inr: 1500, unit: 'per_test' },
      { category: 'lab', item_name: 'Urine Test', rate_inr: 300, unit: 'per_test' },
      
      // Incidentals
      { category: 'incidental', item_name: 'Extra Linen', rate_inr: 100, unit: 'per_item' },
      { category: 'incidental', item_name: 'Extra Towel', rate_inr: 50, unit: 'per_item' }
    ];

    try {
      const result = await db.query(`
        INSERT INTO rate_masters (category, item_name, rate_inr, rate_usd, unit)
         VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT DO NOTHING
        `,
        [rate.category, rate.item_name, rate.rate_inr, Math.round(rate.rate_inr / 83), rate.unit]
      );
      res.json({ success: true, id: result.rows[0]?.id });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  return router;
};