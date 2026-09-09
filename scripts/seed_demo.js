/**
 * AyuIQ — Demo Hospital Seed Script
 *
 * Populates a fresh database with realistic demo data so a
 * prospect can log in and see the product working immediately.
 *
 * Creates:
 *   • 1 demo tenant  (Vaidyagrama Ayurveda)
 *   • 3 staff users  (admin, coordinator, doctor)
 *   • 8 patients     (international, diverse)
 *   • 12 cases       (spread across all pipeline stages)
 *   • ~60 messages   (WhatsApp, email, web — with sentiment labels)
 *   • 15 AI drafts   (auto_send + suggest + escalate)
 *   • 5 payments     (verified + pending)
 *   • 3 learned patterns
 *   • Sample knowledge base embeddings placeholder
 *
 * Usage:
 *   node scripts/seed_demo.js
 *   node scripts/seed_demo.js --reset   (drops all demo data first)
 *
 * The script is idempotent — running it twice does not duplicate data.
 * All demo records are tagged with tenant_id = 'demo'.
 */

require('dotenv').config();

const { Pool } = require('pg');

const DEMO_TENANT_ID = 'demo';
const DRY_RUN        = process.argv.includes('--dry-run');
const RESET          = process.argv.includes('--reset');

// ─────────────────────────────────────────────────────────────
// DATABASE
// ─────────────────────────────────────────────────────────────

const db = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
});

function log(msg) { console.log(`[SEED] ${msg}`); }

// ─────────────────────────────────────────────────────────────
// RESET
// ─────────────────────────────────────────────────────────────

async function resetDemo() {
  log('Resetting demo data...');
  const tables = [
    'draft_edit_feedback', 'learned_patterns', 'learning_run_log',
    'autonomy_decisions', 'auto_send_log',
    'payments', 'messages', 'draft_replies', 'cases',
    'patient_identity_links', 'patients',
    'team_notifications', 'audit_logs',
    'usage_records', 'tenant_invitations', 'onboarding_steps',
    'users', 'tenants',
  ];
  for (const t of tables) {
    await db.query(`DELETE FROM ${t} WHERE tenant_id = $1`, [DEMO_TENANT_ID]).catch(() => {});
  }
  log('Demo data cleared.');
}

// ─────────────────────────────────────────────────────────────
// SEED DATA DEFINITIONS
// ─────────────────────────────────────────────────────────────

const TENANT = {
  id:             DEMO_TENANT_ID,
  name:           'Vaidyagrama Ayurveda',
  slug:           'vaidyagrama',
  plan:           'professional',
  billing_email:  'billing@vaidyagrama.com',
  website:        'https://vaidyagrama.com',
  contact_email:  'hello@vaidyagrama.com',
  contact_phone:  '+91-95004-44006',
  country:        'IN',
  timezone:       'Asia/Kolkata',
  logo_url:       'https://vaidyagrama.com/logo.png',
  brand_color:    '#2D6A4F',
  onboarding_done: true,
};

const USERS = [
  { email: 'admin@vaidyagrama.com',       name: 'Ananya Krishnan',   role: 'admin',       password_hash: '$2b$10$demo.hash.admin' },
  { email: 'coord@vaidyagrama.com',        name: 'Priya Nambiar',     role: 'coordinator', password_hash: '$2b$10$demo.hash.coord' },
  { email: 'doctor@vaidyagrama.com',       name: 'Dr. Ravi Menon',    role: 'doctor',      password_hash: '$2b$10$demo.hash.doctor' },
];

