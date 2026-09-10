/**
 * AyuIQ — Demo dataset
 *
 * The seed for demo mode (no PostgreSQL). Two properties matter:
 *
 *   1. Every date is expressed as an offset from the day the server starts,
 *      so "arrives tomorrow" is genuinely tomorrow whenever the demo is
 *      run. The previous fixtures hardcoded March 2026 and would have
 *      shown a room booked six months in the past.
 *
 *   2. It is a *seed*, not the live data. `demo/store.js` copies it into
 *      mutable collections, so approving a draft or confirming a booking
 *      during a demo actually changes what every other screen shows.
 *
 * Shapes match what the PostgreSQL queries in routes/ return, so the same
 * client code works against demo mode and a real database.
 */

'use strict';

// ── Date helpers ────────────────────────────────────────────
const DAY_MS = 86400000;

function midnight() {
  const t = new Date();
  t.setHours(0, 0, 0, 0);
  return t;
}

/**
 * Calendar date (YYYY-MM-DD) `offset` days from today, in local time.
 *
 * Built from the local Y/M/D components rather than `toISOString()`. Local
 * midnight in any zone ahead of UTC is the *previous* day in UTC, so
 * `toISOString().slice(0, 10)` returned yesterday for every date in the
 * dataset when run in India — the hospital's own timezone. "Arriving
 * tomorrow" showed today's date, and stay lengths were a night short.
 */
function date(offset) {
  const t = midnight();
  t.setDate(t.getDate() + offset);
  const month = String(t.getMonth() + 1).padStart(2, '0');
  const day = String(t.getDate()).padStart(2, '0');
  return `${t.getFullYear()}-${month}-${day}`;
}

/** Full ISO timestamp `offset` days from today at the given local hour. */
function at(offset, hour = 10, minute = 0) {
  const t = new Date(midnight().getTime() + offset * DAY_MS);
  t.setHours(hour, minute, 0, 0);
  return t.toISOString();
}

/** ISO timestamp `mins` minutes in the past — for "14 mins ago" displays. */
function ago(mins) {
  return new Date(Date.now() - mins * 60000).toISOString();
}

const HOUR = 60;
const DAYS = 24 * HOUR;

// ── Rooms ───────────────────────────────────────────────────
// Vaidyagrama's inventory, grouped into named clusters. Rates are the
// per-night tariff before any discount.

const CLUSTERS = [
  { id: 'CL1', name: 'Tulasi Cluster', description: 'Traditional cottages around the central courtyard' },
  { id: 'CL2', name: 'Neem Cluster', description: 'Cottages bordering the herb garden' },
  { id: 'CL3', name: 'Brahmi Cluster', description: 'Suites with private verandah' },
  { id: 'CL4', name: 'Ashwagandha Cluster', description: 'Standard rooms, shared verandah' },
];

const ROOM_PLAN = [
  { cluster: 'CL1', prefix: 'Cottage', from: 1, to: 6, category: 'COTTAGE', rate: 6500, occupancy: 2 },
  { cluster: 'CL2', prefix: 'Cottage', from: 7, to: 12, category: 'COTTAGE', rate: 6500, occupancy: 2 },
  { cluster: 'CL3', prefix: 'Suite', from: 1, to: 4, category: 'SUITE', rate: 9000, occupancy: 3 },
  { cluster: 'CL4', prefix: 'Standard', from: 1, to: 8, category: 'STANDARD', rate: 4500, occupancy: 1 },
];

function buildRooms() {
  const rooms = [];
  for (const plan of ROOM_PLAN) {
    for (let n = plan.from; n <= plan.to; n++) {
      rooms.push({
        id: `R-${plan.category}-${n}`,
        room_number: `${plan.prefix} ${n}`,
        cluster_id: plan.cluster,
        cluster_name: CLUSTERS.find((c) => c.id === plan.cluster).name,
        category: plan.category,
        rate_per_day: plan.rate,
        max_occupancy: plan.occupancy,
        // Standard 8 is out for annual lime re-plastering. Keeping one
        // room unavailable proves availability checks actually exclude it.
        status: plan.prefix === 'Standard' && n === 8 ? 'MAINTENANCE' : 'AVAILABLE',
        housekeeping: 'CLEAN',     // CLEAN | DIRTY | IN_PROGRESS | IN_USE
        is_active: true,
      });
    }
  }
  return rooms;
}

// ── Cases ───────────────────────────────────────────────────
// The admissions pipeline. Statuses trace the full journey so the funnel
// on the dashboard is populated at every stage.

