/**
 * AyuIQ — Room Management System Seed Script
 * 
 * Creates multi-stage demo data for Vaidyagrama Room Management
 * so clients can experience each stage of operations.
 * 
 * Stages:
 *   Stage 1: Basic Setup (properties, categories, amenities)
 *   Stage 2: Active Operations (rooms, some bookings)  
 *   Stage 3: Full Operations (occupied, consultations, agents, housekeeping)
 * 
 * Usage:
 *   node scripts/seed_rooms.js              # All stages
 *   node scripts/seed_rooms.js --stage 1   # Only stage 1
 *   node scripts/seed_rooms.js --stage 2   # Stage 1 + 2
 *   node scripts/seed_rooms.js --stage 3   # All stages
 *   node scripts/seed_rooms.js --reset   # Clear all room data
 * 
 */

require('dotenv').config();

const { Pool } = require('pg');

const STAGE = process.argv.includes('--stage 3') ? 3 : 
              process.argv.includes('--stage 2') ? 2 :
              process.argv.includes('--stage 1') ? 1 :
              process.argv.includes('--reset') ? 'reset' : 3;

const db = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
});

function log(msg) { console.log(`[SEED] ${msg}`); }

// Helper functions
function daysAgo(n) { return new Date(Date.now() - n * 24 * 60 * 60 * 1000); }
function daysFromNow(n) { return new Date(Date.now() + n * 24 * 60 * 60 * 1000); }
function dateStr(n) { return daysAgo(n).toISOString().split('T')[0]; }
function dateStrFromNow(n) { return daysFromNow(n).toISOString().split('T')[0]; }

async function resetRoomData() {
  log('Resetting room management data...');
  const tables = [
    'booking_communications', 'room_changes', 'booking_rooms', 'booking_waitlist',
    'consultations', 'free_sessions', 'doctor_date_availability', 'doctor_availability',
    'consultation_types', 'doctors', 'room_housekeeping', 'bookings',
    'room_beds', 'room_amenity_assignments', 'rms_rooms', 'floors',
    'daily_room_stats', 'checkfront_sync_log', 'pricing_special',
    'pricing_length_stay', 'pricing_day_of_week', 'pricing_seasons',
    'room_amenities', 'room_categories', 'properties', 'guests'
  ];
  
  for (const t of tables) {
    await db.query(`DELETE FROM ${t}`).catch(() => {});
  }
  log('Room management data cleared.');
}

// ============================================================
// STAGE 1: BASIC SETUP
// ============================================================

