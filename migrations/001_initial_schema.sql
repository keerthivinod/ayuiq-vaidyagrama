-- ============================================================
-- AyuIQ Migration 001 — Initial Schema
-- Run with: node scripts/setup.js --migrate
-- ============================================================

-- Migration tracking table (must exist before all other migrations)
CREATE TABLE IF NOT EXISTS schema_migrations (
    version     TEXT PRIMARY KEY,
    applied_at  TIMESTAMPTZ DEFAULT NOW(),
    description TEXT
);

-- Prevent double-run
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM schema_migrations WHERE version = '001') THEN
    RAISE NOTICE 'Migration 001 already applied — skipping';
    RETURN;
  END IF;
END $$;

-- ============================================================
-- EXTENSIONS
-- ============================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";   -- gen_random_uuid()
CREATE EXTENSION IF NOT EXISTS "pg_trgm";    -- fuzzy text search
-- CREATE EXTENSION IF NOT EXISTS "vector";  -- enable when pgvector available (Phase 2)

-- ============================================================
-- ENUM TYPES
-- ============================================================

DO $$ BEGIN CREATE TYPE persona_type AS ENUM ('SERIOUS ADMISSION','CONSULTATION FIRST','PRICE COMPARISON','GENERAL AYURVEDA INTEREST','LONG TERM PLANNING'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE priority_level AS ENUM ('HIGH','MEDIUM','LOW'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE case_status AS ENUM ('new_inquiry','awaiting_information','qualified_inquiry','consultation_scheduled','consultation_completed','awaiting_payment','payment_received','booking_confirmed','awaiting_travel_details','taxi_required','taxi_booked','patient_arrived','orientation_pending','treatment_stay','discharged','post_discharge_followup','closed'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE channel_type AS ENUM ('EMAIL','WHATSAPP','VOICE_CALL','WEBSITE_FORM','WALK_IN','SOCIAL_MEDIA','REFERRAL','INSTAGRAM','SMS'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE journey_stage AS ENUM ('inquiry','admission_evaluation','consultation_scheduled','consultation_completed','booking','travel_preparation','airport_pickup','arrival','orientation','treatment_stay','discharge','post_discharge_followup'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE taxi_status AS ENUM ('requested','booked','dispatched','completed','cancelled'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE referral_source_type AS ENUM ('DIRECT','WEBSITE','SOCIAL_MEDIA','VAIDYA_REFERRAL','TRAVEL_OPERATOR','OLD_PATIENT','WALK_IN','GOOGLE','OTHER'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE consultation_mode AS ENUM ('ZOOM','WHATSAPP_VIDEO','GOOGLE_MEET','SKYPE','ONSITE'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE consultation_status AS ENUM ('SCHEDULED','COMPLETED','CANCELLED','NO_SHOW'); EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN CREATE TYPE followup_type AS ENUM ('WELFARE_CHECK','ANNUAL_REMINDER','MEDICINE_REQUEST','CONSULTATION_FOLLOWUP','GENERAL'); EXCEPTION WHEN duplicate_object THEN null; END $$;

-- ============================================================
-- TENANTS (Multi-hospital support)
-- ============================================================

CREATE TABLE IF NOT EXISTS tenants (
    id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::TEXT,
    name        TEXT NOT NULL,
    slug        TEXT UNIQUE NOT NULL,          -- used in subdomains: slug.ayuiq.ai
    plan        TEXT DEFAULT 'starter',        -- starter / professional / enterprise
    is_active   BOOLEAN DEFAULT TRUE,
    settings    JSONB DEFAULT '{}',
    created_at  TIMESTAMPTZ DEFAULT NOW(),
    updated_at  TIMESTAMPTZ DEFAULT NOW()
);

INSERT INTO tenants (id, name, slug, plan) VALUES ('default', 'Default Hospital', 'default', 'enterprise') ON CONFLICT DO NOTHING;

-- ============================================================
-- STAFF USERS
-- ============================================================

CREATE TABLE IF NOT EXISTS staff_users (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       TEXT REFERENCES tenants(id) DEFAULT 'default',
    name            TEXT NOT NULL,
    email           TEXT UNIQUE NOT NULL,
    phone           TEXT,
    password_hash   TEXT,
    role            TEXT DEFAULT 'admissions',
    department      TEXT,
    is_active       BOOLEAN DEFAULT TRUE,
    permissions     JSONB DEFAULT '[]',
    last_login_at   TIMESTAMPTZ,
    created_at      TIMESTAMPTZ DEFAULT NOW(),
    updated_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_staff_tenant ON staff_users(tenant_id);
CREATE INDEX IF NOT EXISTS idx_staff_role ON staff_users(role);

-- ============================================================
-- PATIENTS
-- ============================================================

CREATE TABLE IF NOT EXISTS patients (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id               TEXT REFERENCES tenants(id) DEFAULT 'default',
    name                    TEXT,
    gender                  TEXT,
    email                   TEXT UNIQUE,
    phone                   TEXT UNIQUE,
    city                    TEXT,
    country                 TEXT,
    age                     INTEGER,
    emergency_contact_name  TEXT,
    emergency_contact_phone TEXT,
    referred_by             TEXT,
    referral_source         referral_source_type DEFAULT 'DIRECT',
    medical_reports         JSONB DEFAULT '[]',
    insurance_details       TEXT,
    language_preference     TEXT DEFAULT 'en',
    notes                   TEXT,
    created_at              TIMESTAMPTZ DEFAULT NOW(),
    updated_at              TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_patients_tenant  ON patients(tenant_id);
CREATE INDEX IF NOT EXISTS idx_patients_country ON patients(country);
CREATE INDEX IF NOT EXISTS idx_patients_email   ON patients(email);

-- ============================================================
-- CASES
-- ============================================================

CREATE TABLE IF NOT EXISTS cases (
    id                           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                    TEXT REFERENCES tenants(id) DEFAULT 'default',
    patient_id                   UUID REFERENCES patients(id),
    status                       case_status DEFAULT 'new_inquiry',
    channel                      channel_type DEFAULT 'EMAIL',
    persona                      persona_type,
    priority                     priority_level DEFAULT 'MEDIUM',
    health_condition             TEXT,
    arrival_request_date         DATE,
    stay_duration_days           INTEGER,
    expected_discharge_date      DATE,
    travel_companions            TEXT,
    room_number                  TEXT,
    rate_per_day                 NUMERIC,
    advance_amount               NUMERIC,
    advance_date                 DATE,
    advance_mode                 TEXT,
    discount_notes               TEXT,
    special_payment_instructions TEXT,
    payment_status               TEXT DEFAULT 'pending',
    case_summary                 TEXT,
    first_response_at            TIMESTAMPTZ,
    sla_breached                 BOOLEAN DEFAULT FALSE,
    created_at                   TIMESTAMPTZ DEFAULT NOW(),
    updated_at                   TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cases_tenant   ON cases(tenant_id);
CREATE INDEX IF NOT EXISTS idx_cases_status   ON cases(status);
CREATE INDEX IF NOT EXISTS idx_cases_priority ON cases(priority);
CREATE INDEX IF NOT EXISTS idx_cases_patient  ON cases(patient_id);
CREATE INDEX IF NOT EXISTS idx_cases_sla      ON cases(sla_breached) WHERE sla_breached = TRUE;
CREATE INDEX IF NOT EXISTS idx_cases_arrival  ON cases(arrival_request_date) WHERE arrival_request_date IS NOT NULL;

-- ============================================================
-- MESSAGES
-- ============================================================

CREATE TABLE IF NOT EXISTS messages (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id     UUID REFERENCES cases(id),
    sender_type TEXT CHECK (sender_type IN ('PATIENT','AI','STAFF')),
    channel     channel_type,
    content     TEXT,
    metadata    JSONB,
    sent_at     TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_messages_case    ON messages(case_id);
CREATE INDEX IF NOT EXISTS idx_messages_sent_at ON messages(sent_at DESC);

-- ============================================================
-- DRAFT REPLIES
-- ============================================================

CREATE TABLE IF NOT EXISTS draft_replies (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id              UUID REFERENCES cases(id),
    ai_generated_content TEXT,
    staff_edited_content TEXT,
    status               TEXT CHECK (status IN ('PENDING','APPROVED','SENT','REJECTED')) DEFAULT 'PENDING',
    approved_by          UUID REFERENCES staff_users(id),
    created_at           TIMESTAMPTZ DEFAULT NOW(),
    updated_at           TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_drafts_status  ON draft_replies(status);
CREATE INDEX IF NOT EXISTS idx_drafts_case    ON draft_replies(case_id);

-- ============================================================
-- CONVERSATION CONTEXT (LLM Memory)
-- ============================================================

CREATE TABLE IF NOT EXISTS conversation_context (
    case_id              UUID PRIMARY KEY REFERENCES cases(id),
    summary              TEXT,
    key_facts            JSONB DEFAULT '{}',
    learned_preferences  JSONB DEFAULT '{}',
    last_interaction_at  TIMESTAMPTZ,
    interaction_count    INTEGER DEFAULT 0,
    updated_at           TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- PAYMENTS
-- ============================================================

CREATE TABLE IF NOT EXISTS payments (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id         UUID REFERENCES cases(id),
    amount          NUMERIC,
    currency        TEXT DEFAULT 'INR',
    transaction_ref TEXT,
    payment_method  TEXT,
    receipt_url     TEXT,
    status          TEXT CHECK (status IN ('DETECTED','VERIFIED','FAILED')) DEFAULT 'DETECTED',
    detected_at     TIMESTAMPTZ DEFAULT NOW(),
    verified_at     TIMESTAMPTZ,
    verified_by     UUID REFERENCES staff_users(id)
);

CREATE INDEX IF NOT EXISTS idx_payments_case   ON payments(case_id);
CREATE INDEX IF NOT EXISTS idx_payments_status ON payments(status);

-- ============================================================
-- PATIENT JOURNEY
-- ============================================================

CREATE TABLE IF NOT EXISTS patient_journey (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id      UUID REFERENCES cases(id),
    stage        journey_stage NOT NULL,
    entered_at   TIMESTAMPTZ DEFAULT NOW(),
    completed_at TIMESTAMPTZ,
    notes        TEXT
);

CREATE INDEX IF NOT EXISTS idx_journey_case ON patient_journey(case_id);

-- ============================================================
-- TAXI COORDINATION
-- ============================================================

CREATE TABLE IF NOT EXISTS taxi_coordination (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id               UUID REFERENCES cases(id),
    pickup_location       TEXT,
    flight_number         TEXT,
    arrival_datetime      TIMESTAMPTZ,
    driver_name           TEXT,
    driver_phone          TEXT,
    status                taxi_status DEFAULT 'requested',
    patient_confirmed     BOOLEAN DEFAULT FALSE,
    dispatch_reminder_sent BOOLEAN DEFAULT FALSE,
    created_at            TIMESTAMPTZ DEFAULT NOW(),
    updated_at            TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- CONSULTATIONS
-- ============================================================

CREATE TABLE IF NOT EXISTS consultations (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id          UUID REFERENCES cases(id),
    patient_id       UUID REFERENCES patients(id),
    vaidya_name      TEXT,
    scheduled_at     TIMESTAMPTZ,
    duration_minutes INTEGER DEFAULT 30,
    mode             consultation_mode DEFAULT 'ZOOM',
    status           consultation_status DEFAULT 'SCHEDULED',
    fee              NUMERIC,
    fee_collected    BOOLEAN DEFAULT FALSE,
    meeting_link     TEXT,
    notes            TEXT,
    created_at       TIMESTAMPTZ DEFAULT NOW(),
    updated_at       TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_consultations_case ON consultations(case_id);
CREATE INDEX IF NOT EXISTS idx_consultations_date ON consultations(scheduled_at);

-- ============================================================
-- OCCUPANCY
-- ============================================================

CREATE TABLE IF NOT EXISTS occupancy_records (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id       UUID REFERENCES patients(id),
    case_id          UUID REFERENCES cases(id),
    room_number      TEXT NOT NULL,
    check_in         DATE NOT NULL,
    check_out        DATE,
    rate_per_day     NUMERIC NOT NULL,
    discount_percent NUMERIC DEFAULT 0,
    notes            TEXT,
    created_at       TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_occupancy_dates ON occupancy_records(check_in, check_out);
CREATE INDEX IF NOT EXISTS idx_occupancy_room  ON occupancy_records(room_number);

-- ============================================================
-- FOLLOW-UPS
-- ============================================================

CREATE TABLE IF NOT EXISTS followups (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id        UUID REFERENCES cases(id),
    patient_id     UUID REFERENCES patients(id),
    followup_type  followup_type NOT NULL,
    scheduled_date DATE,
    completed_date DATE,
    sent_via       channel_type,
    content        TEXT,
    response       TEXT,
    forwarded_to   TEXT,
    status         TEXT CHECK (status IN ('PENDING','SENT','RESPONDED','COMPLETED','OVERDUE')) DEFAULT 'PENDING',
    created_at     TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_followups_status ON followups(status);
CREATE INDEX IF NOT EXISTS idx_followups_date   ON followups(scheduled_date);

-- ============================================================
-- TEAM NOTIFICATIONS
-- ============================================================

CREATE TABLE IF NOT EXISTS team_notifications (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    recipient_role    TEXT,
    recipient_id      UUID REFERENCES staff_users(id),
    notification_type TEXT NOT NULL,
    title             TEXT NOT NULL,
    body              TEXT,
    case_id           UUID REFERENCES cases(id),
    is_read           BOOLEAN DEFAULT FALSE,
    sent_at           TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_unread ON team_notifications(is_read) WHERE is_read = FALSE;
CREATE INDEX IF NOT EXISTS idx_notifications_role   ON team_notifications(recipient_role);

-- ============================================================
-- REPLY IMPROVEMENTS (Self-learning)
-- ============================================================

CREATE TABLE IF NOT EXISTS reply_improvements (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id        UUID REFERENCES cases(id),
    original_draft TEXT,
    final_version  TEXT,
    edit_distance  INTEGER,
    edit_type      TEXT,          -- tone_change, fact_correction, length_change, added_info
    staff_feedback TEXT,
    staff_rating   SMALLINT CHECK (staff_rating BETWEEN 1 AND 5),
    created_at     TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- RESPONSE TEMPLATES
-- ============================================================

CREATE TABLE IF NOT EXISTS response_templates (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id  TEXT REFERENCES tenants(id) DEFAULT 'default',
    name       TEXT NOT NULL,
    category   TEXT,
    subject    TEXT,
    body       TEXT NOT NULL,
    variables  JSONB DEFAULT '[]',
    is_active  BOOLEAN DEFAULT TRUE,
    created_by UUID REFERENCES staff_users(id),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- AUTOMATION RULES
-- ============================================================

CREATE TABLE IF NOT EXISTS automation_rules (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id     TEXT REFERENCES tenants(id) DEFAULT 'default',
    name          TEXT NOT NULL,
    trigger_event TEXT NOT NULL,
    conditions    JSONB DEFAULT '{}',
    actions       JSONB NOT NULL,
    is_active     BOOLEAN DEFAULT TRUE,
    run_count     INTEGER DEFAULT 0,
    last_run_at   TIMESTAMPTZ,
    created_at    TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- INTEGRATION CONFIGS
-- ============================================================

CREATE TABLE IF NOT EXISTS integration_configs (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       TEXT REFERENCES tenants(id) DEFAULT 'default',
    service_name    TEXT NOT NULL,
    config          JSONB NOT NULL DEFAULT '{}',
    is_active       BOOLEAN DEFAULT FALSE,
    last_tested_at  TIMESTAMPTZ,
    test_result     TEXT,
    updated_at      TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (tenant_id, service_name)
);

-- ============================================================
-- SYSTEM SETTINGS
-- ============================================================

CREATE TABLE IF NOT EXISTS system_settings (
    key         TEXT NOT NULL,
    tenant_id   TEXT REFERENCES tenants(id) DEFAULT 'default',
    value       JSONB NOT NULL,
    description TEXT,
    updated_at  TIMESTAMPTZ DEFAULT NOW(),
    PRIMARY KEY (key, tenant_id)
);

INSERT INTO system_settings (key, tenant_id, value, description) VALUES
    ('sla_response_hours',      'default', '12',    'Hours before SLA breach'),
    ('auto_followup_days',      'default', '7',     'Days after discharge for welfare check'),
    ('annual_reminder_enabled', 'default', 'true',  'Send annual return reminders'),
    ('default_currency',        'default', '"INR"', 'Default payment currency'),
    ('taxi_reminder_hours',     'default', '3',     'Hours before arrival for taxi reminder'),
    ('auto_approve_confidence', 'default', '0.92',  'AI confidence threshold for auto-send')
ON CONFLICT (key, tenant_id) DO NOTHING;

-- ============================================================
-- AUDIT LOGS
-- ============================================================

CREATE TABLE IF NOT EXISTS audit_logs (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   TEXT REFERENCES tenants(id) DEFAULT 'default',
    action_type TEXT NOT NULL,
    actor       TEXT,
    actor_type  TEXT CHECK (actor_type IN ('SYSTEM','STAFF','AI')),
    case_id     UUID REFERENCES cases(id),
    details     JSONB,
    created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_tenant ON audit_logs(tenant_id);
CREATE INDEX IF NOT EXISTS idx_audit_case   ON audit_logs(case_id);
CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_logs(action_type);
CREATE INDEX IF NOT EXISTS idx_audit_time   ON audit_logs(created_at DESC);

-- ============================================================
-- ANALYTICS EVENTS
-- ============================================================

CREATE TABLE IF NOT EXISTS analytics_events (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id  TEXT REFERENCES tenants(id) DEFAULT 'default',
    event_type TEXT NOT NULL,
    case_id    UUID REFERENCES cases(id),
    patient_id UUID REFERENCES patients(id),
    data       JSONB,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_analytics_type ON analytics_events(event_type);
CREATE INDEX IF NOT EXISTS idx_analytics_time ON analytics_events(created_at);

-- ============================================================
-- INTAKE FORMS
-- ============================================================

CREATE TABLE IF NOT EXISTS intake_forms (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id      UUID REFERENCES cases(id),
    form_data    JSONB NOT NULL,
    submitted_at TIMESTAMPTZ DEFAULT NOW(),
    processed    BOOLEAN DEFAULT FALSE
);

-- ============================================================
-- BOOKING QUEUE
-- ============================================================

CREATE TABLE IF NOT EXISTS booking_queue (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id               UUID REFERENCES cases(id),
    checkfront_booking_id TEXT,
    room_id               TEXT,
    status                TEXT CHECK (status IN ('PENDING','PREPARING','COMPLETED')) DEFAULT 'PENDING',
    created_at            TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- AI ANALYSIS LOG
-- ============================================================

CREATE TABLE IF NOT EXISTS ai_analysis (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    message_id        UUID REFERENCES messages(id),
    detected_persona  persona_type,
    detected_priority priority_level,
    detected_intent   TEXT[],
    extracted_data    JSONB,
    confidence_score  FLOAT,
    analysis_raw      JSONB,
    created_at        TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- PATIENT INTERACTION GRAPH (Analytics)
-- ============================================================

CREATE TABLE IF NOT EXISTS patient_interaction_graph (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id       UUID REFERENCES patients(id),
    interaction_type TEXT,
    related_id       UUID,
    nodes            JSONB,
    edges            JSONB,
    created_at       TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- Record migration applied
-- ============================================================

INSERT INTO schema_migrations (version, description)
VALUES ('001', 'Initial AyuIQ schema — all core tables with multi-tenant support')
ON CONFLICT (version) DO NOTHING;