const CASES = [
  {
    id: 'C001', patient_id: 'P001', name: 'Margaret Sullivan', country: '🇬🇧 UK', city: 'London',
    gender: 'Female', age: 58, email: 'm.sullivan@example.co.uk', phone: '+44 7700 900123',
    health_condition: 'Chronic lower back pain, 6 years', status: 'new_inquiry', priority: 'HIGH',
    persona: 'SERIOUS ADMISSION', channel: 'WHATSAPP', referral_source: 'WEBSITE',
    initials: 'MS', color: '#8957e5', room_number: null, rate_per_day: null,
    sla_breached: false, first_response_at: null, created_at: ago(6),
    last_message_at: ago(6), arrival_request_date: date(38), stay_nights: 21,
  },
  {
    id: 'C002', patient_id: 'P002', name: 'Rolf Bauer', country: '🇩🇪 DE', city: 'Munich',
    gender: 'Male', age: 47, email: 'r.bauer@example.de', phone: '+49 170 5550142',
    health_condition: 'Stress, burnout, insomnia', status: 'qualified_inquiry', priority: 'HIGH',
    persona: 'SERIOUS ADMISSION', channel: 'EMAIL', referral_source: 'GOOGLE',
    initials: 'RB', color: '#1f6feb', room_number: null, rate_per_day: null,
    sla_breached: false, first_response_at: ago(3 * HOUR), created_at: ago(28),
    last_message_at: ago(28), arrival_request_date: date(24), stay_nights: 14,
  },
  {
    id: 'C003', patient_id: 'P003', name: 'Priya Mehta', country: '🇺🇸 US', city: 'New York',
    gender: 'Female', age: 41, email: 'priya.mehta@example.com', phone: '+1 646 555 0188',
    health_condition: 'Weight management, thyroid', status: 'awaiting_payment', priority: 'HIGH',
    persona: 'CONSULTATION FIRST', channel: 'EMAIL', referral_source: 'OLD_PATIENT',
    initials: 'PM', color: '#d29922', room_number: null, rate_per_day: null,
    sla_breached: false, first_response_at: ago(2 * DAYS), created_at: ago(4 * DAYS),
    last_message_at: ago(70), arrival_request_date: date(19), stay_nights: 14,
  },
  {
    id: 'C004', patient_id: 'P004', name: 'Akira Tanaka', country: '🇯🇵 JP', city: 'Tokyo',
    gender: 'Male', age: 52, email: 'a.tanaka@example.jp', phone: '+81 90 5550 1234',
    health_condition: 'Psoriasis, 11 years', status: 'booking_confirmed', priority: 'HIGH',
    persona: 'SERIOUS ADMISSION', channel: 'WHATSAPP', referral_source: 'VAIDYA_REFERRAL',
    initials: 'AT', color: '#238636', room_number: 'Cottage 5', rate_per_day: 6500,
    sla_breached: false, first_response_at: ago(9 * DAYS), created_at: ago(11 * DAYS),
    last_message_at: ago(3 * HOUR), arrival_request_date: date(11), stay_nights: 21,
  },
  {
    id: 'C005', patient_id: 'P005', name: 'Sophie Laurent', country: '🇫🇷 FR', city: 'Paris',
    gender: 'Female', age: 36, email: 's.laurent@example.fr', phone: '+33 6 55 01 42 88',
    health_condition: 'General enquiry — programmes and philosophy', status: 'new_inquiry', priority: 'MEDIUM',
    persona: 'GENERAL AYURVEDA INTEREST', channel: 'EMAIL', referral_source: 'SOCIAL_MEDIA',
    initials: 'SL', color: '#da3633', room_number: null, rate_per_day: null,
    sla_breached: false, first_response_at: null, created_at: ago(5 * HOUR),
    last_message_at: ago(5 * HOUR), arrival_request_date: null, stay_nights: null,
  },
  {
    id: 'C006', patient_id: 'P006', name: 'Chen Wei', country: '🇸🇬 SG', city: 'Singapore',
    gender: 'Male', age: 44, email: 'chen.wei@example.sg', phone: '+65 8555 0119',
    health_condition: 'Joint inflammation, early RA', status: 'consultation_scheduled', priority: 'MEDIUM',
    persona: 'CONSULTATION FIRST', channel: 'WHATSAPP', referral_source: 'DIRECT',
    initials: 'CW', color: '#1f6feb', room_number: null, rate_per_day: null,
    sla_breached: false, first_response_at: ago(3 * DAYS), created_at: ago(4 * DAYS),
    last_message_at: ago(8 * HOUR), arrival_request_date: date(45), stay_nights: 28,
  },
  {
    id: 'C007', patient_id: 'P007', name: 'Fatima Al-Rashid', country: '🇦🇪 UAE', city: 'Dubai',
    gender: 'Female', age: 49, email: 'f.alrashid@example.ae', phone: '+971 50 555 0143',
    health_condition: 'Type 2 diabetes management', status: 'awaiting_travel_details', priority: 'HIGH',
    persona: 'SERIOUS ADMISSION', channel: 'EMAIL', referral_source: 'TRAVEL_OPERATOR',
    initials: 'FA', color: '#d29922', room_number: 'Suite 2', rate_per_day: 9000,
    sla_breached: false, first_response_at: ago(8 * DAYS), created_at: ago(10 * DAYS),
    last_message_at: ago(26 * HOUR), arrival_request_date: date(13), stay_nights: 28,
  },
  {
    id: 'C008', patient_id: 'P008', name: 'Carlos Mendoza', country: '🇲🇽 MX', city: 'Mexico City',
    gender: 'Male', age: 39, email: 'c.mendoza@example.mx', phone: '+52 55 5555 0177',
    health_condition: 'Panchakarma — comparing centres', status: 'new_inquiry', priority: 'LOW',
    persona: 'PRICE COMPARISON', channel: 'WEBSITE_FORM', referral_source: 'WEBSITE',
    initials: 'CM', color: '#8957e5', room_number: null, rate_per_day: null,
    sla_breached: true, first_response_at: null, created_at: ago(15 * HOUR),
    last_message_at: ago(15 * HOUR), arrival_request_date: null, stay_nights: null,
  },
  {
    id: 'C009', patient_id: 'P009', name: 'Anke Petersen', country: '🇩🇪 DE', city: 'Berlin',
    gender: 'Female', age: 61, email: 'a.petersen@example.de', phone: '+49 170 5550188',
    health_condition: 'Osteoarthritis, both knees', status: 'taxi_booked', priority: 'HIGH',
    persona: 'SERIOUS ADMISSION', channel: 'EMAIL', referral_source: 'OLD_PATIENT',
    initials: 'AP', color: '#238636', room_number: 'Cottage 3', rate_per_day: 6500,
    sla_breached: false, first_response_at: ago(20 * DAYS), created_at: ago(22 * DAYS),
    last_message_at: ago(2 * DAYS), arrival_request_date: date(1), stay_nights: 21,
  },
  {
    id: 'C010', patient_id: 'P010', name: 'James Wright', country: '🇦🇺 AU', city: 'Melbourne',
    gender: 'Male', age: 55, email: 'j.wright@example.au', phone: '+61 4 5550 1234',
    health_condition: 'Chronic fatigue syndrome', status: 'treatment_stay', priority: 'HIGH',
    persona: 'SERIOUS ADMISSION', channel: 'WHATSAPP', referral_source: 'GOOGLE',
    initials: 'JW', color: '#1f6feb', room_number: 'Cottage 8', rate_per_day: 6500,
    sla_breached: false, first_response_at: ago(40 * DAYS), created_at: ago(42 * DAYS),
    last_message_at: ago(3 * DAYS), arrival_request_date: date(-7), stay_nights: 21,
  },
  {
    id: 'C011', patient_id: 'P011', name: 'Keiko Yamamoto', country: '🇯🇵 JP', city: 'Osaka',
    gender: 'Female', age: 46, email: 'k.yamamoto@example.jp', phone: '+81 90 5550 8877',
    health_condition: 'Eczema, chronic', status: 'discharged', priority: 'MEDIUM',
    persona: 'SERIOUS ADMISSION', channel: 'EMAIL', referral_source: 'VAIDYA_REFERRAL',
    initials: 'KY', color: '#d29922', room_number: 'Cottage 1', rate_per_day: 6500,
    sla_breached: false, first_response_at: ago(60 * DAYS), created_at: ago(62 * DAYS),
    last_message_at: ago(7 * DAYS), arrival_request_date: date(-28), stay_nights: 21,
  },
  {
    id: 'C012', patient_id: 'P012', name: 'Maria Torres', country: '🇪🇸 ES', city: 'Madrid',
    gender: 'Female', age: 53, email: 'm.torres@example.es', phone: '+34 6 5550 1234',
    health_condition: 'Rasayana / rejuvenation', status: 'post_discharge_followup', priority: 'LOW',
    persona: 'LONG TERM PLANNING', channel: 'EMAIL', referral_source: 'DIRECT',
    initials: 'MT', color: '#8957e5', room_number: 'Suite 1', rate_per_day: 9000,
    sla_breached: false, first_response_at: ago(90 * DAYS), created_at: ago(95 * DAYS),
    last_message_at: ago(14 * DAYS), arrival_request_date: date(-60), stay_nights: 27,
  },
  {
    id: 'C013', patient_id: 'P013', name: 'Ingrid Larsen', country: '🇳🇴 NO', city: 'Oslo',
    gender: 'Female', age: 50, email: 'i.larsen@example.no', phone: '+47 4555 0122',
    health_condition: 'Migraine, hormonal', status: 'payment_received', priority: 'HIGH',
    persona: 'SERIOUS ADMISSION', channel: 'EMAIL', referral_source: 'OLD_PATIENT',
    initials: 'IL', color: '#0f766e', room_number: 'Cottage 10', rate_per_day: 6500,
    sla_breached: false, first_response_at: ago(6 * DAYS), created_at: ago(7 * DAYS),
    last_message_at: ago(20 * HOUR), arrival_request_date: date(16), stay_nights: 14,
  },
  {
    id: 'C014', patient_id: 'P014', name: 'David Okonkwo', country: '🇳🇬 NG', city: 'Lagos',
    gender: 'Male', age: 43, email: 'd.okonkwo@example.ng', phone: '+234 803 555 0134',
    health_condition: 'Hypertension, lifestyle', status: 'treatment_stay', priority: 'MEDIUM',
    persona: 'SERIOUS ADMISSION', channel: 'WHATSAPP', referral_source: 'SOCIAL_MEDIA',
    initials: 'DO', color: '#da3633', room_number: 'Suite 3', rate_per_day: 9000,
    sla_breached: false, first_response_at: ago(35 * DAYS), created_at: ago(36 * DAYS),
    last_message_at: ago(2 * DAYS), arrival_request_date: date(-12), stay_nights: 28,
  },
];

