/**
 * AyuIQ — Reports Routes
 * Occupancy, Patient Analytics, Consultations, and more
 */

const express = require('express');
const router = express.Router();
const { authenticate, authorise } = require('../middleware/auth');

module.exports = function (db) {

  // ═══════════════════════════════════════════════════════════=
  // OCCUPANCY INCOME CHART
  // ═══════════════════════════════════════════════════════════=

  router.get('/occupancy', authenticate, authorise('reports:read'), async (req, res) => {
    const { month, year, cluster } = req.query;
    
    if (!db) return res.json({ records: [], total_revenue: 0 });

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

    if (cluster) {
      dateFilter += ` AND o.cluster_name = $${idx++}`;
      params.push(cluster);
    }

    try {
      const r = await db.query(`
        SELECT o.room_number, o.cluster_name, p.name, p.country, o.check_in, o.check_out,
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
        record_count: r.rows.length
      });
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  // ═══════════════════════════════════════════════════════════=
  // PATIENT REPORTS
  // ═══════════════════════════════════════════════════════════=

  // IP Patients (Inpatients)
  router.get('/ip-patients', authenticate, authorise('reports:read'), async (req, res) => {
    const { from_date, to_date, cluster } = req.query;
    
    if (!db) return res.json([]);

    let query = `
      SELECT p.id, p.name, p.country, p.phone, p.email,
             c.id as case_id, c.status, c.health_condition,
             c.arrival_request_date, c.stay_duration_days,
             c.room_number
      FROM patients p
      JOIN cases c ON p.id = c.patient_id
      WHERE c.status IN ('treatment_stay', 'discharged', 'post_discharge_followup')
    `;
    const params = [];
    let idx = 1;

    if (from_date) { query += ` AND c.arrival_request_date >= $${idx++}`; params.push(from_date); }
    if (to_date) { query += ` AND c.arrival_request_date <= $${idx++}`; params.push(to_date); }
    if (cluster) { query += ` AND c.room_number LIKE $${idx}`; params.push(`${cluster}%`); }

    query += ' ORDER BY c.arrival_request_date DESC';

    try {
      const result = await db.query(query, params);
      res.json(result.rows);
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  // OP Patients (Outpatients)
  router.get('/op-patients', authenticate, authorise('reports:read'), async (req, res) => {
    const { from_date, to_date } = req.query;
    
    if (!db) return res.json([]);

    let query = `
      SELECT p.id, p.name, p.country, p.phone, p.email,
             c.id as case_id, c.health_condition, c.channel
      FROM patients p
      JOIN cases c ON p.id = c.patient_id
      WHERE c.status NOT IN ('treatment_stay', 'discharged', 'post_discharge_followup')
    `;
    const params = [];
    let idx = 1;

    if (from_date) { query += ` AND c.created_at >= $${idx++}`; params.push(from_date); }
    if (to_date) { query += ` AND c.created_at <= $${idx++}`; params.push(to_date); }

    query += ' ORDER BY c.created_at DESC';

    try {
      const result = await db.query(query, params);
      res.json(result.rows);
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  // Country-wise IP patients
  router.get('/country-wise', authenticate, authorise('reports:read'), async (req, res) => {
    const { from_date, to_date } = req.query;
    
    if (!db) return res.json([]);

    let query = `
      SELECT p.country, COUNT(*) as count, 
             SUM(CASE WHEN c.status IN ('treatment_stay', 'discharged') THEN 1 ELSE 0 END) as ip_count
      FROM patients p
      JOIN cases c ON p.id = c.patient_id
      WHERE 1=1
    `;
    const params = [];
    let idx = 1;

    if (from_date) { query += ` AND c.created_at >= $${idx++}`; params.push(from_date); }
    if (to_date) { query += ` AND c.created_at <= $${idx++}`; params.push(to_date); }

    query += ' GROUP BY p.country ORDER BY count DESC';

    try {
      const result = await db.query(query, params);
      res.json(result.rows);
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  // Vaidya-wise IP patients
  router.get('/vaidya-wise', authenticate, authorise('reports:read'), async (req, res) => {
    const { from_date, to_date } = req.query;
    
    if (!db) return res.json([]);

    let query = `
      SELECT v.name as vaidya_name, v.role,
             COUNT(*) as consultation_count,
             SUM(CASE WHEN cb.status = 'completed' THEN 1 ELSE 0 END) as completed_count
      FROM consultation_bookings cb
      JOIN vaidyas v ON cb.vaidya_id = v.id
      WHERE 1=1
    `;
    const params = [];
    let idx = 1;

    if (from_date) { query += ` AND cb.scheduled_at >= $${idx++}`; params.push(from_date); }
    if (to_date) { query += ` AND cb.scheduled_at <= $${idx++}`; params.push(to_date); }

    query += ' GROUP BY v.name, v.role ORDER BY consultation_count DESC';

    try {
      const result = await db.query(query, params);
      res.json(result.rows);
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  // Age-wise IP patients
  router.get('/age-wise', authenticate, authorise('reports:read'), async (req, res) => {
    if (!db) return res.json([]);

    try {
      const result = await db.query(`
        SELECT 
          CASE 
            WHEN p.age < 30 THEN 'Below 30'
            WHEN p.age BETWEEN 30 AND 40 THEN '30-40'
            WHEN p.age BETWEEN 41 AND 50 THEN '41-50'
            WHEN p.age BETWEEN 51 AND 60 THEN '51-60'
            WHEN p.age > 60 THEN 'Above 60'
            ELSE 'Unknown'
          END as age_group,
          COUNT(*) as count
        FROM patients p
        JOIN cases c ON p.id = c.patient_id
        WHERE c.status IN ('treatment_stay', 'discharged')
        GROUP BY age_group
        ORDER BY count DESC
      `);
      res.json(result.rows);
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  // Gender-wise IP patients
  router.get('/gender-wise', authenticate, authorise('reports:read'), async (req, res) => {
    if (!db) return res.json([]);

    try {
      const result = await db.query(`
        SELECT p.gender, COUNT(*) as count
        FROM patients p
        JOIN cases c ON p.id = c.patient_id
        WHERE c.status IN ('treatment_stay', 'discharged')
        GROUP BY p.gender
      `);
      res.json(result.rows);
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  // Disease-wise IP patients
  router.get('/disease-wise', authenticate, authorise('reports:read'), async (req, res) => {
    if (!db) return res.json([]);

    try {
      const result = await db.query(`
        SELECT c.health_condition, COUNT(*) as count
        FROM cases c
        WHERE c.status IN ('treatment_stay', 'discharged')
          AND c.health_condition IS NOT NULL
        GROUP BY c.health_condition
        ORDER BY count DESC
        LIMIT 20
      `);
      res.json(result.rows);
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  // VIP Patients
  router.get('/vip-patients', authenticate, authorise('reports:read'), async (req, res) => {
    if (!db) return res.json([]);

    try {
      const result = await db.query(`
        SELECT p.name, p.country, p.phone, p.email,
               c.room_number, c.arrival_request_date, c.health_condition
        FROM patients p
        JOIN cases c ON p.id = c.patient_id
        WHERE c.priority = 'HIGH' OR c.persona = 'VVIP'
        ORDER BY c.arrival_request_date DESC
      `);
      res.json(result.rows);
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  // Repeat patients
  router.get('/repeat-patients', authenticate, authorise('reports:read'), async (req, res) => {
    if (!db) return res.json([]);

    try {
      const result = await db.query(`
        SELECT p.id, p.name, p.email, p.phone, p.country,
               COUNT(*) as visit_count,
               MAX(c.created_at) as last_visit
        FROM patients p
        JOIN cases c ON p.id = c.patient_id
        WHERE c.status IN ('discharged', 'post_discharge_followup')
        GROUP BY p.id, p.name, p.email, p.phone, p.country
        HAVING COUNT(*) > 1
        ORDER BY visit_count DESC
      `);
      res.json(result.rows);
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  // Month-wise/Year-wise patients
  router.get('/time-series', authenticate, authorise('reports:read'), async (req, res) => {
    const { period = 'month' } = req.query;
    
    if (!db) return res.json([]);

    const groupBy = period === 'year' ? 'EXTRACT(YEAR FROM c.created_at)' : 'TO_CHAR(c.created_at, \'YYYY-MM\')';

    try {
      const result = await db.query(`
        SELECT ${groupBy} as period, COUNT(*) as total_inquiries,
               SUM(CASE WHEN c.status IN ('treatment_stay', 'discharged') THEN 1 ELSE 0 END) as admissions
        FROM cases c
        GROUP BY ${groupBy}
        ORDER BY period DESC
        LIMIT 24
      `);
      res.json(result.rows);
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  // Cluster-wise patients
  router.get('/cluster-wise', authenticate, authorise('reports:read'), async (req, res) => {
    if (!db) return res.json([]);

    try {
      const result = await db.query(`
        SELECT c.room_number as cluster_name, COUNT(*) as count,
               SUM(c.stay_duration_days) as total_days,
               SUM(c.rate_per_day * c.stay_duration_days) as revenue
        FROM cases c
        WHERE c.status IN ('treatment_stay', 'discharged')
          AND c.room_number IS NOT NULL
        GROUP BY c.room_number
        ORDER BY count DESC
      `);
      res.json(result.rows);
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  // ════��═��════════════════════════════════════════════════════=
  // ONLINE CONSULTATIONS
  // ═══════════════════════════════════════════════════════════=

  router.get('/consultations', authenticate, authorise('reports:read'), async (req, res) => {
    const { status, from_date, to_date, vaidya_id } = req.query;
    
    if (!db) return res.json([]);

    let query = `
      SELECT cb.*, v.name as vaidya_name, p.name as patient_name, p.country
      FROM consultation_bookings cb
      JOIN vaidyas v ON cb.vaidya_id = v.id
      JOIN patients p ON cb.patient_id = p.id
      WHERE 1=1
    `;
    const params = [];
    let idx = 1;

    if (status) { query += ` AND cb.status = $${idx++}`; params.push(status); }
    if (vaidya_id) { query += ` AND cb.vaidya_id = $${idx++}`; params.push(vaidya_id); }
    if (from_date) { query += ` AND cb.scheduled_at >= $${idx++}`; params.push(from_date); }
    if (to_date) { query += ` AND cb.scheduled_at <= $${idx++}`; params.push(to_date); }

    query += ' ORDER BY cb.scheduled_at DESC';

    try {
      const result = await db.query(query, params);
      res.json(result.rows);
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  // ═══════════════════════════════════════════════════════════=
  // TRACKER SHEET (Patient Conversion)
  // ═══════════════════════════════════════════════════════════=

  router.get('/tracker', authenticate, authorise('reports:read'), async (req, res) => {
    const { from_date, to_date } = req.query;
    
    if (!db) return res.json([]);

    let query = `
      SELECT c.id as case_id, c.status, c.health_condition, c.priority, c.persona,
             c.channel, c.source, c.created_at, c.updated_at,
             p.name, p.country, p.email, p.phone,
             (SELECT COUNT(*) FROM messages m WHERE m.case_id = c.id) as message_count,
             (SELECT MAX(m.sent_at) FROM messages m WHERE m.case_id = c.id) as last_message_at
      FROM cases c
      JOIN patients p ON c.patient_id = p.id
      WHERE c.status NOT IN ('closed')
    `;
    const params = [];
    let idx = 1;

    if (from_date) { query += ` AND c.created_at >= $${idx++}`; params.push(from_date); }
    if (to_date) { query += ` AND c.created_at <= $${idx++}`; params.push(to_date); }

    query += ' ORDER BY c.created_at DESC';

    try {
      const result = await db.query(query, params);
      res.json(result.rows);
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  // ═══════════════════════════════════════════════════════════=
  // DAILY SUMMARY
  // ═══════════════════════════════════════════════════════════=

  router.get('/daily-summary', authenticate, authorise('reports:read'), async (req, res) => {
    if (!db) return res.json({
      new_inquiries: 0, consultations: 0, admissions: 0, discharges: 0
    });

    const today = new Date().toISOString().split('T')[0];

    try {
      const [newInquiries, consultations, admissions, discharges] = await Promise.all([
        db.query(`SELECT COUNT(*) as count FROM cases WHERE DATE(created_at) = $1 AND status = 'new_inquiry'`, [today]),
        db.query(`SELECT COUNT(*) as count FROM consultation_bookings WHERE DATE(scheduled_at) = $1 AND status = 'scheduled'`, [today]),
        db.query(`SELECT COUNT(*) as count FROM cases WHERE DATE(arrival_request_date) = $1 AND status = 'patient_arrived'`, [today]),
        db.query(`SELECT COUNT(*) as count FROM cases WHERE DATE(updated_at) = $1 AND status = 'discharged'`, [today])
      ]);

      res.json({
        date: today,
        new_inquiries: parseInt(newInquiries.rows[0].count),
        consultations_scheduled: parseInt(consultations.rows[0].count),
        admissions: parseInt(admissions.rows[0].count),
        discharges: parseInt(discharges.rows[0].count)
      });
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  // ═══════════════════════════════════════════════════════════=
  // EXPORT TO EXCEL (placeholder)
  // ═══════════════════════════════════════════════════════════=

  router.get('/export', authenticate, authorise('reports:read'), async (req, res) => {
    const { report_type, format = 'json', ...filters } = req.query;
    
    // Delegate to specific report
    const reportEndpoints = {
      'occupancy': '/api/v1/reports/occupancy',
      'ip-patients': '/api/v1/reports/ip-patients',
      'country-wise': '/api/v1/reports/country-wise',
      'tracker': '/api/v1/reports/tracker'
    };

    // TODO: Implement actual Excel export
    res.json({
      message: 'Excel export not yet implemented',
      report_type,
      format,
      filters
    });
  });

  return router;
};