async function stage1() {
  log('─────────────────────────────────────');
  log('STAGE 1: Basic Setup');
  log('─────────────────────────────────────');
  
  // Properties (Clusters)
  const properties = [
    { name: 'Cluster 1', code: 'C1', desc: 'Main building - Floor 1', floors: 1 },
    { name: 'Cluster 2', code: 'C2', desc: 'Main building - Floor 2', floors: 1 },
    { name: 'Cluster 3', code: 'C3', desc: 'Main building - Floor 3', floors: 1 },
    { name: 'Cluster 4', code: 'C4', desc: 'New wing - Floor 4', floors: 1 },
    { name: 'Cluster 5', code: 'C5', desc: 'New wing - Floor 5', floors: 1 },
    { name: 'Cluster 6', code: 'C6', desc: 'New wing - Floor 6', floors: 1 },
    { name: 'Ekanta', code: 'EK', desc: 'Private apartments', floors: 1 },
    { name: 'Nivrittigrama', code: 'NG', desc: 'Traditional Kerala homes', floors: 1 },
    { name: 'Balagrama', code: 'BG', desc: 'Simple budget rooms', floors: 1 },
    { name: 'Physician Block', code: 'PB', desc: 'Staff quarters', floors: 1 },
  ];
  
  log(`Creating ${properties.length} properties...`);
  const propIds = {};
  for (const p of properties) {
    const r = await db.query(
      `INSERT INTO properties (name, code, description, floors, sort_order) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [p.name, p.code, p.desc, p.floors, properties.indexOf(p) + 1]
    );
    propIds[p.code] = r.rows[0].id;
  }
  
  // Room Categories
  const categories = [
    { name: 'Economy Room', code: 'ECON', rateInr: 1500, rateUsd: 18, maxOcc: 2, level: 'standard' },
    { name: 'Standard Room', code: 'STD', rateInr: 2500, rateUsd: 30, maxOcc: 2, level: 'standard' },
    { name: 'Deluxe Room', code: 'DLX', rateInr: 3500, rateUsd: 42, maxOcc: 2, level: 'standard' },
    { name: 'Suite', code: 'SUITE', rateInr: 5000, rateUsd: 60, maxOcc: 3, level: 'vip' },
    { name: 'VIP Room', code: 'VIP', rateInr: 6000, rateUsd: 72, maxOcc: 2, level: 'vip' },
    { name: 'VVIP Room', code: 'VVIP', rateInr: 8000, rateUsd: 96, maxOcc: 2, level: 'vvip' },
    { name: 'Nivrittigrama Home', code: 'NG', rateInr: 8000, rateUsd: 96, maxOcc: 4, level: 'vip' },
    { name: 'Ekanta Apartment', code: 'EK', rateInr: 5000, rateUsd: 60, maxOcc: 3, level: 'vip' },
  ];
  
  log(`Creating ${categories.length} room categories...`);
  const catIds = {};
  for (const c of categories) {
    const r = await db.query(
      `INSERT INTO room_categories (name, code, base_rate_inr, base_rate_usd, max_occupancy, room_level) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [c.name, c.code, c.rateInr, c.rateUsd, c.maxOcc, c.level]
    );
    catIds[c.code] = r.rows[0].id;
  }
  
  // Amenities
  const amenities = [
    { name: 'Air Conditioning', code: 'AC', icon: '❄️' },
    { name: 'WiFi', code: 'WIFI', icon: '📶' },
    { name: 'Television', code: 'TV', icon: '📺' },
    { name: 'Hot Water', code: 'HW', icon: '🚿' },
    { name: 'Attached Bathroom', code: 'AB', icon: '🚽' },
    { name: 'Balcony', code: 'BAL', icon: '🌿' },
    { name: 'Garden View', code: 'GV', icon: '🌸' },
    { name: 'Pool View', code: 'PV', icon: '🏊' },
    { name: 'Mini Fridge', code: 'FRG', icon: '🧊' },
    { name: 'Tea/Coffee Maker', code: 'TC', icon: '☕' },
  ];
  
  log(`Creating ${amenities.length} amenities...`);
  for (const a of amenities) {
    await db.query(
      `INSERT INTO room_amenities (name, code, icon) VALUES ($1,$2,$3) ON CONFLICT (name) DO NOTHING`,
      [a.name, a.code, a.icon]
    );
  }
  
  log('Stage 1 complete: Basic setup ready');
  return { propIds, catIds };
}

// ============================================================
// STAGE 2: ACTIVE OPERATIONS (with rooms)
// ============================================================