// ── Draft replies awaiting approval ─────────────────────────
// Each carries the autonomy decision that produced it. That is the point
// of the approvals screen: staff see *why* the system wants a human, not
// just that it does.

const DRAFTS = [
  {
    id: 'D001', case_id: 'C001', name: 'Margaret Sullivan', country: '🇬🇧 UK',
    health_condition: 'Chronic lower back pain, 6 years', priority: 'HIGH', persona: 'SERIOUS ADMISSION',
    created_at: ago(4), status: 'PENDING',
    confidence_score: 76, autonomy_tier: 'suggest', auto_send_eligible: false,
    decision_reasons: [
      'Intent classified as clinical enquiry — never auto-sent',
      'Knowledge-base grounding: strong (4 matched articles)',
      'Draft quality: good, no hedging detected',
    ],
    ai_generated_content:
      'Dear Margaret,\n\n' +
      'Thank you for writing to Vaidyagrama. Six years of persistent back pain is a long time to carry, and I am glad you are looking into a considered approach.\n\n' +
      'Vaidyagrama is a classical Ayurveda healing village near Coimbatore. For long-standing musculoskeletal conditions our physicians usually work with a residential Panchakarma programme, because the treatments build on one another over consecutive days.\n\n' +
      'I would not want to guess at a duration or a treatment plan before one of our physicians has reviewed your history. What would help us most:\n\n' +
      '• Any imaging or specialist reports from the last two years\n' +
      '• Current medication\n' +
      '• The dates you are considering\n\n' +
      'Once we have those, we can arrange a consultation with Vaidya Devan Nair at no charge, and he will advise on whether a stay here is the right step for you.\n\n' +
      'With warm regards,\nVaidyagrama Admissions',
    tags: ['Intake form triggered', 'KB grounded', 'SLA: reply due in 6h'],
  },
  {
    id: 'D002', case_id: 'C002', name: 'Rolf Bauer', country: '🇩🇪 DE',
    health_condition: 'Stress, burnout, insomnia', priority: 'HIGH', persona: 'SERIOUS ADMISSION',
    created_at: ago(22), status: 'PENDING',
    confidence_score: 81, autonomy_tier: 'suggest', auto_send_eligible: false,
    decision_reasons: [
      'Availability quoted — pricing and inventory require staff confirmation',
      'Knowledge-base grounding: strong (5 matched articles)',
      'Patient has been replied to before; tone matched to prior thread',
    ],
    ai_generated_content:
      'Dear Rolf,\n\n' +
      'Thank you for your patience, and for sharing more about how the last two years have been.\n\n' +
      'Burnout of the kind you describe responds well to a quiet, structured residential stay, and our physicians would ordinarily suggest a minimum of fourteen nights so that the rest and the treatments have time to take effect.\n\n' +
      'We currently have cottage availability in the window you asked about. I have provisionally noted your interest but not held a room — I would rather confirm the dates with you first.\n\n' +
      'Could you let me know which of these suits you better?\n\n' +
      `• ${date(24)} to ${date(38)} (14 nights)\n` +
      `• ${date(31)} to ${date(52)} (21 nights)\n\n` +
      'With warm regards,\nVaidyagrama Admissions',
    tags: ['Qualified lead', 'Follow-up #2', 'Availability quoted'],
  },
  {
    id: 'D003', case_id: 'C005', name: 'Sophie Laurent', country: '🇫🇷 FR',
    health_condition: 'General enquiry — programmes and philosophy', priority: 'MEDIUM',
    persona: 'GENERAL AYURVEDA INTEREST', created_at: ago(3 * HOUR), status: 'PENDING',
    confidence_score: 93, autonomy_tier: 'auto_send', auto_send_eligible: true,
    decision_reasons: [
      'Intent classified as general information — eligible for auto-send',
      'Knowledge-base grounding: strong (6 matched articles)',
      'No clinical claim, no price, no date commitment in draft',
      'Held for approval: auto-send is disabled during the shadow-mode period',
    ],
    ai_generated_content:
      'Dear Sophie,\n\n' +
      'Thank you for your note, and for your interest in what we do here.\n\n' +
      'Vaidyagrama is a healing village rather than a spa or a resort. It was built to let classical Ayurveda be practised the way the texts describe: patients stay on site, follow a daily rhythm, eat food cooked for their constitution, and are seen by the same physician throughout.\n\n' +
      'The village sits on twenty-five acres near Coimbatore in Tamil Nadu. Buildings are made of mud and lime, there is no air conditioning, and the day begins early. Many guests find that part as significant as the treatments.\n\n' +
      'If you would like, I can send you the daily schedule and a description of the treatment programmes so you can see whether it suits what you are looking for.\n\n' +
      'With warm regards,\nVaidyagrama Admissions',
    tags: ['Informational', 'Auto-send eligible', 'Low urgency'],
  },
  {
    id: 'D004', case_id: 'C008', name: 'Carlos Mendoza', country: '🇲🇽 MX',
    health_condition: 'Panchakarma — comparing centres', priority: 'LOW', persona: 'PRICE COMPARISON',
    created_at: ago(45), status: 'PENDING',
    confidence_score: 58, autonomy_tier: 'escalate', auto_send_eligible: false,
    decision_reasons: [
      'Pricing question — never auto-sent',
      'SLA already breached (15 hours, threshold 12) — escalated to admissions lead',
      'Knowledge-base grounding: partial (2 matched articles)',
    ],
    ai_generated_content:
      'Dear Carlos,\n\n' +
      'Thank you for writing, and my apologies for the delay in coming back to you.\n\n' +
      'You asked how our programmes compare on cost. I would rather not give you a figure that turns out to be wrong, because the tariff depends on the room, the length of stay and the treatments the physician prescribes after assessing you.\n\n' +
      'What I can do is put you in touch with our admissions lead, who can talk you through the ranges properly and answer the comparison questions directly.\n\n' +
      'With warm regards,\nVaidyagrama Admissions',
    tags: ['⚠️ SLA breached', 'Pricing — escalated', 'Needs human'],
  },
];

// ── Payments awaiting verification ──────────────────────────

