/**
 * AyuIQ — Agent/Group Leader Management Routes
 */

const express = require('express');
const router = express.Router();
const { authenticate, authorise } = require('../middleware/auth');

module.exports = function (db) {

  // ═══════════════════════════════════════════════════════════=
  // AGENTS
  // ═══════════════════════════════════════════════════════════=

  // List all agents
  router.get('/', authenticate, authorise('agents:read'), async (req, res) => {
    const { agent_type, country, search, is_active } = req.query;
    
    if (!db) return res.json([]);

    let query = 'SELECT * FROM agents WHERE 1=1';
    const params = [];
    let idx = 1;

    if (agent_type) { query += ` AND agent_type = $${idx++}`; params.push(agent_type); }
    if (country) { query += ` AND country = $${idx++}`; params.push(country); }
    if (is_active !== undefined) { query += ` AND is_active = $${idx++}`; params.push(is_active === 'true'); }
    if (search) {
      query += ` AND (agent_name ILIKE $${idx} OR email ILIKE $${idx})`;
      params.push(`%${search}%`);
    }

    query += ' ORDER BY agent_name ASC';

    try {
      const result = await db.query(query, params);
      res.json(result.rows);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Get single agent
  router.get('/:id', authenticate, authorise('agents:read'), async (req, res) => {
    if (!db) return res.json({});
    try {
      const result = await db.query('SELECT * FROM agents WHERE id = $1', [req.params.id]);
      if (result.rows.length === 0) return res.status(404).json({ error: 'Agent not found' });
      res.json(result.rows[0]);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Create agent
  router.post('/', authenticate, authorise('agents:write'), async (req, res) => {
    const { agent_name, agent_type, email, phone, country, commission_percent, notes } = req.body;
    
    if (!agent_name) return res.status(400).json({ error: 'agent_name is required' });
    if (!db) return res.json({ success: true, id: 'mock-agent' });

    try {
      const result = await db.query(
        `INSERT INTO agents (agent_name, agent_type, email, phone, country, commission_percent, notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        [agent_name, agent_type || 'individual', email, phone, country, commission_percent || 0, notes]
      );
      res.json({ success: true, id: result.rows[0].id });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Update agent
  router.patch('/:id', authenticate, authorise('agents:write'), async (req, res) => {
    const { agent_name, agent_type, email, phone, country, commission_percent, is_active, notes } = req.body;
    
    if (!db) return res.json({ success: true });

    const updates = [], params = [];
    let idx = 1;
    const fields = ['agent_name', 'agent_type', 'email', 'phone', 'country', 'commission_percent', 'is_active', 'notes'];

    for (const field of fields) {
      if (req.body[field] !== undefined) {
        updates.push(`${field}=$${idx++}`);
        params.push(req.body[field]);
      }
    }

    if (updates.length === 0) return res.status(400).json({ error: 'No fields to update' });
    params.push(req.params.id);

    try {
      await db.query(`UPDATE agents SET ${updates.join(', ')} WHERE id=$${idx}`, params);
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Delete agent (soft delete)
  router.delete('/:id', authenticate, authorise('agents:write'), async (req, res) => {
    if (!db) return res.json({ success: true });
    try {
      await db.query('UPDATE agents SET is_active=FALSE WHERE id=$1', [req.params.id]);
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ═══════════════════════════════════════════════════════════=
  // AGENT BOOKINGS & COMMISSIONS
  // ═══════════════════════════════════════════════════════════=

  // Get bookings from an agent
  router.get('/:id/bookings', authenticate, authorise('agents:read'), async (req, res) => {
    const { from_date, to_date } = req.query;
    
    if (!db) return res.json([]);

    let query = `
      SELECT ab.*, c.id as case_id, c.status as case_status,
             p.name as patient_name, c.health_condition
      FROM agent_bookings ab
      JOIN cases c ON ab.case_id = c.id
      JOIN patients p ON c.patient_id = p.id
      WHERE ab.agent_id = $1
    `;
    const params = [req.params.id];
    let idx = 2;

    if (from_date) { query += ` AND ab.created_at >= $${idx++}`; params.push(from_date); }
    if (to_date) { query += ` AND ab.created_at <= $${idx++}`; params.push(to_date); }

    query += ' ORDER BY ab.created_at DESC';

    try {
      const result = await db.query(query, params);
      res.json(result.rows);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Track booking to agent
  router.post('/track', authenticate, authorise('agents:write'), async (req, res) => {
    const { case_id, agent_id, commission_amount } = req.body;
    
    if (!case_id || !agent_id) {
      return res.status(400).json({ error: 'case_id and agent_id are required' });
    }
    if (!db) return res.json({ success: true, id: 'mock-agent-booking' });

    try {
      const result = await db.query(
        `INSERT INTO agent_bookings (case_id, agent_id, commission_amount)
         VALUES ($1,$2,$3) RETURNING id`,
        [case_id, agent_id, commission_amount || 0]
      );
      res.json({ success: true, id: result.rows[0].id });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ═══════════════════════════════════════════════════════════=
  // BULK OPERATIONS
  // ═══════════════════════════════════════════════════════════=

  // Seed default agents (from SOP)
  router.post('/seed', authenticate, authorise('admin'), async (req, res) => {
    if (!db) return res.json({ success: true, message: 'Mock mode' });

    const defaultAgents = [
      { agent_name: 'Sample Group Leader 1', agent_type: 'group_leader' },
      { agent_name: 'Sample Group Leader 2', agent_type: 'group_leader' },
      { agent_name: 'Sample Referral Partner 1', agent_type: 'individual' },
      { agent_name: 'Sample Referral Partner 2', agent_type: 'individual' },
      { agent_name: 'Sample Referral Partner 3', agent_type: 'individual' },
      { agent_name: 'Sample Group Leader 3', agent_type: 'group_leader' },
      { agent_name: "Sample Referral Partner 4", agent_type: 'individual' },
      { agent_name: 'Sample Referral Partner 5', agent_type: 'individual' },
      { agent_name: 'Sample Referral Partner 6', agent_type: 'individual' },
      { agent_name: 'Sample Referral Partner 7', agent_type: 'individual' },
      { agent_name: 'Sample Referral Partner 8', agent_type: 'individual' },
      { agent_name: 'Sample Referral Partner 9', agent_type: 'individual' },
      { agent_name: 'Sample Referral Partner 10', agent_type: 'individual' },
      { agent_name: 'Sample Referral Partner 11', agent_type: 'individual' },
      { agent_name: 'Sample Travel Agent 1', agent_type: 'travel_agent' },
      { agent_name: 'Sample Referral Partner 12', agent_type: 'individual' },
      { agent_name: 'Sample Referral Partner 13', agent_type: 'individual' },
      { agent_name: 'Sample Travel Agent 2', agent_type: 'travel_agent' },
      { agent_name: 'Sample Travel Agent 3', agent_type: 'travel_agent' },
      { agent_name: 'Sample Referral Partner 14', agent_type: 'individual' },
      { agent_name: 'Sample Referral Partner 15', agent_type: 'individual' },
      { agent_name: 'Sample Referral Partner 16', agent_type: 'individual' },
      { agent_name: 'Sample Referral Partner 17', agent_type: 'individual' },
      { agent_name: 'Sample Referral Partner 18', agent_type: 'individual' },
      { agent_name: 'Sample Referral Partner 19', agent_type: 'individual' },
      { agent_name: 'Sample Referral Partner 20', agent_type: 'individual' },
      { agent_name: 'Sample Referral Partner 21', agent_type: 'individual' },
      { agent_name: 'Sample Referral Partner 22', agent_type: 'individual' },
      { agent_name: 'Sample Referral Partner 23', agent_type: 'individual' },
      { agent_name: 'Sample Referral Partner 24', agent_type: 'individual' }
    ];

    try {
      for (const agent of defaultAgents) {
        await db.query(
          `INSERT INTO agents (agent_name, agent_type)
           VALUES ($1, $2)
           ON CONFLICT DO NOTHING`,
          [agent.agent_name, agent.agent_type]
        );
      }
      res.json({ success: true, message: 'Agents seeded successfully' });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  return router;
};