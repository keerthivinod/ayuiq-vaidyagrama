/**
 * AyuIQ - Mock Room Management API
 * Simple standalone mock endpoints for demo purposes
 */

const express = require('express');
const router = express.Router();

// Mock data for demo
const mockData = {
    properties: [
        { id: '1', name: 'Cluster 1', code: 'C1', total_rooms: 12 },
        { id: '2', name: 'Cluster 2', code: 'C2', total_rooms: 12 },
        { id: '3', name: 'Ekanta', code: 'EK', total_rooms: 8, is_vip: true },
        { id: '4', name: 'Nivrittigrama', code: 'NG', total_rooms: 19, is_vip: true },
    ],
    categories: [
        { id: '1', name: 'Economy Room', base_rate_inr: 1500, level: 'standard' },
        { id: '2', name: 'Standard Room', base_rate_inr: 2500, level: 'standard' },
        { id: '3', name: 'Deluxe Room', base_rate_inr: 3500, level: 'standard' },
        { id: '4', name: 'Suite', base_rate_inr: 5000, level: 'vip' },
        { id: '5', name: 'VIP Room', base_rate_inr: 6000, level: 'vip' },
    ],
    rooms: [
        { id: '1', room_number: 'C1-101', property_id: '1', category_id: '2', status: 'available', room_facing: 'front', rate: 2500 },
        { id: '2', room_number: 'C1-102', property_id: '1', category_id: '2', status: 'occupied', room_facing: 'back', rate: 2500 },
        { id: '3', room_number: 'C2-201', property_id: '2', category_id: '3', status: 'available', room_facing: 'front', rate: 3500 },
        { id: '4', room_number: 'EK-01', property_id: '3', category_id: '4', status: 'available', room_facing: 'garden', rate: 5000 },
        { id: '5', room_number: 'NG-03', property_id: '4', category_id: '4', status: 'reserved', room_facing: 'garden', rate: 5000 },
    ],
    bookings: [
        { id: '1', reference: 'VG-2026-1001', guest_name: 'Sophie Müller', room_number: 'C1-102', check_in_date: '2026-05-01', check_out_date: '2026-05-05', number_of_nights: 4, total_inr: 10000, status: 'checked_in' },
        { id: '2', reference: 'VG-2026-1002', guest_name: 'James Fletcher', room_number: 'NG-03', check_in_date: '2026-05-05', check_out_date: '2026-05-12', number_of_nights: 7, total_inr: 35000, status: 'confirmed' },
    ],
    doctors: [
        { id: '1', full_name: 'Vaidya Devan Nair', specializations: ['General Health', 'Eye Health'], is_available_online: true },
        { id: '2', full_name: 'Vaidya Kiran Das', specializations: ['General Health', 'Gut Health'], is_available_online: true },
        { id: '3', full_name: 'Vaidya Ravi Pillai', specializations: ['General Health', 'Skin Health'], is_available_online: true },
        { id: '4', full_name: 'Vaidya Hari Shankar', specializations: ['Cancer', 'Autoimmune'], is_available_online: true },
    ],
    consultation_types: [
        { id: '1', name: 'Initial Full Online Consultation', fee_inr: 1000, fee_usd: 95, duration_minutes: 30 },
        { id: '2', name: 'Follow Up Consultation', fee_inr: 500, fee_usd: 60, duration_minutes: 30 },
        { id: '3', name: 'Free 15-Minute Chat', fee_inr: 0, fee_usd: 0, duration_minutes: 15 },
    ],
    agents: [
        { id: '1', name: 'Saji Kumar', company_name: 'Travel Connect', commission_percent: 10 },
        { id: '2', name: 'Rajesh Menon', company_name: 'Ayur Tours', commission_percent: 10 },
    ],
    channels: [
        { name: 'Website', code: 'WEB' },
        { name: 'Phone', code: 'PHONE' },
        { name: 'WhatsApp', code: 'WA' },
        { name: 'Email', code: 'EMAIL' },
    ]
};

// GET /mock-demo - Returns all mock data
router.get('/mock-demo', (req, res) => {
    res.json({
        success: true,
        demo_mode: true,
        message: 'Mock data for demo - PostgreSQL required for real data',
        data: mockData
    });
});

// GET /mock-demo/properties
router.get('/mock-demo/properties', (req, res) => {
    res.json(mockData.properties);
});

// GET /mock-demo/rooms
router.get('/mock-demo/rooms', (req, res) => {
    res.json(mockData.rooms);
});

// GET /mock-demo/bookings
router.get('/mock-demo/bookings', (req, res) => {
    res.json(mockData.bookings);
});

// GET /mock-demo/doctors
router.get('/mock-demo/doctors', (req, res) => {
    res.json(mockData.doctors);
});

// POST /mock-demo/seed - Confirm seed (mock)
router.post('/mock-demo/seed', (req, res) => {
    const { stage } = req.query;
    res.json({
        success: true,
        message: `Stage ${stage || 3} - Mock seed complete`,
        note: 'PostgreSQL database required for real data. Run schema_room_management.sql first.',
        stage: stage || 3,
        created_at: new Date().toISOString()
    });
});

module.exports = function(db) {
    return router;
};