const PAYMENTS = [
  {
    id: 'PAY001', case_id: 'C004', patient: 'Akira Tanaka', country: '🇯🇵 JP',
    amount: 45000, amount_display: '₹45,000', currency: 'INR',
    ref: 'UTR892341700891', method: 'Wire Transfer', confidence: 0.96,
    detected_at: ago(3 * HOUR), status: 'DETECTED', verified_by: null, verified_at: null,
    source: 'Email — HDFC credit alert',
  },
  {
    id: 'PAY002', case_id: 'C003', patient: 'Priya Mehta', country: '🇺🇸 US',
    amount: 62500, amount_display: '₹62,500', currency: 'INR',
    ref: 'PMNT-2026-0311-889', method: 'Bank Transfer', confidence: 0.82,
    detected_at: ago(70), status: 'DETECTED', verified_by: null, verified_at: null,
    source: 'Patient message — "transfer sent this morning"',
  },
  {
    id: 'PAY003', case_id: 'C007', patient: 'Fatima Al-Rashid', country: '🇦🇪 UAE',
    amount: 1200, amount_display: '$1,200', currency: 'USD',
    ref: 'PP-TXN-4421', method: 'PayPal', confidence: 0.78, detected_at: ago(26 * HOUR),
    status: 'DETECTED', verified_by: null, verified_at: null,
    source: 'PayPal notification email',
  },
  {
    id: 'PAY004', case_id: 'C013', patient: 'Ingrid Larsen', country: '🇳🇴 NO',
    amount: 91000, amount_display: '₹91,000', currency: 'INR',
    ref: 'SWIFT-DNBANOKK-7741', method: 'Wire Transfer', confidence: 0.99,
    detected_at: ago(20 * HOUR), status: 'VERIFIED', verified_by: 'Rajan P.',
    verified_at: ago(18 * HOUR), source: 'Email — HDFC credit alert',
  },
];

// ── Airport transfers ───────────────────────────────────────

const TAXI = [
  {
    id: 'T001', case_id: 'C009', patient: 'Anke Petersen', country: '🇩🇪 DE',
    phone: '+49 170 5550188', pickup: 'Coimbatore Airport (CJB)',
    flight: 'LH 762 → AI 9876', arrival_at: at(1, 14, 30),
    driver: 'Rajesh Kumar', driver_phone: '+91 98765 43210',
    status: 'booked', fare: 1300, fare_display: '₹1,300 (~$16)',
    distance: '34 km · ~1 hour', confirmed: true, dispatched: false,
  },
  {
    id: 'T002', case_id: 'C004', patient: 'Akira Tanaka', country: '🇯🇵 JP',
    phone: '+81 90 5550 1234', pickup: 'Coimbatore Airport (CJB)',
    flight: 'SQ 528', arrival_at: at(11, 16, 15),
    driver: null, driver_phone: null,
    status: 'requested', fare: 1300, fare_display: '₹1,300 (~$16)',
    distance: '34 km · ~1 hour', confirmed: false, dispatched: false,
  },
  {
    id: 'T003', case_id: 'C007', patient: 'Fatima Al-Rashid', country: '🇦🇪 UAE',
    phone: '+971 50 555 0143', pickup: 'Kochi Airport (COK)',
    flight: 'EK 528', arrival_at: at(13, 10, 0),
    driver: null, driver_phone: null,
    status: 'requested', fare: 5000, fare_display: '₹5,000 (~$60)',
    distance: '141 km · ~3.5 hours', confirmed: false, dispatched: false,
  },
  {
    id: 'T004', case_id: 'C013', patient: 'Ingrid Larsen', country: '🇳🇴 NO',
    phone: '+47 4555 0122', pickup: 'Coimbatore Airport (CJB)',
    flight: 'QR 528 → 6E 7123', arrival_at: at(16, 8, 45),
    driver: null, driver_phone: null,
    status: 'requested', fare: 1300, fare_display: '₹1,300 (~$16)',
    distance: '34 km · ~1 hour', confirmed: false, dispatched: false,
  },
];

// ── Physicians and consultations ────────────────────────────

const VAIDYAS = [
  { id: 'V001', name: 'Vaidya Devan Nair', specialisation: 'General health, Eye health, Panchakarma', languages: 'English, Malayalam, Tamil', is_available_online: true, is_active: true },
  { id: 'V002', name: 'Vaidya Kiran Das', specialisation: 'General health, Gut health', languages: 'English, Malayalam, Hindi', is_available_online: true, is_active: true },
  { id: 'V003', name: 'Vaidya Ravi Pillai', specialisation: 'General health, Skin health', languages: 'English, Hindi, Tamil', is_available_online: true, is_active: true },
  { id: 'V004', name: 'Vaidya Hari Shankar', specialisation: 'Cancer care, Autoimmune', languages: 'English, Malayalam', is_available_online: true, is_active: true },
];

const CONSULTATIONS = [
  {
    id: 'CON001', case_id: 'C006', patient_id: 'P006', name: 'Chen Wei', country: '🇸🇬 SG',
    vaidya_id: 'V001', vaidya_name: 'Vaidya Devan Nair', scheduled_at: at(2, 10, 0),
    duration_minutes: 30, mode: 'ZOOM', status: 'SCHEDULED', fee: 2000, fee_collected: false,
    meeting_link: 'https://zoom.us/j/1234567890', notes: null,
  },
  {
    id: 'CON002', case_id: 'C001', patient_id: 'P001', name: 'Margaret Sullivan', country: '🇬🇧 UK',
    vaidya_id: 'V001', vaidya_name: 'Vaidya Devan Nair', scheduled_at: at(3, 15, 30),
    duration_minutes: 30, mode: 'GOOGLE_MEET', status: 'SCHEDULED', fee: 0, fee_collected: false,
    meeting_link: 'https://meet.google.com/abc-defg-hij', notes: 'First assessment — awaiting imaging reports.',
  },
  {
    id: 'CON003', case_id: 'C004', patient_id: 'P004', name: 'Akira Tanaka', country: '🇯🇵 JP',
    vaidya_id: 'V002', vaidya_name: 'Vaidya Kiran Das', scheduled_at: at(-6, 14, 0),
    duration_minutes: 30, mode: 'WHATSAPP_VIDEO', status: 'COMPLETED', fee: 2000, fee_collected: true,
    meeting_link: null, notes: 'Psoriasis assessment complete. 21-night Panchakarma recommended. Cleared for admission.',
  },
  {
    id: 'CON004', case_id: 'C007', patient_id: 'P007', name: 'Fatima Al-Rashid', country: '🇦🇪 UAE',
    vaidya_id: 'V003', vaidya_name: 'Vaidya Ravi Pillai', scheduled_at: at(-8, 11, 0),
    duration_minutes: 45, mode: 'GOOGLE_MEET', status: 'COMPLETED', fee: 2000, fee_collected: true,
    meeting_link: null, notes: '28-night metabolic programme recommended. HbA1c 8.1 — endocrinologist letter requested before arrival.',
  },
  {
    id: 'CON005', case_id: 'C002', patient_id: 'P002', name: 'Rolf Bauer', country: '🇩🇪 DE',
    vaidya_id: 'V001', vaidya_name: 'Vaidya Devan Nair', scheduled_at: at(4, 17, 0),
    duration_minutes: 30, mode: 'ZOOM', status: 'SCHEDULED', fee: 0, fee_collected: false,
    meeting_link: 'https://zoom.us/j/9876543210', notes: null,
  },
];

// ── In-house occupancy ──────────────────────────────────────