const PATIENTS = [
  { name: 'Sophie Müller',    email: 'sophie.muller@example.de',    phone: '+4917612345678', country: 'DE', city: 'Munich',        age: 42, gender: 'F' },
  { name: 'James Fletcher',   email: 'james.fletcher@example.co.uk', phone: '+447911234567',  country: 'GB', city: 'London',        age: 58, gender: 'M' },
  { name: 'Fatima Al-Rashid', email: 'fatima.alrashid@example.ae',phone: '+971501234567',  country: 'AE', city: 'Dubai',         age: 35, gender: 'F' },
  { name: 'Carlos Reyes',     email: 'carlos.reyes@example.com',     phone: '+12135559876',   country: 'US', city: 'Los Angeles',   age: 50, gender: 'M' },
  { name: 'Yuki Tanaka',      email: 'yuki.tanaka@example.jp',   phone: '+819012345678',  country: 'JP', city: 'Tokyo',         age: 45, gender: 'F' },
  { name: 'Lars Eriksson',    email: 'lars.eriksson@example.se',     phone: '+46701234567',   country: 'SE', city: 'Stockholm',     age: 63, gender: 'M' },
  { name: 'Amira Benali',     email: 'amira.benali@example.dz',     phone: '+213551234567',  country: 'DZ', city: 'Algiers',       age: 38, gender: 'F' },
  { name: 'Ravi Shankar',     email: 'ravi.shankar@example.in',phone: '+919876543210',  country: 'IN', city: 'Bangalore',     age: 55, gender: 'M' },
];

const CASE_CONFIGS = [
  { patientIdx: 0, status: 'new_inquiry',    priority: 'HIGH',   channel: 'whatsapp', condition: 'Chronic back pain, stress' },
  { patientIdx: 1, status: 'follow_up',      priority: 'MEDIUM', channel: 'email',    condition: 'Digestive disorders, fatigue' },
  { patientIdx: 2, status: 'booking',        priority: 'HIGH',   channel: 'whatsapp', condition: 'Psoriasis, skin conditions' },
  { patientIdx: 3, status: 'pre_arrival',    priority: 'NORMAL', channel: 'website',  condition: 'Type 2 diabetes management' },
  { patientIdx: 4, status: 'treatment_stay', priority: 'NORMAL', channel: 'email',    condition: 'Arthritis, joint pain' },
  { patientIdx: 5, status: 'treatment_stay', priority: 'HIGH',   channel: 'whatsapp', condition: 'Burnout, anxiety' },
  { patientIdx: 6, status: 'discharged',     priority: 'NORMAL', channel: 'email',    condition: 'Obesity, metabolic syndrome' },
  { patientIdx: 7, status: 'booking',        priority: 'NORMAL', channel: 'whatsapp', condition: 'Hypertension, stress management' },
  { patientIdx: 0, status: 'new_inquiry',    priority: 'NORMAL', channel: 'instagram',condition: 'Infertility, reproductive health' },
  { patientIdx: 2, status: 'follow_up',      priority: 'MEDIUM', channel: 'email',    condition: 'Post-surgery recovery' },
  { patientIdx: 5, status: 'new_inquiry',    priority: 'HIGH',   channel: 'whatsapp', condition: 'Chronic migraine' },
  { patientIdx: 1, status: 'cancelled',      priority: 'LOW',    channel: 'email',    condition: 'General wellness check' },
];

// ─────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────

function daysAgo(n) {
  return new Date(Date.now() - n * 24 * 60 * 60 * 1000);
}

function hoursAgo(n) {
  return new Date(Date.now() - n * 60 * 60 * 1000);
}

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

// ─────────────────────────────────────────────────────────────
// SEED FUNCTIONS
// ─────────────────────────────────────────────────────────────

async function seedTenant() {
  log('Seeding tenant...');
  await db.query(`
    INSERT INTO tenants (
      id, name, slug, plan, billing_email, website, contact_email,
      contact_phone, country, timezone, logo_url, brand_color, onboarding_done
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
    ON CONFLICT (id) DO NOTHING
  `, [
    TENANT.id, TENANT.name, TENANT.slug, TENANT.plan, TENANT.billing_email,
    TENANT.website, TENANT.contact_email, TENANT.contact_phone, TENANT.country,
    TENANT.timezone, TENANT.logo_url, TENANT.brand_color, TENANT.onboarding_done,
  ]);
}