async function stage2(propIds, catIds) {
  log('─────────────────────────────────────');
  log('STAGE 2: Active Operations');
  log('─────────────────────────────────────');
  
  // Create rooms for each property
  const roomConfigs = [
    { property: 'C1', start: 101, count: 10, facing: 'front' },
    { property: 'C2', start: 201, count: 10, facing: 'front' },
    { property: 'C3', start: 301, count: 10, facing: 'back' },
    { property: 'C4', start: 401, count: 10, facing: 'front' },
    { property: 'C5', start: 501, count: 10, facing: 'back' },
    { property: 'C6', start: 601, count: 10, facing: 'garden' },
    { property: 'EK', start: 1, count: 6, facing: 'garden' },
    { property: 'NG', start: 1, count: 12, facing: 'garden' },
    { property: 'BG', start: 1, count: 8, facing: 'back' },
    { property: 'PB', start: 1, count: 4, facing: 'back' },
  ];
  
  log(`Creating ${roomConfigs.reduce((s, r) => s + r.count, 0)} rooms...`);
  const roomIds = {};
  
  for (const cfg of roomConfigs) {
    const propId = propIds[cfg.property];
    const isPremium = ['EK', 'NG'].includes(cfg.property);
    const isEconomy = cfg.property === 'BG';
    
    for (let i = 0; i < cfg.count; i++) {
      const roomNum = cfg.start + i;
      const roomCode = cfg.property + '-' + roomNum;
      
      // Assign category
      const catCode = isEconomy ? 'ECON' : isPremium ? 
                     (i < cfg.count/2 ? 'NG' : 'SUITE') :
                     (i < cfg.count/3 ? 'DLX' : 'STD');
      const catId = catIds[catCode];
      
      const facing = i % 2 === 0 ? cfg.facing : 
                   cfg.facing === 'front' ? 'back' : 
                   cfg.facing === 'garden' ? 'pool' : 'front';
      
      const r = await db.query(
        `INSERT INTO rms_rooms (room_number, property_id, category_id, room_type, room_level, room_facing, max_occupancy, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'available') RETURNING id`,
        [roomCode, propId, catId, 'standard', isPremium ? 'vip' : 'standard', facing, isPremium ? 4 : 2]
      );
      roomIds[roomCode] = r.rows[0].id;
    }
  }
  log(`Created ${Object.keys(roomIds).length} rooms`);
  
  // Create some guests
  const guests = [
    { name: 'Sophie Müller', email: 'sophie.muller@email.de', phone: '+493012345678', country: 'Germany' },
    { name: 'James Fletcher', email: 'james.fletcher@email.uk', phone: '+447912345678', country: 'UK' },
    { name: 'Fatima Al-Rashid', email: 'fatima.alrashid@email.ae', phone: '+971501234567', country: 'UAE' },
    { name: 'Carlos Reyes', email: 'carlos.reyes@email.us', phone: '+12135551234', country: 'USA' },
    { name: 'Yuki Tanaka', email: 'yuki.tanaka@example.jp', phone: '+819012345678', country: 'Japan' },
    { name: 'Lars Eriksson', email: 'lars.eriksson@email.se', phone: '+46701234567', country: 'Sweden' },
    { name: 'Priya Sharma', email: 'priya.sharma@email.in', phone: '+919876543210', country: 'India' },
    { name: 'Michael Chen', email: 'michael.chen@email.au', phone: '+61412345678', country: 'Australia' },
  ];
  
  log(`Creating ${guests.length} guests...`);
  const guestIds = {};
  for (const g of guests) {
    const r = await db.query(
      `INSERT INTO guests (full_name, email, phone, country) VALUES ($1,$2,$3,$4) RETURNING id`,
      [g.name, g.email, g.phone, g.country]
    );
    guestIds[g.name] = r.rows[0].id;
  }
  
  // Create some bookings (some confirmed, some provisional)
  const bookings = [
    { guest: 'Sophie Müller', room: 'C1-101', in: 2, out: 7, nights: 5, status: 'confirmed', adults: 2 },
    { guest: 'James Fletcher', room: 'C2-203', in: 3, out: 8, nights: 5, status: 'confirmed', adults: 1 },
    { guest: 'Fatima Al-Rashid', room: 'NG-03', in: 5, out: 12, nights: 7, status: 'confirmed', adults: 2 },
    { guest: 'Yuki Tanaka', room: 'C4-402', in: 1, out: 4, nights: 3, status: 'provisional', adults: 1 },
    { guest: 'Lars Eriksson', room: 'EK-02', in: 10, out: 17, nights: 7, status: 'confirmed', adults: 2 },
  ];
  
  log(`Creating ${bookings.length} bookings...`);
  for (const b of bookings) {
    const guestId = guestIds[b.guest];
    const roomId = roomIds[b.room];
    
    const rate = 2500;
    const total = rate * b.nights;
    
    await db.query(
      `INSERT INTO bookings (booking_reference, guest_id, room_id, check_in_date, check_out_date, number_of_nights, adults, room_rate_inr, room_total_inr, total_inr, status, source)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'website')`,
      [`VG-${dateStr(0).split('-')[0]}-${1000 + bookings.indexOf(b)}`, guestId, roomId, dateStrFromNow(b.in), dateStrFromNow(b.out), b.nights, b.adults, rate, total, total, b.status]
    );
  }
  
  log('Stage 2 complete: Active operations with bookings');
  return { roomIds, guestIds };
}