const OCCUPANCY = [
  {
    id: 'OC001', case_id: 'C010', patient_id: 'P010', name: 'James Wright', country: '🇦🇺 AU',
    room_number: 'Cottage 8', check_in: date(-7), check_out: null,
    rate_per_day: 6500, discount_percent: 0, days: 7, status: 'IN_HOUSE',
  },
  {
    id: 'OC002', case_id: 'C014', patient_id: 'P014', name: 'David Okonkwo', country: '🇳🇬 NG',
    room_number: 'Suite 3', check_in: date(-12), check_out: null,
    rate_per_day: 9000, discount_percent: 0, days: 12, status: 'IN_HOUSE',
  },
  {
    id: 'OC003', case_id: 'C011', patient_id: 'P011', name: 'Keiko Yamamoto', country: '🇯🇵 JP',
    room_number: 'Cottage 1', check_in: date(-28), check_out: date(-7),
    rate_per_day: 6500, discount_percent: 5, days: 21, status: 'CHECKED_OUT',
  },
  {
    id: 'OC004', case_id: 'C012', patient_id: 'P012', name: 'Maria Torres', country: '🇪🇸 ES',
    room_number: 'Suite 1', check_in: date(-60), check_out: date(-33),
    rate_per_day: 9000, discount_percent: 0, days: 27, status: 'CHECKED_OUT',
  },
  {
    id: 'OC005', case_id: 'C009', patient_id: 'P009', name: 'Anke Petersen', country: '🇩🇪 DE',
    room_number: 'Cottage 3', check_in: date(1), check_out: date(22),
    rate_per_day: 6500, discount_percent: 0, days: 21, status: 'ARRIVING',
  },

  // Guests already in residence who did not come through this admissions
  // pipeline — returning patients and direct arrivals. Without them the
  // occupancy figure reads like an empty hospital.
  { id: 'OC006', case_id: null, patient_id: 'P020', name: 'Helena Novak', country: '🇨🇿 CZ', room_number: 'Cottage 2', check_in: date(-16), check_out: null, rate_per_day: 6500, discount_percent: 10, days: 16, status: 'IN_HOUSE' },
  { id: 'OC007', case_id: null, patient_id: 'P021', name: 'Tomás Ferreira', country: '🇵🇹 PT', room_number: 'Cottage 4', check_in: date(-4), check_out: null, rate_per_day: 6500, discount_percent: 0, days: 4, status: 'IN_HOUSE' },
  { id: 'OC008', case_id: null, patient_id: 'P022', name: 'Ruth Ellison', country: '🇬🇧 UK', room_number: 'Cottage 6', check_in: date(-21), check_out: null, rate_per_day: 6500, discount_percent: 0, days: 21, status: 'IN_HOUSE' },
  { id: 'OC009', case_id: null, patient_id: 'P023', name: 'Meera Krishnan', country: '🇮🇳 IN', room_number: 'Cottage 7', check_in: date(-9), check_out: null, rate_per_day: 6500, discount_percent: 15, days: 9, status: 'IN_HOUSE' },
  { id: 'OC010', case_id: null, patient_id: 'P024', name: 'Lars Andersen', country: '🇩🇰 DK', room_number: 'Cottage 9', check_in: date(-2), check_out: null, rate_per_day: 6500, discount_percent: 0, days: 2, status: 'IN_HOUSE' },
  { id: 'OC011', case_id: null, patient_id: 'P025', name: 'Beatrice Rossi', country: '🇮🇹 IT', room_number: 'Suite 4', check_in: date(-18), check_out: null, rate_per_day: 9000, discount_percent: 0, days: 18, status: 'IN_HOUSE' },
  { id: 'OC012', case_id: null, patient_id: 'P026', name: 'Ahmed Siddiqui', country: '🇵🇰 PK', room_number: 'Standard 1', check_in: date(-11), check_out: null, rate_per_day: 4500, discount_percent: 0, days: 11, status: 'IN_HOUSE' },
  { id: 'OC013', case_id: null, patient_id: 'P027', name: 'Grace Mwangi', country: '🇰🇪 KE', room_number: 'Standard 2', check_in: date(-6), check_out: null, rate_per_day: 4500, discount_percent: 0, days: 6, status: 'IN_HOUSE' },
  { id: 'OC014', case_id: null, patient_id: 'P028', name: 'Yusuf Demir', country: '🇹🇷 TR', room_number: 'Standard 4', check_in: date(-14), check_out: null, rate_per_day: 4500, discount_percent: 5, days: 14, status: 'IN_HOUSE' },
  { id: 'OC015', case_id: null, patient_id: 'P029', name: 'Claudia Reyes', country: '🇨🇱 CL', room_number: 'Standard 6', check_in: date(-1), check_out: null, rate_per_day: 4500, discount_percent: 0, days: 1, status: 'IN_HOUSE' },
];

// ── Post-discharge follow-ups ───────────────────────────────

const FOLLOWUPS = [
  {
    id: 'FU001', case_id: 'C011', patient_id: 'P011', name: 'Keiko Yamamoto', country: '🇯🇵 JP',
    email: 'k.yamamoto@example.jp', followup_type: 'WELFARE_CHECK', scheduled_date: date(0),
    status: 'PENDING', content: 'Seven-day welfare check after 21-night stay for chronic eczema.',
    forwarded_to: null,
  },
  {
    id: 'FU002', case_id: 'C012', patient_id: 'P012', name: 'Maria Torres', country: '🇪🇸 ES',
    email: 'm.torres@example.es', followup_type: 'ANNUAL_REMINDER', scheduled_date: date(305),
    status: 'PENDING', content: 'Annual rasayana reminder — last stay concluded ' + date(-33) + '.',
    forwarded_to: null,
  },
  {
    id: 'FU003', case_id: 'C011', patient_id: 'P011', name: 'Keiko Yamamoto', country: '🇯🇵 JP',
    email: 'k.yamamoto@example.jp', followup_type: 'MEDICINE_REQUEST', scheduled_date: date(-3),
    status: 'SENT', content: 'Patient requested a repeat of the herbal prescription issued at discharge.',
    forwarded_to: 'Pharmacy / Vaidya Kiran Das',
  },
  {
    id: 'FU004', case_id: 'C010', patient_id: 'P010', name: 'James Wright', country: '🇦🇺 AU',
    email: 'j.wright@example.au', followup_type: 'MID_STAY_REVIEW', scheduled_date: date(2),
    status: 'PENDING', content: 'Mid-stay physician review, day 10 of 21.',
    forwarded_to: null,
  },
];

// ── Staff ───────────────────────────────────────────────────

const STAFF = [
  { id: 'S001', name: 'Vaidya Devan Nair', email: 'ramesh@vaidyagrama.com', phone: '+91 99999 11111', role: 'medical_director', role_label: 'Medical Director', department: 'medical', is_active: true },
  { id: 'S002', name: 'Vaidya Kiran Das', email: 'suresh@vaidyagrama.com', phone: '+91 99999 22222', role: 'physician', role_label: 'Medical Officer', department: 'medical', is_active: true },
  { id: 'S003', name: 'Priya Nair', email: 'priya@vaidyagrama.com', phone: '+91 99999 33333', role: 'admissions_lead', role_label: 'Admissions Lead', department: 'admissions', is_active: true },
  { id: 'S004', name: 'Lakshmi R.', email: 'lakshmi@vaidyagrama.com', phone: '+91 99999 44444', role: 'patient_relations', role_label: 'Patient Relations', department: 'admissions', is_active: true },
  { id: 'S005', name: 'Rajan P.', email: 'rajan@vaidyagrama.com', phone: '+91 99999 55555', role: 'accounts', role_label: 'Accounts Manager', department: 'accounts', is_active: true },
  { id: 'S006', name: 'Sita K.', email: 'sita@vaidyagrama.com', phone: '+91 99999 66666', role: 'reception', role_label: 'Reception Lead', department: 'reception', is_active: true },
  { id: 'S007', name: 'Vaidya Ravi Pillai', email: 'anjali@vaidyagrama.com', phone: '+91 99999 77777', role: 'physician', role_label: 'Medical Officer', department: 'medical', is_active: true },
];

