/**
 * AyuIQ — Room Management Routes
 * CRUD for rooms, clusters, preferences, and availability
 */

const express = require('express');
const router = express.Router();
const { authenticate, authorise } = require('../middleware/auth');

module.exports = function (db) {

  // ═══════════════════════════════════════════════════════════=
  // ROOM CLUSTERS
  // ═══════════════════════════════════════════════════════════=

  // List all clusters
  router.get('/clusters', authenticate, authorise('rooms:read'), async (req, res) => {
    if (!db) return res.json([]);
    try {
      const result = await db.query(
        `SELECT rc.*, 
         (SELECT COUNT(*) FROM rooms WHERE cluster_id = rc.id AND is_active = TRUE) as room_count
         FROM room_clusters rc
         ORDER BY rc.display_order ASC`
      );
      res.json(result.rows);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Create cluster
  router.post('/clusters', authenticate, authorise('rooms:write'), async (req, res) => {
    const { name, description, floor, total_rooms, display_order } = req.body;
    if (!name) return res.status(400).json({ error: 'name is required' });
    if (!db) return res.json({ success: true, id: 'mock-cluster' });

    try {
      const result = await db.query(
        `INSERT INTO room_clusters (name, description, floor, total_rooms, display_order)
         VALUES ($1,$2,$3,$4,$5) RETURNING id`,
        [name, description, floor, total_rooms || 0, display_order || 0]
      );
      res.json({ success: true, id: result.rows[0].id });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Update cluster
  router.patch('/clusters/:id', authenticate, authorise('rooms:write'), async (req, res) => {
    const { name, description, floor, total_rooms, is_active, display_order } = req.body;
    if (!db) return res.json({ success: true });

    const updates = [], params = [];
    let idx = 1;
    if (name) { updates.push(`name=$${idx++}`); params.push(name); }
    if (description !== undefined) { updates.push(`description=$${idx++}`); params.push(description); }
    if (floor) { updates.push(`floor=$${idx++}`); params.push(floor); }
    if (total_rooms) { updates.push(`total_rooms=$${idx++}`); params.push(total_rooms); }
    if (is_active !== undefined) { updates.push(`is_active=$${idx++}`); params.push(is_active); }
    if (display_order) { updates.push(`display_order=$${idx++}`); params.push(display_order); }

    if (updates.length === 0) return res.status(400).json({ error: 'No fields to update' });
    params.push(req.params.id);

    try {
      await db.query(`UPDATE room_clusters SET ${updates.join(', ')} WHERE id=$${idx}`, params);
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ═══════════════════════════════════════════════════════════=
  // ROOMS
  // ═══════════════════════════════════════════════════════════=

  // List all rooms with filters
  router.get('/', authenticate, authorise('rooms:read'), async (req, res) => {
    const { cluster_id, status, room_level, facing, is_special, floor, search } = req.query;
    
    if (!db) return res.json([]);

    let query = `
      SELECT r.*, rc.name as cluster_name
      FROM rooms r
      LEFT JOIN room_clusters rc ON r.cluster_id = rc.id
      WHERE r.is_active = TRUE
    `;
    const params = [];
    let idx = 1;

    if (cluster_id) { query += ` AND r.cluster_id = $${idx++}`; params.push(cluster_id); }
    if (status) { query += ` AND r.status = $${idx++}`; params.push(status); }
    if (room_level) { query += ` AND r.room_level = $${idx++}`; params.push(room_level); }
    if (facing) { query += ` AND r.room_facing = $${idx++}`; params.push(facing); }
    if (is_special !== undefined) { query += ` AND r.is_special = $${idx++}`; params.push(is_special === 'true'); }
    if (floor) { query += ` AND r.floor = $${idx++}`; params.push(parseInt(floor)); }
    if (search) {
      query += ` AND (r.room_number ILIKE $${idx} OR r.cluster_name ILIKE $${idx})`;
      params.push(`%${search}%`);
    }

    query += ' ORDER BY r.room_number ASC';

    try {
      const result = await db.query(query, params);
      res.json(result.rows);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Get single room
  router.get('/:id', authenticate, authorise('rooms:read'), async (req, res) => {
    if (!db) return res.json({});
    try {
      const result = await db.query(
        `SELECT r.*, rc.name as cluster_name 
         FROM rooms r 
         LEFT JOIN room_clusters rc ON r.cluster_id = rc.id 
         WHERE r.id = $1`,
        [req.params.id]
      );
      if (result.rows.length === 0) return res.status(404).json({ error: 'Room not found' });
      res.json(result.rows[0]);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Create room
  router.post('/', authenticate, authorise('rooms:write'), async (req, res) => {
    const {
      room_number, cluster_id, cluster_name, room_type, room_level, room_facing,
      floor, max_guests, amenities, rate_inr, rate_usd, is_special, notes
    } = req.body;

    if (!room_number) return res.status(400).json({ error: 'room_number is required' });
    if (!db) return res.json({ success: true, id: 'mock-room' });

    try {
      const result = await db.query(
        `INSERT INTO rooms (room_number, cluster_id, cluster_name, room_type, room_level, 
         room_facing, floor, max_guests, amenities, rate_inr, rate_usd, is_special, notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
        [room_number, cluster_id, cluster_name, room_type || 'standard', room_level, 
         room_facing, floor, max_guests || 2, JSON.stringify(amenities || []), 
         rate_inr || 0, rate_usd || 0, is_special || false, notes]
      );
      res.json({ success: true, id: result.rows[0].id });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Update room
  router.patch('/:id', authenticate, authorise('rooms:write'), async (req, res) => {
    const {
      cluster_id, cluster_name, room_type, room_level, room_facing,
      floor, max_guests, amenities, rate_inr, rate_usd, status,
      is_special, is_active, notes
    } = req.body;

    if (!db) return res.json({ success: true });

    const updates = [], params = [];
    let idx = 1;
    const fields = [
      'cluster_id', 'cluster_name', 'room_type', 'room_level', 'room_facing',
      'floor', 'max_guests', 'rate_inr', 'rate_usd', 'status', 'is_special', 'is_active', 'notes'
    ];

    for (const field of fields) {
      if (req.body[field] !== undefined) {
        updates.push(`${field}=$${idx++}`);
        params.push(req.body[field]);
      }
    }

    if (amenities) {
      updates.push(`amenities=$${idx++}`);
      params.push(JSON.stringify(amenities));
    }

    if (updates.length === 0) return res.status(400).json({ error: 'No fields to update' });
    updates.push('updated_at=NOW()');
    params.push(req.params.id);

    try {
      await db.query(`UPDATE rooms SET ${updates.join(', ')} WHERE id=$${idx}`, params);
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Delete room (soft delete)
  router.delete('/:id', authenticate, authorise('rooms:write'), async (req, res) => {
    if (!db) return res.json({ success: true });
    try {
      await db.query('UPDATE rooms SET is_active=FALSE WHERE id=$1', [req.params.id]);
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ═══════════════════════════════════════════════════════════=
  // ROOM AVAILABILITY
  // ═══════════════════════════════════════════════════════════=

  // Check availability for date range
  router.get('/availability/check', authenticate, authorise('rooms:read'), async (req, res) => {
    const { start_date, end_date, room_level, cluster_name } = req.query;
    
    if (!start_date || !end_date) {
      return res.status(400).json({ error: 'start_date and end_date are required' });
    }

    if (!db) {
      return res.json({
        available: true,
        rooms: [
          { room_number: '101', room_level: 'STANDARD', facing: 'front' },
          { room_number: '102', room_level: 'STANDARD', facing: 'back' }
        ]
      });
    }

    try {
      // Find rooms that are NOT occupied in the date range
      let query = `
        SELECT r.id, r.room_number, r.cluster_name, r.room_type, r.room_level, r.room_facing, r.rate_inr, r.rate_usd
        FROM rooms r
        WHERE r.is_active = TRUE AND r.status = 'available'
      `;
      const params = [];
      let idx = 1;

      if (room_level) { query += ` AND r.room_level = $${idx++}`; params.push(room_level); }
      if (cluster_name) { query += ` AND r.cluster_name = $${idx++}`; params.push(cluster_name); }

      // Exclude rooms that have bookings overlapping with requested dates
      query += ` AND r.id NOT IN (
        SELECT o.room_id FROM occupancy_records o
        WHERE o.check_in <= $${idx} AND COALESCE(o.check_out, $${idx + 1}) >= $${idx + 1}
      )`;

      params.push(end_date, start_date, end_date);

      const result = await db.query(query, params);
      res.json({
        available: result.rows.length > 0,
        count: result.rows.length,
        rooms: result.rows
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ═══════════════════════════════════════════════════════════=
  // ROOM PREFERENCES
  // ═══════════════════════════════════════════════════════════=

  // Get preferences for a case
  router.get('/preferences/case/:caseId', authenticate, authorise('rooms:read'), async (req, res) => {
    if (!db) return res.json(null);
    try {
      const result = await db.query(
        'SELECT * FROM room_preferences WHERE case_id = $1',
        [req.params.caseId]
      );
      res.json(result.rows[0] || null);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Set room preference for a case
  router.post('/preferences', authenticate, authorise('rooms:write'), async (req, res) => {
    const { case_id, patient_id, preferred_rooms, preferred_cluster, room_facing_preference, room_level_preference, room_arrangement_notes, storage_needs, special_requests } = req.body;
    
    if (!case_id) return res.status(400).json({ error: 'case_id is required' });
    if (!db) return res.json({ success: true, id: 'mock-pref' });

    try {
      const result = await db.query(
        `INSERT INTO room_preferences (case_id, patient_id, preferred_rooms, preferred_cluster, 
         room_facing_preference, room_level_preference, room_arrangement_notes, storage_needs, special_requests)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (case_id) DO UPDATE SET 
           preferred_rooms = COALESCE(EXCLUDED.preferred_rooms, room_preferences.preferred_rooms),
           preferred_cluster = COALESCE(EXCLUDED.preferred_cluster, room_preferences.preferred_cluster),
           room_facing_preference = COALESCE(EXCLUDED.room_facing_preference, room_preferences.room_facing_preference),
           room_level_preference = COALESCE(EXCLUDED.room_level_preference, room_preferences.room_level_preference),
           room_arrangement_notes = COALESCE(EXCLUDED.room_arrangement_notes, room_preferences.room_arrangement_notes),
           storage_needs = COALESCE(EXCLUDED.storage_needs, room_preferences.storage_needs),
           special_requests = COALESCE(EXCLUDED.special_requests, room_preferences.special_requests)
         RETURNING id`,
        [case_id, patient_id, preferred_rooms, preferred_cluster, room_facing_preference, 
         room_level_preference, room_arrangement_notes, storage_needs, special_requests]
      );
      res.json({ success: true, id: result.rows[0].id });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ═══════════════════════════════════════════════════════════=
  // BULK OPERATIONS
  // ═══════════════════════════════════════════════════════════=

  // Seed default rooms (for initial setup)
  router.post('/seed', authenticate, authorise('admin'), async (req, res) => {
    if (!db) return res.json({ success: true, message: 'Mock mode' });

    const clusters = [
      { name: 'Cluster 1', floor: 1, rooms: '101-112' },
      { name: 'Cluster 2', floor: 2, rooms: '201-212' },
      { name: 'Cluster 3', floor: 3, rooms: '301-312' },
      { name: 'Cluster 4', floor: 4, rooms: '401-412' },
      { name: 'Cluster 5', floor: 5, rooms: '501-512' },
      { name: 'Cluster 6', floor: 6, rooms: '601-612' },
      { name: 'Ekanta', floor: 0, rooms: 'E1-E8' },
      { name: 'Nivrittigrama', floor: 0, rooms: 'NG1-NG19' },
      { name: 'Balagrama', floor: 0, rooms: 'BG401-BG415' },
      { name: 'Physician Block', floor: 0, rooms: 'PB2A,PB2B,PB4,PB5' }
    ];

    try {
      for (let i = 0; i < clusters.length; i++) {
        const c = clusters[i];
        const clusterResult = await db.query(
          'INSERT INTO room_clusters (name, floor, total_rooms, display_order) VALUES ($1, $2, $3, $4) RETURNING id',
          [c.name, c.floor, 12, i + 1]
        );
        const clusterId = clusterResult.rows[0].id;

        // Generate room numbers
        const roomNumbers = c.rooms.includes('-') 
          ? Array.from({ length: 12 }, (_, j) => {
              const start = parseInt(c.rooms.split('-')[0]);
              return String(start + j);
            })
          : c.rooms.split(',');

        for (const roomNum of roomNumbers) {
          const facing = ['101', '104', '105', '108', '109', '112', '201', '204', '205', '208', '209', '212', '301', '304', '305', '308', '309', '312']
            .includes(roomNum) ? 'front' : 
            ['102', '103', '106', '107', '110', '111', '202', '203', '206', '207', '210', '211', '302', '303', '306', '307', '310', '311']
            .includes(roomNum) ? 'back' : 'side';
          
          await db.query(
            `INSERT INTO rooms (room_number, cluster_id, cluster_name, room_type, room_facing, floor, rate_inr)
             VALUES ($1, $2, $3, 'standard', $4, $5, $6)
             ON CONFLICT (room_number) DO NOTHING`,
            [roomNum.trim(), clusterId, c.name, facing, c.floor, c.name.includes('Cluster') ? 2500 : 2000]
          );
        }
      }

      res.json({ success: true, message: 'Rooms seeded successfully' });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  return router;
};