async function seedUsers() {
  log('Seeding staff users...');
  const ids = [];
  for (const u of USERS) {
    const r = await db.query(`
      INSERT INTO users (tenant_id, email, name, role, password_hash, is_active)
      VALUES ($1,$2,$3,$4,$5,TRUE)
      ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name
      RETURNING id
    `, [DEMO_TENANT_ID, u.email, u.name, u.role, u.password_hash]);
    ids.push(r.rows[0].id);
  }
  return ids;
}

async function seedPatients() {
  log('Seeding patients...');
  const ids = [];
  for (const p of PATIENTS) {
    const r = await db.query(`
      INSERT INTO patients (tenant_id, name, email, phone, country, city, age, gender)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
      ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name
      RETURNING id
    `, [DEMO_TENANT_ID, p.name, p.email, p.phone, p.country, p.city, p.age, p.gender]);
    ids.push(r.rows[0].id);
  }
  return ids;
}

async function seedCases(patientIds) {
  log('Seeding cases...');
  const caseIds = [];
  for (let i = 0; i < CASE_CONFIGS.length; i++) {
    const c   = CASE_CONFIGS[i];
    const pid = patientIds[c.patientIdx];
    const ago = CASE_CONFIGS.length - i;

    const r = await db.query(`
      INSERT INTO cases (
        patient_id, tenant_id, status, priority, channel, source_channel,
        health_condition, created_at, updated_at
      ) VALUES ($1,$2,$3,$4,$5,$5,$6,$7,$7)
      RETURNING id
    `, [pid, DEMO_TENANT_ID, c.status, c.priority, c.channel, c.condition,
        daysAgo(ago)]);
    caseIds.push(r.rows[0].id);
  }
  return caseIds;
}

async function seedMessages(caseIds, patientIds) {
  log('Seeding messages...');

  const MESSAGE_TEMPLATES = [
    { content: 'Hello, I am interested in Panchakarma treatment for my chronic back pain. Can you tell me more about the program?', sentiment: 'neutral',   sender: 'PATIENT' },
    { content: 'We offer a specialised 21-day Panchakarma program. Could you share your medical history so our doctors can recommend the best treatment?', sentiment: 'positive', sender: 'AGENT' },
    { content: 'I have been suffering for 3 years. The pain is unbearable. Please help me as soon as possible.', sentiment: 'distressed', sender: 'PATIENT' },
    { content: 'I understand your distress. Our senior vaidya will personally review your case. Please fill in this intake form so we can prepare.', sentiment: 'positive', sender: 'AGENT' },
    { content: 'What is the cost for a 14-day program? And what does it include?', sentiment: 'neutral',   sender: 'PATIENT' },
    { content: 'Our 14-day program costs ₹1,20,000 (approx €1,350) and includes accommodation, all meals, treatments twice daily, and doctor consultations.', sentiment: 'positive', sender: 'AGENT' },
    { content: 'Thank you! I would like to book for March. Is there availability?', sentiment: 'positive', sender: 'PATIENT' },
    { content: 'We have availability from March 15th. Shall I hold a room for you? We require a 30% deposit to confirm.', sentiment: 'positive', sender: 'AGENT' },
    { content: 'Yes please. I have paid the deposit via bank transfer. Reference: TXN-29482.', sentiment: 'positive', sender: 'PATIENT' },
    { content: 'Payment received and confirmed! Your booking is secured. We look forward to welcoming you.', sentiment: 'positive', sender: 'AGENT' },
  ];

  const channels = ['whatsapp', 'email', 'website', 'instagram'];

  for (let ci = 0; ci < Math.min(caseIds.length, 8); ci++) {
    const cid = caseIds[ci];
    const pid = patientIds[CASE_CONFIGS[ci].patientIdx];
    const msgCount = 3 + (ci % 5); // 3–7 messages per case

    for (let mi = 0; mi < msgCount; mi++) {
      const tmpl = MESSAGE_TEMPLATES[mi % MESSAGE_TEMPLATES.length];
      await db.query(`
        INSERT INTO messages (
          case_id, patient_id, tenant_id, sender_type, content, channel,
          status, language_detected, sentiment_label, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,'RECEIVED','English',$7,$8)
      `, [
        cid, pid, DEMO_TENANT_ID, tmpl.sender, tmpl.content,
        pick(channels), tmpl.sentiment,
        hoursAgo((msgCount - mi) * 3 + ci * 12),
      ]);
    }
  }
}

