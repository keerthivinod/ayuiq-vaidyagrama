const express = require('express');

module.exports = function(db) {
    const router = express.Router();

    function generateBookingReference() {
        const year = new Date().getFullYear();
        const random = Math.floor(Math.random() * 9000) + 1000;
        return `VG-${year}-${random}`;
    }

    function generateConsultationReference() {
        const year = new Date().getFullYear();
        const random = Math.floor(Math.random() * 9000) + 1000;
        return `CON-${year}-${random}`;
    }


    // ═══════════════════════════════════════════════════════════=
    // PROPERTIES (Buildings/Clusters)
    // ═══════════════════════════════════════════════════════════=

    router.get('/properties', async (req, res) => {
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
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    router.post('/properties', async (req, res) => {
        const { name, code, description, floors = 1, sort_order = 0 } = req.body;
        if (!name) return res.status(400).json({ error: 'name is required' });
        if (!db) return res.json({ success: true, id: 'mock-property' });
        try {
            const result = await db.query(
                'INSERT INTO properties (name, code, description, floors, sort_order) VALUES ($1,$2,$3,$4,$5) RETURNING id',
                [name, code, description, floors, sort_order]
            );
            res.json({ success: true, id: result.rows[0].id });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    router.patch('/properties/:id', async (req, res) => {
        const { name, code, description, is_active, sort_order } = req.body;
        if (!db) return res.json({ success: true });
        const updates = [], params = [];
        let idx = 1;
        for (const field of ['name', 'code', 'description', 'is_active', 'sort_order']) {
            if (req.body[field] !== undefined) {
                updates.push(`${field}=$${idx++}`);
                params.push(req.body[field]);
            }
        }
        if (updates.length === 0) return res.status(400).json({ error: 'No fields to update' });
        params.push(req.params.id);
        try {
            await db.query(`UPDATE properties SET ${updates.join(', ')} WHERE id=$${idx}`, params);
            res.json({ success: true });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    // ═══════════════════════════════════════════════════=
    // ROOM CATEGORIES
    // ═══════════════════════════════════════════════════=

    router.get('/categories', async (req, res) => {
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
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    router.post('/categories', async (req, res) => {
        const { name, code, description, base_rate_inr, base_rate_usd, max_occupancy, bed_type, room_level, sort_order } = req.body;
        if (!name || !base_rate_inr) return res.status(400).json({ error: 'name and base_rate_inr required' });
        if (!db) return res.json({ success: true, id: 'mock-category' });
        try {
            const result = await db.query(
                'INSERT INTO room_categories (name, code, description, base_rate_inr, base_rate_usd, max_occupancy, bed_type, room_level, sort_order) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id',
                [name, code, description, base_rate_inr, base_rate_usd || 0, max_occupancy || 2, bed_type, room_level || 'standard', sort_order || 0]
            );
            res.json({ success: true, id: result.rows[0].id });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    // ═══════════════════════════════════════════════════=
    // ROOMS
    // ═══════════════════════════════════════════════════=

    router.get('/', async (req, res) => {
        if (!db) {
            return res.json([
                { id: '1', room_number: 'C1-101', property_id: '1', category_id: '2', status: 'available', room_facing: 'front', rate: 2500 },
                { id: '2', room_number: 'C1-102', property_id: '1', category_id: '2', status: 'occupied', room_facing: 'back', rate: 2500 },
                { id: '3', room_number: 'C2-201', property_id: '2', category_id: '3', status: 'available', room_facing: 'front', rate: 3500 },
                { id: '4', room_number: 'EK-01', property_id: '3', category_id: '4', status: 'available', room_facing: 'garden', rate: 5000 },
                { id: '5', room_number: 'NG-03', property_id: '4', category_id: '4', status: 'reserved', room_facing: 'garden', rate: 5000 },
            ]);
        }
        try {
            const result = await db.query('SELECT r.*, p.name as property_name, c.name as category_name FROM rms_rooms r LEFT JOIN properties p ON r.property_id = p.id LEFT JOIN room_categories c ON r.category_id = c.id WHERE r.is_active = TRUE ORDER BY r.room_number');
            res.json(result.rows);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    router.get('/:id', async (req, res) => {
        if (!db) return res.json({ id: '1', room_number: 'C1-101', status: 'available' });
        try {
            const result = await db.query('SELECT r.*, p.name as property_name, c.name as category_name FROM rms_rooms r LEFT JOIN properties p ON r.property_id = p.id LEFT JOIN room_categories c ON r.category_id = c.id WHERE r.id = $1', [req.params.id]);
            if (result.rows.length === 0) return res.status(404).json({ error: 'Room not found' });
            res.json(result.rows[0]);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    router.post('/', async (req, res) => {
        const { room_number, property_id, category_id, room_type, room_level, room_facing, max_occupancy, rate_inr, directions } = req.body;
        if (!room_number || !property_id) return res.status(400).json({ error: 'room_number and property_id required' });
        if (!db) return res.json({ success: true, id: 'mock-room' });
        try {
            const result = await db.query(
                'INSERT INTO rms_rooms (room_number, property_id, category_id, room_type, room_level, room_facing, max_occupancy, rate_inr, directions, status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,\'available\') RETURNING id',
                [room_number, property_id, category_id, room_type || 'standard', room_level || 'standard', room_facing || 'front', max_occupancy || 2, rate_inr, directions]
            );
            res.json({ success: true, id: result.rows[0].id });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    router.patch('/:id', async (req, res) => {
        const allowed = ['property_id', 'category_id', 'room_type', 'room_level', 'room_name', 'room_facing', 'directions', 'rate_inr', 'status', 'is_active'];
        if (!db) return res.json({ success: true });
        const updates = [], params = [];
        let idx = 1;
        for (const field of allowed) {
            if (req.body[field] !== undefined) {
                updates.push(`${field}=$${idx++}`);
                params.push(req.body[field]);
            }
        }
        if (updates.length === 0) return res.status(400).json({ error: 'No fields to update' });
        params.push(req.params.id);
        try {
            await db.query(`UPDATE rms_rooms SET ${updates.join(', ')} WHERE id=$${idx}`, params);
            res.json({ success: true });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    // ═══════════════════════════════════════════════════=
    // AVAILABILITY CHECK
    // ═══════════════════════════════════════════════════=

    router.get('/availability', async (req, res) => {
        const { check_in, check_out, category_id, property_id, adults } = req.query;
        if (!check_in || !check_out) return res.status(400).json({ error: 'check_in and check_out required' });

        if (!db) {
            return res.json({
                available: true,
                rooms: [
                    { id: '1', room_number: 'C1-101', room_type: 'standard', room_facing: 'front', rate: 2500 },
                    { id: '3', room_number: 'C2-201', room_type: 'deluxe', room_facing: 'front', rate: 3500 },
                ]
            });
        }

        try {
            const query = `
                SELECT r.id, r.room_number, r.room_type, r.room_facing, r.rate_inr, p.name as property_name, c.name as category_name
                FROM rms_rooms r
                LEFT JOIN properties p ON r.property_id = p.id
                LEFT JOIN room_categories c ON r.category_id = c.id
                WHERE r.is_active = TRUE AND r.status NOT IN ('maintenance', 'blocked')
                ${category_id ? 'AND r.category_id = $3' : ''}
                ${property_id ? 'AND r.property_id = $4' : ''}
                ${adults ? 'AND r.max_occupancy >= $5' : ''}
                AND r.id NOT IN (
                    SELECT room_id FROM bookings
                    WHERE status NOT IN ('cancelled', 'no_show')
                    AND check_in_date < $2 AND check_out_date > $1
                )
                ORDER BY r.rate_inr ASC, r.room_number ASC
            `;
            const params = [check_in, check_out];
            let idx = 3;
            if (category_id) params.push(category_id);
            if (property_id) params.push(property_id);
            if (adults) params.push(parseInt(adults));

            const result = await db.query(query, params);
            res.json({ available: result.rows.length > 0, rooms: result.rows });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    // ═══════════════════════════════════════════════════=
    // BOOKINGS
    // ═══════════════════════════════════════════════════=

    router.post('/book', async (req, res) => {
        const { room_id, guest_name, guest_email, guest_phone, guest_country, check_in_date, check_out_date, adults, children, special_requests, source } = req.body;

        if (!room_id || !guest_name || !check_in_date || !check_out_date) {
            return res.status(400).json({ error: 'room_id, guest_name, check_in_date, check_out_date required' });
        }

        const nights = Math.ceil((new Date(check_out_date) - new Date(check_in_date)) / (1000 * 60 * 60 * 24));
        const reference = generateBookingReference();

        if (!db) {
            return res.json({
                success: true,
                booking_reference: reference,
                message: 'Booking confirmed (mock mode)'
            });
        }

        try {
            // Get room rate
            const roomResult = await db.query('SELECT rate_inr FROM rms_rooms WHERE id = $1', [room_id]);
            const rate = roomResult.rows[0]?.rate_inr || 2500;
            const total = rate * nights;

            const result = await db.query(
                `INSERT INTO bookings (booking_reference, room_id, guest_name, guest_email, guest_phone, guest_country, check_in_date, check_out_date, number_of_nights, adults, children, room_rate_inr, room_total_inr, total_inr, status, source)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'confirmed',$15) RETURNING id`,
                [reference, room_id, guest_name, guest_email, guest_phone, guest_country, check_in_date, check_out_date, nights, adults || 1, children || 0, rate, total, total, source || 'website']
            );

            res.json({ success: true, booking_reference: reference, id: result.rows[0].id });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    router.get('/bookings', async (req, res) => {
        const { status, date } = req.query;

        if (!db) {
            return res.json([
                { id: '1', booking_reference: 'VG-2026-1001', guest_name: 'Sophie Müller', room_number: 'C1-102', check_in_date: '2026-05-01', check_out_date: '2026-05-05', number_of_nights: 4, total_inr: 10000, status: 'checked_in' },
                { id: '2', booking_reference: 'VG-2026-1002', guest_name: 'James Fletcher', room_number: 'NG-03', check_in_date: '2026-05-05', check_out_date: '2026-05-12', number_of_nights: 7, total_inr: 35000, status: 'confirmed' },
            ]);
        }

        try {
            let query = 'SELECT b.*, r.room_number FROM bookings b LEFT JOIN rms_rooms r ON b.room_id = r.id WHERE 1=1';
            const params = [];

            if (status) {
                query += ` AND b.status = $${params.length + 1}`;
                params.push(status);
            }
            if (date) {
                query += ` AND b.check_in_date <= $${params.length + 1} AND b.check_out_date >= $${params.length + 1}`;
                params.push(date);
            }

            query += ' ORDER BY b.check_in_date DESC';

            const result = await db.query(query, params);
            res.json(result.rows);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    router.patch('/bookings/:id/cancel', async (req, res) => {
        const { cancellation_reason } = req.body;
        if (!db) return res.json({ success: true });
        try {
            await db.query('UPDATE bookings SET status = \'cancelled\', cancelled_at = NOW(), cancellation_reason = $1 WHERE id = $2', [cancellation_reason, req.params.id]);
            res.json({ success: true });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    router.post('/bookings/:id/checkin', async (req, res) => {
        if (!db) return res.json({ success: true });
        try {
            await db.query('UPDATE bookings SET status = \'checked_in\', check_in_time = NOW() WHERE id = $1', [req.params.id]);
            await db.query('UPDATE rms_rooms SET status = \'occupied\' WHERE id = (SELECT room_id FROM bookings WHERE id = $1)', [req.params.id]);
            res.json({ success: true });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    router.post('/bookings/:id/checkout', async (req, res) => {
        if (!db) return res.json({ success: true });
        try {
            await db.query('UPDATE bookings SET status = \'checked_out\', check_out_time = NOW() WHERE id = $1', [req.params.id]);
            await db.query('UPDATE rms_rooms SET status = \'available\' WHERE id = (SELECT room_id FROM bookings WHERE id = $1)', [req.params.id]);
            res.json({ success: true });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    // ═══════════════════════════════════════════════════=
    // HOUSEKEEPING
    // ═══════════════════════════════════════════════════=

    router.get('/housekeeping', async (req, res) => {
        if (!db) {
            return res.json([
                { room_number: 'C1-101', status: 'ready', assigned_to: null },
                { room_number: 'C1-102', status: 'dirty', assigned_to: 'Maria' },
                { room_number: 'C2-201', status: 'ready', assigned_to: null },
            ]);
        }
        try {
            const result = await db.query('SELECT h.*, r.room_number FROM room_housekeeping h JOIN rms_rooms r ON h.room_id = r.id ORDER BY h.status');
            res.json(result.rows);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    router.post('/housekeeping', async (req, res) => {
        const { room_id, status, notes } = req.body;
        if (!room_id || !status) return res.status(400).json({ error: 'room_id and status required' });
        if (!db) return res.json({ success: true });
        try {
            await db.query('INSERT INTO room_housekeeping (room_id, status, notes) VALUES ($1, $2, $3)', [room_id, status, notes]);
            res.json({ success: true });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    // ═══════════════════════════════════════════════════=
    // DOCTORS
    // ═══════════════════════════════════════════════════=

    router.get('/doctors', async (req, res) => {
        if (!db) {
            return res.json([
                { id: '1', full_name: 'Vaidya Devan Nair', specializations: ['General Health', 'Eye Health'], is_available_online: true },
                { id: '2', full_name: 'Vaidya Kiran Das', specializations: ['General Health', 'Gut Health'], is_available_online: true },
                { id: '3', full_name: 'Vaidya Ravi Pillai', specializations: ['General Health', 'Skin Health'], is_available_online: true },
                { id: '4', full_name: 'Vaidya Hari Shankar', specializations: ['Cancer', 'Autoimmune'], is_available_online: true },
            ]);
        }
        try {
            const result = await db.query('SELECT * FROM doctors WHERE is_active = TRUE ORDER BY sort_order');
            res.json(result.rows);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    router.get('/doctors/:id/availability', async (req, res) => {
        const { date } = req.query;
        if (!date) return res.status(400).json({ error: 'date required' });
        if (!db) {
            return res.json({ available: true, slots: ['09:00', '09:30', '10:00', '10:30', '11:00', '14:00', '14:30', '15:00'] });
        }
        try {
            const dayOfWeek = new Date(date).getDay();
            const result = await db.query('SELECT start_time, end_time FROM doctor_availability WHERE doctor_id = $1 AND day_of_week = $2 AND is_available = TRUE', [req.params.id, dayOfWeek]);
            if (result.rows.length === 0) return res.json({ available: false, slots: [] });
            const slots = [];
            let current = new Date(`2000-01-01 ${result.rows[0].start_time}`);
            const end = new Date(`2000-01-01 ${result.rows[0].end_time}`);
            while (current < end) {
                slots.push(current.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false }));
                current = new Date(current.getTime() + 30 * 60000);
            }
            res.json({ available: true, slots });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    // ═══════════════════════════════════════════════════=
    // CONSULTATIONS
    // ═══════════════════════════════════════════════════=

    router.get('/consultation-types', async (req, res) => {
        if (!db) {
            return res.json([
                { id: '1', name: 'Initial Full Online Consultation', fee_inr: 1000, fee_usd: 95, duration_minutes: 30 },
                { id: '2', name: 'Follow Up Consultation', fee_inr: 500, fee_usd: 60, duration_minutes: 30 },
                { id: '3', name: 'Free 15-Minute Chat', fee_inr: 0, fee_usd: 0, duration_minutes: 15 },
            ]);
        }
        try {
            const result = await db.query('SELECT * FROM consultation_types WHERE is_active = TRUE');
            res.json(result.rows);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    router.post('/consultations', async (req, res) => {
        const { guest_name, guest_email, guest_phone, doctor_id, consultation_type_id, consultation_date, start_time, chief_complaint, platform } = req.body;
        if (!guest_name || !doctor_id || !consultation_type_id || !consultation_date || !start_time) {
            return res.status(400).json({ error: 'Missing required fields' });
        }

        const reference = generateConsultationReference();

        if (!db) {
            return res.json({ success: true, reference, message: 'Consultation booked (mock mode)' });
        }

        try {
            const typeResult = await db.query('SELECT * FROM consultation_types WHERE id = $1', [consultation_type_id]);
            const type = typeResult.rows[0];

            await db.query(
                `INSERT INTO consultations (consultation_reference, guest_name, guest_email, guest_phone, doctor_id, consultation_type_id, consultation_date, start_time, duration_minutes, platform, chief_complaint, fee_inr, fee_usd, status)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'scheduled')`,
                [reference, guest_name, guest_email, guest_phone, doctor_id, consultation_type_id, consultation_date, start_time, type?.duration_minutes || 30, platform, chief_complaint, type?.fee_inr || 0, type?.fee_usd || 0]
            );

            res.json({ success: true, reference });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    router.get('/consultations', async (req, res) => {
        if (!db) {
            return res.json([
                { id: '1', consultation_reference: 'CON-2026-1001', guest_name: 'Anna Brown', doctor_name: 'Vaidya Devan Nair', consultation_date: '2026-05-03', start_time: '10:00', status: 'scheduled' },
            ]);
        }
        try {
            const result = await db.query('SELECT c.*, d.full_name as doctor_name FROM consultations c LEFT JOIN doctors d ON c.doctor_id = d.id ORDER BY c.consultation_date DESC');
            res.json(result.rows);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    router.post('/free-sessions', async (req, res) => {
        const { guest_name, guest_email, guest_phone, health_issue_summary } = req.body;
        if (!guest_name || !guest_email) return res.status(400).json({ error: 'Name and email required' });
        if (!db) return res.json({ success: true, message: 'Free session requested (mock mode)' });
        try {
            await db.query('INSERT INTO free_sessions (guest_name, guest_email, guest_phone, health_issue_summary) VALUES ($1,$2,$3,$4)', [guest_name, guest_email, guest_phone, health_issue_summary]);
            res.json({ success: true, message: 'Request submitted' });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    // ═══════════════════════════════════════════════════=
    // AGENTS
    // ═══════════════════════════════════════════════════=

    router.get('/agents', async (req, res) => {
        if (!db) {
            return res.json([
                { id: '1', name: 'Saji Kumar', company_name: 'Travel Connect', commission_percent: 10 },
                { id: '2', name: 'Rajesh Menon', company_name: 'Ayur Tours', commission_percent: 10 },
            ]);
        }
        try {
            const result = await db.query('SELECT * FROM agents WHERE is_active = TRUE ORDER BY name');
            res.json(result.rows);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    router.post('/agents', async (req, res) => {
        const { name, code, company_name, email, phone, commission_percent } = req.body;
        if (!db) return res.json({ success: true });
        try {
            const result = await db.query('INSERT INTO agents (name, code, company_name, email, phone, commission_percent) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [name, code, company_name, email, phone, commission_percent || 10]);
            res.json({ success: true, id: result.rows[0].id });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    // ═══════════════════════════════════════════════════=
    // CHANNELS
    // ═══════════════════════════════════════════════════=

    router.get('/channels', async (req, res) => {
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
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    // ═══════════════════════════════════════════════════=
    // SEED DATA (Multi-Stage)
    // ═══════════════════════════════════════════════════=

    router.post('/seed', async (req, res) => {
        const { stage } = req.query;
        const targetStage = parseInt(stage) || 3;

        console.log(`[SEED] Starting stage ${targetStage}`);

        if (!db) {
            return res.json({
                success: true,
                message: `Stage ${targetStage} - Mock seed complete`,
                note: 'PostgreSQL required for real data',
                stage: targetStage
            });
        }

        try {
            // Stage 1: Properties, Categories, Amenities
            const properties = [
                { name: 'Cluster 1', code: 'C1', desc: 'Main building', floors: 1 },
                { name: 'Cluster 2', code: 'C2', desc: 'Main building floor 2', floors: 1 },
                { name: 'Ekanta', code: 'EK', desc: 'Private apartments', floors: 1 },
                { name: 'Nivrittigrama', code: 'NG', desc: 'Traditional homes', floors: 1 },
            ];

            const categories = [
                { name: 'Economy Room', code: 'ECON', rateInr: 1500, level: 'standard' },
                { name: 'Standard Room', code: 'STD', rateInr: 2500, level: 'standard' },
                { name: 'Deluxe Room', code: 'DLX', rateInr: 3500, level: 'standard' },
                { name: 'Suite', code: 'SUITE', rateInr: 5000, level: 'vip' },
                { name: 'VIP Room', code: 'VIP', rateInr: 6000, level: 'vip' },
            ];

            const amenities = ['Air Conditioning', 'WiFi', 'Television', 'Hot Water', 'Attached Bathroom'];

            for (const p of properties) {
                await db.query('INSERT INTO properties (name, code, description, floors, sort_order) VALUES ($1,$2,$3,$4,(SELECT COALESCE(MAX(sort_order),0)+1 FROM properties)) ON CONFLICT (code) DO NOTHING', [p.name, p.code, p.desc, p.floors]);
            }

            for (const c of categories) {
                await db.query('INSERT INTO room_categories (name, code, base_rate_inr, room_level) VALUES ($1,$2,$3,$4) ON CONFLICT (code) DO NOTHING', [c.name, c.code, c.rateInr, c.level]);
            }

            for (const a of amenities) {
                await db.query('INSERT INTO room_amenities (name, code, icon) VALUES ($1,$2,\'✨\') ON CONFLICT (name) DO NOTHING', [a, a.substring(0, 3).toUpperCase()]);
            }

            console.log(`[SEED] Stage 1 complete: ${properties.length} properties, ${categories.length} categories`);

            if (targetStage >= 2) {
                // Stage 2: Rooms and bookings
                const roomConfigs = [
                    { property: 'C1', start: 101, count: 6 },
                    { property: 'C2', start: 201, count: 6 },
                    { property: 'EK', start: 1, count: 4 },
                    { property: 'NG', start: 1, count: 6 },
                ];

                for (const cfg of roomConfigs) {
                    for (let i = 0; i < cfg.count; i++) {
                        const roomNum = cfg.start + i;
                        const roomCode = `${cfg.property}-${roomNum}`;
                        const isVIP = ['EK', 'NG'].includes(cfg.property);
                        await db.query(
                            `INSERT INTO rms_rooms (room_number, property_id, room_type, room_level, room_facing, max_occupancy, rate_inr, status)
                             SELECT $1, id, 'standard', $2, CASE WHEN $3 % 2 = 0 THEN 'front' ELSE 'back' END, $4, $5, 'available'
                             FROM properties WHERE code = $6 ON CONFLICT (room_number) DO NOTHING`,
                            [roomCode, isVIP ? 'vip' : 'standard', i, isVIP ? 4 : 2, isVIP ? 5000 : 2500, cfg.property]
                        );
                    }
                }

                console.log(`[SEED] Stage 2 complete: ${roomConfigs.reduce((s, c) => s + c.count, 0)} rooms`);
            }

            if (targetStage >= 3) {
                // Stage 3: Doctors, Consultations, Agents
                const doctors = [
                    { name: 'Devan Nair', spec: '["General Health"]' },
                    { name: 'Kiran Das', spec: '["Gut Health"]' },
                    { name: 'Ravi Pillai', spec: '["Skin Health"]' },
                ];

                for (const d of doctors) {
                    await db.query('INSERT INTO doctors (full_name, specializations) VALUES ($1, $2) ON CONFLICT (full_name) DO NOTHING', [d.name, d.spec]);
                }

                await db.query(`INSERT INTO consultation_types (name, code, duration_minutes, fee_inr, fee_usd) VALUES 
                    ('Initial Full Online Consultation', 'INITIAL', 30, 1000, 95),
                    ('Follow Up Consultation', 'FOLLOWUP', 30, 500, 60)
                ON CONFLICT (code) DO NOTHING`);

                await db.query(`INSERT INTO agents (name, company_name) VALUES ('Saji Kumar', 'Travel Connect'), ('Rajesh Menon', 'Ayur Tours') ON CONFLICT (name) DO NOTHING`);

                console.log(`[SEED] Stage 3 complete: ${doctors.length} doctors`);
            }

            res.json({
                success: true,
                message: `Stage ${targetStage} seeded successfully`,
                stage: targetStage
            });
        } catch (err) {
            console.error(`[SEED] Error: ${err.message}`);
            res.status(500).json({ error: err.message });
        }
    });

    // ═══════════════════════════════════════════════════=
    // REPORTS
    // ═══════════════════════════════════════════════════=

    router.get('/reports/occupancy', async (req, res) => {
        const { start_date, end_date } = req.query;
        if (!db) {
            return res.json({ records: [], summary: { total_bookings: 2, total_revenue: 45000, occupancy_rate: 65 } });
        }
        try {
            const result = await db.query(`
                SELECT DATE(check_in_date) as date, COUNT(*) as bookings, SUM(total_inr) as revenue
                FROM bookings WHERE check_in_date >= $1 AND check_in_date <= $2 AND status NOT IN ('cancelled')
                GROUP BY DATE(check_in_date) ORDER BY date DESC
            `, [start_date || '2026-01-01', end_date || '2026-12-31']);

            res.json({
                records: result.rows,
                summary: {
                    total_bookings: result.rows.reduce((s, r) => s + parseInt(r.bookings), 0),
                    total_revenue: result.rows.reduce((s, r) => s + parseFloat(r.revenue || 0), 0)
                }
            });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });


    return router;
};