// ── Notifications ───────────────────────────────────────────

const NOTIFICATIONS = [
  { id: 'N001', recipient_role: 'admissions', notification_type: 'sla_breach', priority: 'HIGH', title: '⚠️ SLA breached — Carlos Mendoza', body: 'No reply sent in 15 hours. Threshold is 12.', case_id: 'C008', is_read: false, sent_at: ago(3 * HOUR) },
  { id: 'N002', recipient_role: 'accounts', notification_type: 'payment_detected', priority: 'HIGH', title: '💳 Payment detected — Akira Tanaka', body: '₹45,000 wire transfer, UTR892341700891. Confidence 96%.', case_id: 'C004', is_read: false, sent_at: ago(3 * HOUR) },
  { id: 'N003', recipient_role: 'reception', notification_type: 'upcoming_arrival', priority: 'HIGH', title: '🏥 Arriving tomorrow — Anke Petersen', body: 'LH 762 → AI 9876, lands 14:30 IST. Cottage 3. Taxi booked, driver Rajesh Kumar.', case_id: 'C009', is_read: false, sent_at: ago(2 * HOUR) },
  { id: 'N004', recipient_role: 'medical', notification_type: 'consultation_scheduled', priority: 'NORMAL', title: '🩺 Consultation in 2 days — Chen Wei', body: 'Zoom with Vaidya Devan Nair, 10:00 IST.', case_id: 'C006', is_read: true, sent_at: ago(26 * HOUR) },
  { id: 'N005', recipient_role: 'admissions', notification_type: 'followup_due', priority: 'NORMAL', title: '📬 Follow-up due today — Keiko Yamamoto', body: 'Seven-day welfare check after discharge.', case_id: 'C011', is_read: false, sent_at: ago(7 * HOUR) },
  { id: 'N006', recipient_role: 'admissions', notification_type: 'escalation', priority: 'HIGH', title: '🚨 Draft escalated — Carlos Mendoza', body: 'Pricing enquiry. Confidence 58%. Needs a human reply.', case_id: 'C008', is_read: false, sent_at: ago(45) },
];

// ── Audit trail ─────────────────────────────────────────────

const AUDIT = [
  { id: 'A001', action_type: 'message_received', actor: 'AI System', actor_type: 'AI', case_id: 'C001', patient: 'Margaret Sullivan', details: 'WhatsApp message classified: SERIOUS ADMISSION / HIGH priority', created_at: ago(6), icon: '🤖' },
  { id: 'A002', action_type: 'draft_generated', actor: 'AI System', actor_type: 'AI', case_id: 'C001', patient: 'Margaret Sullivan', details: 'Draft generated, confidence 76%, tier: suggest', created_at: ago(4), icon: '✍️' },
  { id: 'A003', action_type: 'escalation', actor: 'AI System', actor_type: 'AI', case_id: 'C008', patient: 'Carlos Mendoza', details: 'Pricing enquiry escalated — confidence 58%, below auto-send floor', created_at: ago(45), icon: '🚨' },
  { id: 'A004', action_type: 'payment_detected', actor: 'AI System', actor_type: 'AI', case_id: 'C004', patient: 'Akira Tanaka', details: 'UTR892341700891 · ₹45,000 · confidence 96%', created_at: ago(3 * HOUR), icon: '💳' },
  { id: 'A005', action_type: 'sla_breach', actor: 'Scheduler', actor_type: 'SYSTEM', case_id: 'C008', patient: 'Carlos Mendoza', details: '15 hours elapsed, threshold 12 — admissions notified', created_at: ago(3 * HOUR), icon: '⚠️' },
  { id: 'A006', action_type: 'payment_verified', actor: 'Rajan P.', actor_type: 'STAFF', case_id: 'C013', patient: 'Ingrid Larsen', details: '₹91,000 verified against bank statement', created_at: ago(18 * HOUR), icon: '✅' },
  { id: 'A007', action_type: 'consultation_scheduled', actor: 'Priya Nair', actor_type: 'STAFF', case_id: 'C006', patient: 'Chen Wei', details: 'Zoom with Vaidya Devan Nair', created_at: ago(26 * HOUR), icon: '🩺' },
  { id: 'A008', action_type: 'taxi_confirmed', actor: 'Sita K.', actor_type: 'STAFF', case_id: 'C009', patient: 'Anke Petersen', details: 'Driver Rajesh Kumar assigned, CJB pickup 14:30', created_at: ago(2 * DAYS), icon: '🚕' },
  { id: 'A009', action_type: 'discharge', actor: 'Vaidya Kiran Das', actor_type: 'STAFF', case_id: 'C011', patient: 'Keiko Yamamoto', details: '21-night stay completed, discharge summary issued', created_at: ago(7 * DAYS), icon: '🏥' },
  { id: 'A010', action_type: 'phi_access', actor: 'Priya Nair', actor_type: 'STAFF', case_id: 'C007', patient: 'Fatima Al-Rashid', details: 'Medical report viewed — logged for DPDP audit', created_at: ago(5 * HOUR), icon: '🔒' },
];

// ── Configuration surfaces ──────────────────────────────────

const TEMPLATES = [
  { id: 'TPL001', name: 'Initial Inquiry Response', category: 'inquiry', subject: 'Welcome to Vaidyagrama', body: 'Dear {{patient_name}},\n\nThank you for reaching out to Vaidyagrama...', variables: ['patient_name', 'health_condition'], is_active: true, used_count: 148 },
  { id: 'TPL002', name: 'Pre-Arrival Information', category: 'booking', subject: 'Your upcoming stay at Vaidyagrama', body: 'Dear {{patient_name}},\n\nWe are looking forward to welcoming you on {{arrival_date}}...', variables: ['patient_name', 'arrival_date', 'stay_duration', 'room_number'], is_active: true, used_count: 62 },
  { id: 'TPL003', name: 'Post-Discharge Welfare Check', category: 'followup', subject: 'How have you been?', body: 'Dear {{patient_name}},\n\nIt has been a week since you left us...', variables: ['patient_name', 'discharge_date'], is_active: true, used_count: 54 },
  { id: 'TPL004', name: 'Annual Treatment Reminder', category: 'followup', subject: 'A year on — time to return?', body: 'Dear {{patient_name}},\n\nA year has passed since your stay...', variables: ['patient_name', 'last_visit_date'], is_active: true, used_count: 31 },
  { id: 'TPL005', name: 'Rate & Advance (Internal)', category: 'internal', subject: 'Rate and advance — {{patient_name}}', body: 'Patient: {{patient_name}}\nRoom: {{room_number}}\nRate: ₹{{rate_per_day}}/night...', variables: ['patient_name', 'room_number', 'rate_per_day', 'advance_amount'], is_active: true, used_count: 77 },
  { id: 'TPL006', name: 'Consultation Confirmation', category: 'consultation', subject: 'Your consultation with {{vaidya_name}}', body: 'Dear {{patient_name}},\n\nYour consultation is confirmed for {{scheduled_at}}...', variables: ['patient_name', 'vaidya_name', 'scheduled_at', 'meeting_link'], is_active: true, used_count: 39 },
];