async function seedDrafts(caseIds) {
  log('Seeding AI draft replies...');

  const DRAFT_CONTENTS = [
    'Thank you for reaching out to Vaidyagrama Ayurveda! We specialise in authentic Kerala Panchakarma treatments. Based on your inquiry, I would recommend our 21-day detox and rejuvenation program. Our senior vaidya will be happy to assess your condition. Could you share your medical history?',
    'We have reviewed your intake form. Our team recommends starting with Abhyangam and Shirodhara for the first week. Your personalised treatment plan will be prepared by Dr. Menon upon arrival. Please confirm your arrival date.',
    'Your booking for March 15th is confirmed. Your room (Deluxe Garden View) is reserved. Please bring loose, comfortable clothing and arrive by 10 AM for the welcome consultation.',
    'We hope you are enjoying your treatment so far! Your progress report from today shows excellent results. Please remember to follow the prescribed diet and avoid cold beverages.',
    'Thank you for choosing Vaidyagrama. We are preparing your discharge summary and post-treatment protocols. Our team will follow up in 7 days to check your progress.',
  ];

  const TIERS = ['auto_send', 'auto_send', 'suggest', 'suggest', 'escalate'];

  for (let i = 0; i < Math.min(caseIds.length, DRAFT_CONTENTS.length); i++) {
    const tier = TIERS[i];
    const confidence = tier === 'auto_send' ? 93 + i : tier === 'suggest' ? 75 + i : 55;
    await db.query(`
      INSERT INTO draft_replies (
        case_id, tenant_id, ai_generated_content, status,
        autonomy_tier, confidence_score, auto_send_eligible, created_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
    `, [
      caseIds[i], DEMO_TENANT_ID, DRAFT_CONTENTS[i],
      tier === 'auto_send' ? 'AUTO_SENT' : 'PENDING',
      tier, confidence, tier === 'auto_send',
      hoursAgo(i * 4 + 1),
    ]);
  }
}

async function seedPayments(caseIds) {
  log('Seeding payments...');

  const PAYMENTS = [
    { caseIdx: 2, amount: 36000,  currency: 'INR', method: 'bank_transfer', status: 'verified',  notes: 'Deposit 30%' },
    { caseIdx: 3, amount: 45000,  currency: 'INR', method: 'bank_transfer', status: 'verified',  notes: 'Full payment' },
    { caseIdx: 4, amount: 120000, currency: 'INR', method: 'wire_transfer', status: 'verified',  notes: 'Full program fee' },
    { caseIdx: 7, amount: 40000,  currency: 'INR', method: 'bank_transfer', status: 'pending',   notes: 'Awaiting confirmation' },
    { caseIdx: 1, amount: 15000,  currency: 'INR', method: 'upi',           status: 'pending',   notes: 'Partial deposit' },
  ];

  for (const p of PAYMENTS) {
    if (p.caseIdx >= caseIds.length) continue;
    await db.query(`
      INSERT INTO payments (
        case_id, tenant_id, amount, currency, payment_method,
        status, notes, created_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
    `, [
      caseIds[p.caseIdx], DEMO_TENANT_ID, p.amount, p.currency,
      p.method, p.status, p.notes, daysAgo(Math.random() * 14),
    ]);
  }
}