// ============================================================
// STAGE 3: FULL OPERATIONS (consultations, agents, etc.)
// ============================================================

async function stage3() {
  log('─────────────────────────────────────');
  log('STAGE 3: Full Operations');
  log('─────────────────────────────────────');
  
  // Doctors
  const doctors = [
    { name: 'Devan Nair', spec: '["General Health", "Eye Health"]', online: true, onsite: true },
    { name: 'Mohan Iyer', spec: '["General Health"]', online: true, onsite: true },
    { name: 'Kiran Das', spec: '["General Health", "Gut Health"]', online: true, onsite: true },
    { name: 'Gopal Rao', spec: '["General Health"]', online: true, onsite: false },
    { name: 'Ravi Pillai', spec: '["General Health", "Skin Health"]', online: true, onsite: true },
    { name: 'Hari Shankar', spec: '["Cancer", "Autoimmune"]', online: true, onsite: true },
    { name: 'Meera Joshi', spec: '["General Health"]', online: true, onsite: true },
    { name: 'Leela Kurup', spec: '["Digestive", "Womens Health"]', online: true, onsite: false },
  ];
  
  log(`Creating ${doctors.length} doctors...`);
  const doctorIds = {};
  for (const d of doctors) {
    const r = await db.query(
      `INSERT INTO doctors (full_name, specializations, is_available_online, is_available_onsite) VALUES ($1,$2,$3,$4) RETURNING id`,
      [d.name, d.spec, d.online, d.onsite]
    );
    doctorIds[d.name] = r.rows[0].id;
  }
  
  // Consultation Types
  const consTypes = [
    { name: 'Initial Full Online Consultation', code: 'INITIAL', duration: 30, feeInr: 1000, feeUsd: 95 },
    { name: 'Follow Up Consultation', code: 'FOLLOWUP', duration: 30, feeInr: 500, feeUsd: 60 },
    { name: 'Free 15-Minute Chat', code: 'FREE', duration: 15, feeInr: 0, feeUsd: 0 },
  ];
  
  log(`Creating ${consTypes.length} consultation types...`);
  const typeIds = {};
  for (const t of consTypes) {
    const r = await db.query(
      `INSERT INTO consultation_types (name, code, duration_minutes, fee_inr, fee_usd) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [t.name, t.code, t.duration, t.feeInr, t.feeUsd]
    );
    typeIds[t.code] = r.rows[0].id;
  }
  
  // Doctor Availability
  log('Creating doctor availability schedules...');
  for (const name in doctorIds) {
    const id = doctorIds[name];
    // Mon-Fri availability
    for (let day = 1; day <= 5; day++) {
      await db.query(
        `INSERT INTO doctor_availability (doctor_id, day_of_week, start_time, end_time) VALUES ($1,$2,$3,$4)`,
        [id, day, '09:00', '17:00']
      );
    }
  }
  
  // Create some consultations
  const consultations = [
    { doctor: 'Devan Nair', type: 'INITIAL', date: -3, time: '10:00', status: 'completed' },
    { doctor: 'Kiran Das', type: 'INITIAL', date: -2, time: '11:00', status: 'completed' },
    { doctor: 'Ravi Pillai', type: 'FOLLOWUP', date: 1, time: '14:00', status: 'scheduled' },
    { doctor: 'Hari Shankar', type: 'INITIAL', date: 2, time: '10:00', status: 'scheduled' },
    { doctor: 'Meera Joshi', type: 'FOLLOWUP', date: 3, time: '15:00', status: 'scheduled' },
  ];
  
  log(`Creating ${consultations.length} consultations...`);
  for (const c of consultations) {
    const doctorId = doctorIds[c.doctor];
    const typeId = typeIds[c.type];
    
    await db.query(
      `INSERT INTO consultations (consultation_reference, doctor_id, consultation_type_id, consultation_date, start_time, status, guest_name, guest_email, fee_inr)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [`CON-2026-${1000 + consultations.indexOf(c)}`, doctorId, typeId, dateStr(c.date), c.time, c.status, 'Guest ' + consultations.indexOf(c), 'guest' + consultations.indexOf(c) + '@email.com', c.type === 'INITIAL' ? 1000 : 500]
    );
  }
  
  // Free Sessions
  log('Creating free session requests...');
  const freeSessions = [
    { name: 'Anna Brown', email: 'anna.brown@email.com', health: 'Chronic fatigue, want to understand treatment options' },
    { name: 'David Wilson', email: 'david.wilson@email.com', health: 'Digestive issues, considering Panchakarma' },
    { name: 'Maria Garcia', email: 'maria.garcia@email.com', health: 'Anxiety and stress management' },
  ];
  
  for (const s of freeSessions) {
    await db.query(
      `INSERT INTO free_sessions (guest_name, guest_email, health_issue_summary, status) VALUES ($1,$2,$3,$4)`,
      [s.name, s.email, s.health, 'pending']
    );
  }
  
  // Agents
  const agents = [
    { name: 'Saji Kumar', company: 'Travel Connect' },
    { name: 'Rajesh Menon', company: 'Ayur Tours' },
    { name: 'Anil George', company: 'Heal Way' },
    { name: 'Shaji KP', company: 'Wellness Travel' },
    { name: 'Bijoy Thomas', company: 'Thomas Tours' },
  ];
  
  log(`Creating ${agents.length} agents...`);
  for (const a of agents) {
    await db.query(
      `INSERT INTO agents (name, company_name, commission_percent) VALUES ($1,$2,$10)`,
      [a.name, a.company, 10]
    );
  }
  
  // Booking Channels
  const channels = [
    { name: 'Website', code: 'WEB' },
    { name: 'Phone', code: 'PHONE' },
    { name: 'WhatsApp', code: 'WA' },
    { name: 'Email', code: 'EMAIL' },
    { name: 'Agents', code: 'AGENT' },
  ];
  
  log(`Creating ${channels.length} booking channels...`);
  for (const c of channels) {
    await db.query(
      `INSERT INTO booking_channels (name, code, sort_order) VALUES ($1,$2,$3)`,
      [c.name, c.code, channels.indexOf(c) + 1]
    );
  }
  
  // Housekeeping status
  log('Creating housekeeping records...');
  const rooms = await db.query('SELECT id, room_number FROM rms_rooms LIMIT 20');
  for (const room of rooms.rows) {
    const statuses = ['ready', 'ready', 'ready', 'dirty', 'inspected'];
    const status = statuses[Math.floor(Math.random() * statuses.length)];
    if (status !== 'ready') {
      await db.query(
        `INSERT INTO room_housekeeping (room_id, status, notes) VALUES ($1,$2,$3)`,
        [room.id, status, status === 'dirty' ? 'Guest checkout - cleaning needed' : 'Inspected and ready']
      );
    }
  }
  
  log('Stage 3 complete: Full operations with consultations, agents, housekeeping');
}

// ============================================================
// MAIN
// ============================================================

async function main() {
  log(`Starting Room Management seed (stage = ${STAGE})`);
  
  if (!process.env.DATABASE_URL) {
    console.error('[SEED ERROR] DATABASE_URL is not set');
    process.exit(1);
  }
  
  if (STAGE === 'reset') {
    await resetRoomData();
    await db.end();
    return;
  }
  
  try {
    // Stage 1: Basic Setup
    const { propIds, catIds } = await stage1();
    
    if (STAGE >= 2) {
      // Stage 2: Active Operations
      await stage2(propIds, catIds);
    }
    
    if (STAGE >= 3) {
      // Stage 3: Full Operations
      await stage3();
    }
    
    log('');
    log('─────────────────────────────────────');
    log('Room Management seed complete!');
    log(`Stage: ${STAGE}`);
    log('');
    log('To test the system:');
    log('  Guest booking: /book.html');
    log('  Staff admin:    /admin_rooms.html');
    log('  API:         /api/v1/roomsys/*');
    log('─────────────────────────────────────');
    
  } catch (err) {
    console.error(`[SEED ERROR] ${err.message}`);
    console.error(err.stack);
  }
  
  await db.end();
}

main();