const AUTOMATIONS = [
  { id: 'AUT001', name: 'SLA Breach Alert', trigger_event: 'No first reply within 12 hours', conditions: {}, actions: { notify: 'admissions', mark_sla: true }, is_active: true, run_count: 14, last_run_at: ago(3 * HOUR) },
  { id: 'AUT002', name: 'Post-Discharge Welfare Email', trigger_event: '7 days after discharge', conditions: {}, actions: { send_template: 'TPL003', create_followup: 'WELFARE_CHECK' }, is_active: true, run_count: 54, last_run_at: ago(7 * HOUR) },
  { id: 'AUT003', name: 'Arrival Day Notification', trigger_event: '1 day before arrival', conditions: {}, actions: { notify: ['reception', 'medical', 'admissions'] }, is_active: true, run_count: 62, last_run_at: ago(2 * HOUR) },
  { id: 'AUT004', name: 'Payment Detection Alert', trigger_event: 'Payment signal detected in inbound message', conditions: { confidence_above: 0.5 }, actions: { notify: ['accounts', 'admissions'] }, is_active: true, run_count: 88, last_run_at: ago(3 * HOUR) },
  { id: 'AUT005', name: 'Annual Treatment Reminder', trigger_event: '1 year after discharge', conditions: {}, actions: { send_template: 'TPL004' }, is_active: true, run_count: 31, last_run_at: ago(9 * DAYS) },
  { id: 'AUT006', name: 'Taxi Confirmation Reminder', trigger_event: '3 hours before flight lands', conditions: {}, actions: { whatsapp: 'patient', notify: 'reception' }, is_active: true, run_count: 47, last_run_at: ago(2 * DAYS) },
  { id: 'AUT007', name: 'Silent Patient Re-engagement', trigger_event: 'No contact for 7 days on an open case', conditions: {}, actions: { generate_draft: true }, is_active: true, run_count: 22, last_run_at: ago(20 * HOUR) },
];

const INTEGRATIONS = [
  { id: 'INT001', service_name: 'Email (Gmail)', icon: '📧', config: { email: 'healing@punarnava.org' }, status: 'connected', is_active: true, last_tested_at: ago(30), test_result: 'OK' },
  { id: 'INT002', service_name: 'WhatsApp Business', icon: '💬', config: { phone: '+91 95855 27525' }, status: 'connected', is_active: true, last_tested_at: ago(30), test_result: 'OK' },
  { id: 'INT003', service_name: 'Language engine — patient replies', icon: '🤖', config: { note: 'Primary tier · drafts every message a patient reads' }, status: 'connected', is_active: true, last_tested_at: ago(5), test_result: 'OK' },
  { id: 'INT004', service_name: 'Triage engine — classification', icon: '⚡', config: { note: 'Fast tier · language, sentiment and intent on every inbound message' }, status: 'connected', is_active: true, last_tested_at: ago(5), test_result: 'OK' },
  { id: 'INT005', service_name: 'Room Management (built-in)', icon: '🏨', config: { note: 'Replaces Checkfront' }, status: 'connected', is_active: true, last_tested_at: ago(30), test_result: 'OK' },
  { id: 'INT006', service_name: 'Exotel (toll-free)', icon: '📞', config: { toll_free: '1800 123 2230' }, status: 'not_configured', is_active: false, last_tested_at: null, test_result: null },
  { id: 'INT007', service_name: 'PayPal', icon: '💳', config: {}, status: 'not_configured', is_active: false, last_tested_at: null, test_result: null },
  { id: 'INT008', service_name: 'Embeddings (semantic memory)', icon: '🧠', config: { note: 'No embedding provider configured — keyword recall active' }, status: 'degraded', is_active: false, last_tested_at: ago(5), test_result: 'Falling back to keyword search' },
];

const SETTINGS = [
  { key: 'sla_response_hours', label: 'SLA response time', value: '12', unit: 'hours', description: 'Maximum hours before a first reply counts as breached.' },
  { key: 'auto_followup_days', label: 'Post-discharge follow-up', value: '7', unit: 'days', description: 'Days after discharge to schedule the welfare check.' },
  { key: 'annual_reminder_enabled', label: 'Annual reminders', value: 'true', unit: '', description: 'Send annual treatment reminders to past patients.' },
  { key: 'default_currency', label: 'Default currency', value: 'INR', unit: '', description: 'Currency used for tariffs and payment records.' },
  { key: 'taxi_reminder_hours', label: 'Taxi confirmation reminder', value: '3', unit: 'hours before landing', description: 'When to message the patient their driver details.' },
  { key: 'autonomy_auto_send', label: 'Auto-send enabled', value: 'false', unit: '', description: 'Shadow mode. Every draft is held for approval regardless of confidence.' },
  { key: 'autonomy_threshold', label: 'Auto-send confidence floor', value: '85', unit: '/100', description: 'Minimum score before a draft may be sent without a human.' },
];

// ── Analytics ───────────────────────────────────────────────

const INSIGHTS = {
  conditions: [
    { health_condition: 'Back / joint pain', count: 31 },
    { health_condition: 'Stress / burnout', count: 24 },
    { health_condition: 'Metabolic / diabetes', count: 18 },
    { health_condition: 'Skin / psoriasis', count: 14 },
    { health_condition: 'Weight management', count: 13 },
    { health_condition: 'Rejuvenation', count: 9 },
  ],
  countries: [
    { country: 'United Kingdom', count: 22 }, { country: 'Germany', count: 18 },
    { country: 'United States', count: 17 }, { country: 'UAE', count: 14 },
    { country: 'Singapore', count: 11 }, { country: 'France', count: 9 },
    { country: 'Australia', count: 7 }, { country: 'Other', count: 11 },
  ],
  conversion_stages: [
    { status: 'new_inquiry', label: 'Inquiries', count: 109 },
    { status: 'qualified_inquiry', label: 'Qualified', count: 62 },
    { status: 'consultation_scheduled', label: 'Consultation booked', count: 41 },
    { status: 'awaiting_payment', label: 'Awaiting payment', count: 27 },
    { status: 'payment_received', label: 'Payment received', count: 19 },
    { status: 'booking_confirmed', label: 'Booking confirmed', count: 17 },
  ],
  referral_sources: [
    { referral_source: 'WEBSITE', count: 34 }, { referral_source: 'GOOGLE', count: 26 },
    { referral_source: 'OLD_PATIENT', count: 21 }, { referral_source: 'VAIDYA_REFERRAL', count: 16 },
    { referral_source: 'SOCIAL_MEDIA', count: 12 }, { referral_source: 'TRAVEL_OPERATOR', count: 7 },
  ],
  average_stay_days: 18.4,
  avg_response_hours: '3.8',
  sla_breaches: 1,
  ai_drafts_generated: 214,
  ai_drafts_approved_unedited: 138,
  ai_drafts_edited: 61,
  ai_drafts_rejected: 15,
};

// ── Knowledge base ──────────────────────────────────────────
// What the AI is allowed to ground answers in. Shown on the Knowledge
// screen so staff can see the source of any claim in a draft.