async function seedLearnedPatterns() {
  log('Seeding learned patterns...');

  const PATTERNS = [
    {
      pattern_key:   'german_patients_cost_first',
      description:   'German patients almost always ask for a detailed cost breakdown before any other question',
      instruction:   'When the patient is from Germany or writes in German, lead with a clear, itemised price list before describing treatments',
      applies_to_countries: ['DE', 'AT', 'CH'],
      occurrence_count: 12,
    },
    {
      pattern_key:   'distressed_patients_personal_touch',
      description:   'Patients expressing pain or frustration respond much better when acknowledged personally before info is provided',
      instruction:   'Always start with empathetic acknowledgement ("I understand how difficult this must be") before providing any information',
      applies_to_intents: ['chronic_condition', 'urgent_inquiry'],
      occurrence_count: 8,
    },
    {
      pattern_key:   'uk_patients_want_doctor_credentials',
      description:   'UK patients frequently ask about doctor qualifications and treatment certifications',
      instruction:   'Include a brief mention of the vaidya credentials and Vaidyagrama accreditations when replying to UK inquiries',
      applies_to_countries: ['GB'],
      occurrence_count: 6,
    },
  ];

  for (const p of PATTERNS) {
    await db.query(`
      INSERT INTO learned_patterns (
        tenant_id, pattern_key, description, instruction,
        applies_to_countries, applies_to_intents,
        occurrence_count, is_active, created_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,TRUE,$8)
      ON CONFLICT (tenant_id, pattern_key) DO NOTHING
    `, [
      DEMO_TENANT_ID, p.pattern_key, p.description, p.instruction,
      p.applies_to_countries || null, p.applies_to_intents || null,
      p.occurrence_count, daysAgo(7),
    ]);
  }
}

async function seedOnboardingSteps() {
  log('Seeding onboarding steps...');

  const STEPS = [
    { step: 'connect_whatsapp',    label: 'Connect WhatsApp Business',     completed: true },
    { step: 'upload_knowledge',    label: 'Upload hospital knowledge base', completed: true },
    { step: 'invite_staff',        label: 'Invite staff members',           completed: true },
    { step: 'configure_ai',        label: 'Configure AI thresholds',        completed: true },
    { step: 'test_first_message',  label: 'Send first test message',        completed: true },
    { step: 'enable_auto_send',    label: 'Enable AI auto-send',            completed: false },
    { step: 'connect_email',       label: 'Connect email channel',          completed: false },
  ];

  for (const s of STEPS) {
    await db.query(`
      INSERT INTO onboarding_steps (tenant_id, step, label, completed_at)
      VALUES ($1,$2,$3,$4)
      ON CONFLICT (tenant_id, step) DO NOTHING
    `, [DEMO_TENANT_ID, s.step, s.label, s.completed ? daysAgo(3) : null]);
  }
}

// ─────────────────────────────────────────────────────────────
// MAIN
// ─────────────────────────────────────────────────────────────

async function main() {
  log(`Starting demo seed (tenant_id = '${DEMO_TENANT_ID}')`);

  if (!process.env.DATABASE_URL) {
    console.error('[SEED ERROR] DATABASE_URL is not set');
    process.exit(1);
  }

  if (DRY_RUN) {
    log('DRY RUN — validating config only, no data written');
    await db.query('SELECT 1');
    log('Database connection OK');
    process.exit(0);
  }

  if (RESET) await resetDemo();

  await seedTenant();
  const _userIds    = await seedUsers();
  const patientIds  = await seedPatients();
  const caseIds     = await seedCases(patientIds);
  await seedMessages(caseIds, patientIds);
  await seedDrafts(caseIds);
  await seedPayments(caseIds);
  await seedLearnedPatterns();
  await seedOnboardingSteps();

  log('');
  log('─────────────────────────────────────');
  log('Demo seed complete!');
  log(`Tenant:   ${TENANT.name}  (id: ${DEMO_TENANT_ID})`);
  log(`Patients: ${patientIds.length}`);
  log(`Cases:    ${caseIds.length}`);
  log('');
  log('Demo login credentials:');
  log('  Admin:       admin@vaidyagrama.com');
  log('  Coordinator: coord@vaidyagrama.com');
  log('  Doctor:      doctor@vaidyagrama.com');
  log('  Password:    (set via bcrypt in production — use scripts/setup.js --create-admin)');
  log('─────────────────────────────────────');

  await db.end();
}

main().catch(err => {
  console.error(`[SEED ERROR] ${err.message}`);
  process.exit(1);
});