// Facts marked "from the templates" are taken from the patient-relations
// mail the hospital already sends. Where the seed data and the templates
// disagreed, the templates won — they are what patients have actually been
// told for years.
const KNOWLEDGE = [
  { id: 'KB01', category: 'About', question: 'What is Vaidyagrama?', answer: 'A classical Ayurveda healing village on over 40 acres in the outskirts of Coimbatore, Tamil Nadu, near the Kerala border. It is approved by the Government of India and NABH accredited. Treatment is residential; patients follow a daily rhythm and are seen by the same physician throughout their stay.', usage_count: 96 },
  { id: 'KB02', category: 'Programmes', question: 'How long should I stay?', answer: 'Three weeks is the average ideal duration, and the physicians prescribe according to the span of time a patient has. Fourteen nights is the shortest therapeutic stay; Panchakarma for chronic conditions often runs 21 to 28 nights. The physician decides after assessment.', usage_count: 84 },
  { id: 'KB03', category: 'Accommodation', question: 'What accommodation is available?', answer: 'The village works with 60 patient rooms and units. Buildings are natural construction in mud block and lime, which manages the temperature, so there is no air conditioning by design. There are nets on doors, windows and beds.', usage_count: 71 },
  { id: 'KB04', category: 'Travel', question: 'Which airport should I fly into?', answer: 'Coimbatore (CJB) is closest, an hour by road. Kochi (COK) and Chennai (MAA) are also used. The village arranges its regular taxi for airport transfers; the driver waits at the airport exit door with a board carrying the patient name.', usage_count: 68 },
  { id: 'KB05', category: 'Treatment', question: 'What is Panchakarma?', answer: 'A sequence of classical purification therapies, prescribed and supervised by a physician. It is not a massage package and is not suitable for everyone.', usage_count: 63 },
  { id: 'KB06', category: 'Food', question: 'What food is served?', answer: 'Vegetarian, cooked to each patient’s constitution and stage of treatment. Diet is part of the prescription, not a preference.', usage_count: 47 },
  { id: 'KB07', category: 'Admission', question: 'Do I need a consultation before arriving?', answer: 'Yes. Every admission is screened by a physician first, to confirm the stay is clinically appropriate. The screening consultation is free.', usage_count: 44 },
  { id: 'KB08', category: 'Visa', question: 'Do I need a medical visa?', answer: 'International patients usually need a medical eVisa. The village issues a treatment recommendation letter towards it, and the process normally takes about two to three weeks. Some patients do come on tourist visas, though a medical visa is ideal; patients are asked to check with their travel agent or embassy as well.', usage_count: 38 },
  { id: 'KB09', category: 'Family', question: 'Can a companion stay with me?', answer: 'Yes. Companions are accommodated in the same cottage where occupancy allows, at a reduced tariff, and follow the village routine.', usage_count: 29 },
  { id: 'KB10', category: 'Treatment', question: 'Can I continue my existing medication?', answer: 'Do not stop any prescribed medication. Bring the full list; the physician will decide what continues alongside treatment.', usage_count: 26 },

  // ── From the templates ────────────────────────────────────
  { id: 'KB11', category: 'Treatment', question: 'What happens on a typical day?', answer: 'There is usually only one external treatment in the treatment room each day, alongside medicines and the daily routine. The physicians repeat that the primary routine is consultations, treatments, medicines, food, sleep and rest; everything else is secondary. The full timetable is a standing answer the team sends as written.', usage_count: 22 },
  { id: 'KB12', category: 'Admission', question: 'What medical information should I send?', answer: 'Age, location, occupation, lifestyle, height and weight, bowel movements, sleep, current medication, current symptoms, past medical problems, past medication, past surgical history, reproductive history and habits, along with any reports that will be useful to the physicians.', usage_count: 21 },
  { id: 'KB13', category: 'Travel', question: 'Do I need vaccinations before travelling?', answer: 'The physicians do not generally encourage immunisation, and they leave the decision to the patient, because what matters most is that the patient is relaxed rather than stressed about it. The team sends the physicians’ standing statement on this word for word.', usage_count: 17 },
  { id: 'KB14', category: 'Accommodation', question: 'Is there air conditioning?', answer: 'No. The natural mud-block construction manages the temperature, and the campus is deliberately eco-friendly. Nets on doors, windows and beds keep insects away, and a natural repellent can be brought by anyone particularly sensitive. Ayurvedic toothpaste, soap and shampoo are available on site.', usage_count: 16 },
  { id: 'KB15', category: 'Payment', question: 'How is a booking confirmed?', answer: 'A booking is completed with an advance payment. The amount and the payment route depend on where the patient is paying from, and the details are sent by a member of the team from the hospital’s own record — never generated in a reply.', usage_count: 14 },
  { id: 'KB16', category: 'Payment', question: 'Can I claim on my Indian insurance?', answer: 'Vaidyagrama is NABH accredited, and Indian insurers such as HDFC and ICICI Lombard usually cover most expenses for Ayurveda treatment. Patients in India are encouraged to check with their provider, and the team helps with the information and process. This does not apply to patients paying from outside India.', usage_count: 12 },
];

// ── Lessons learned from staff edits ────────────────────────
//
// Two already active and one waiting for review, so the screen shows the
// loop mid-flight rather than empty. The per-patient one is what a
// coordinator taught the system about Margaret last week.

const LESSONS = [
  {
    id: 'LS001', scope: 'patient', kind: 'salutation',
    patient_id: 'P001', patient_name: 'Margaret Sullivan', case_id: 'C001',
    before: 'Dear Margaret', after: 'Dear Mrs Sullivan',
    instruction: 'Address Margaret Sullivan as "Mrs Sullivan".',
    evidence: 'Greeting changed from "Dear Margaret" to "Dear Mrs Sullivan".',
    status: 'active', proposed_by: 'reception@vaidyagrama.com',
    reviewed_by: 'admin@vaidyagrama.com',
    created_at: ago(9), reviewed_at: ago(9), applied_count: 3,
  },
  {
    id: 'LS002', scope: 'global', kind: 'sign_off',
    patient_id: null, patient_name: null, case_id: 'C005',
    before: 'With warm regards,\nVaidyagrama Admissions',
    after: 'With warm regards,\nVaidyagrama Admissions\n+91 422 2364200',
    instruction: 'Sign replies:\nWith warm regards,\nVaidyagrama Admissions\n+91 422 2364200',
    evidence: 'The admissions number was added to the sign-off on four replies.',
    status: 'active', proposed_by: 'patientcare@vaidyagrama.com',
    reviewed_by: 'admin@vaidyagrama.com',
    created_at: ago(21), reviewed_at: ago(20), applied_count: 27,
  },
  {
    id: 'LS003', scope: 'global', kind: 'phrasing',
    patient_id: null, patient_name: null, case_id: 'C002',
    before: 'our treatments', after: 'the therapies your physician prescribes',
    instruction: 'Prefer "the therapies your physician prescribes" over "our treatments".',
    evidence: 'Rewritten this way on three replies in the last fortnight.',
    status: 'proposed', proposed_by: 'patientcare@vaidyagrama.com',
    reviewed_by: null,
    created_at: ago(1), reviewed_at: null, applied_count: 0,
  },
];

module.exports = {
  date, at, ago,
  CLUSTERS, buildRooms,
  CASES, DRAFTS, PAYMENTS, TAXI, VAIDYAS, CONSULTATIONS,
  OCCUPANCY, FOLLOWUPS, STAFF, NOTIFICATIONS, AUDIT,
  TEMPLATES, AUTOMATIONS, INTEGRATIONS, SETTINGS, INSIGHTS, KNOWLEDGE, LESSONS,
};
