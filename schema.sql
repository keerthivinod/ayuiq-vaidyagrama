-- ============================================================
-- Vaidyagrama Admissions Intelligence Agent — Complete Database Schema
-- Version 3.0 — Incorporates System Prompt + Patient Relations SOP
-- ============================================================

-- Clean up existing types (dev only)
DROP TYPE IF EXISTS persona_type CASCADE;
DROP TYPE IF EXISTS priority_level CASCADE;
DROP TYPE IF EXISTS case_status CASCADE;
DROP TYPE IF EXISTS channel_type CASCADE;
DROP TYPE IF EXISTS journey_stage CASCADE;
DROP TYPE IF EXISTS taxi_status CASCADE;
DROP TYPE IF EXISTS referral_source_type CASCADE;
DROP TYPE IF EXISTS consultation_mode CASCADE;
DROP TYPE IF EXISTS consultation_status CASCADE;
DROP TYPE IF EXISTS followup_type CASCADE;

-- ============================================================
-- ENUM TYPES
-- ============================================================

CREATE TYPE persona_type AS ENUM (
    'SERIOUS ADMISSION',
    'CONSULTATION FIRST',
    'PRICE COMPARISON',
    'GENERAL AYURVEDA INTEREST',
    'LONG TERM PLANNING'
);

CREATE TYPE priority_level AS ENUM ('HIGH', 'MEDIUM', 'LOW');

CREATE TYPE case_status AS ENUM (
    'new_inquiry',
    'awaiting_information',
    'qualified_inquiry',
    'consultation_scheduled',
    'consultation_completed',
    'awaiting_payment',
    'payment_received',
    'booking_confirmed',
    'awaiting_travel_details',
    'taxi_required',
    'taxi_booked',
    'patient_arrived',
    'orientation_pending',
    'treatment_stay',
    'discharged',
    'post_discharge_followup',
    'closed'
);

CREATE TYPE channel_type AS ENUM (
    'EMAIL',
    'WHATSAPP',
    'VOICE_CALL',
    'WEBSITE_FORM',
    'WALK_IN',
    'SOCIAL_MEDIA',
    'REFERRAL'
);

CREATE TYPE journey_stage AS ENUM (
    'inquiry',
    'admission_evaluation',
    'consultation_scheduled',
    'consultation_completed',
    'booking',
    'travel_preparation',
    'airport_pickup',
    'arrival',
    'orientation',
    'treatment_stay',
    'discharge',
    'post_discharge_followup'
);

CREATE TYPE taxi_status AS ENUM (
    'requested',
    'booked',
    'dispatched',
    'completed',
    'cancelled'
);

CREATE TYPE referral_source_type AS ENUM (
    'DIRECT',
    'WEBSITE',
    'SOCIAL_MEDIA',
    'VAIDYA_REFERRAL',
    'TRAVEL_OPERATOR',
    'OLD_PATIENT',
    'WALK_IN',
    'GOOGLE',
    'OTHER'
);

CREATE TYPE consultation_mode AS ENUM (
    'ZOOM',
    'WHATSAPP_VIDEO',
    'GOOGLE_MEET',
    'SKYPE',
    'ONSITE'
);

CREATE TYPE consultation_status AS ENUM (
    'SCHEDULED',
    'COMPLETED',
    'CANCELLED',
    'NO_SHOW'
);

CREATE TYPE followup_type AS ENUM (
    'WELFARE_CHECK',
    'ANNUAL_REMINDER',
    'MEDICINE_REQUEST',
    'CONSULTATION_FOLLOWUP',
    'GENERAL'
);

-- ============================================================
-- CORE TABLES
-- ============================================================

-- Patients (expanded per SOP Checkfront fields)
CREATE TABLE patients (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT,
    gender TEXT,
    email TEXT UNIQUE,
    phone TEXT UNIQUE,
    city TEXT,
    country TEXT,
    age INTEGER,
    emergency_contact_name TEXT,
    emergency_contact_phone TEXT,
    referred_by TEXT,
    referral_source referral_source_type DEFAULT 'DIRECT',
    medical_reports JSONB DEFAULT '[]',
    insurance_details TEXT,
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_patients_country ON patients(country);
CREATE INDEX idx_patients_referral ON patients(referral_source);

-- Cases — each inquiry becomes a case
CREATE TABLE cases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id UUID REFERENCES patients(id),
    status case_status DEFAULT 'new_inquiry',
    channel channel_type DEFAULT 'EMAIL',
    persona persona_type,
    priority priority_level DEFAULT 'MEDIUM',
    health_condition TEXT,
    arrival_request_date DATE,
    stay_duration_days INTEGER,
    expected_discharge_date DATE,
    travel_companions TEXT,
    room_number TEXT,
    rate_per_day NUMERIC,
    advance_amount NUMERIC,
    advance_date DATE,
    advance_mode TEXT,
    discount_notes TEXT,
    special_payment_instructions TEXT,
    payment_status TEXT DEFAULT 'pending',
    case_summary TEXT,
    first_response_at TIMESTAMPTZ,
    sla_breached BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_cases_status ON cases(status);
CREATE INDEX idx_cases_priority ON cases(priority);
CREATE INDEX idx_cases_patient ON cases(patient_id);
CREATE INDEX idx_cases_sla ON cases(sla_breached) WHERE sla_breached = TRUE;

-- Message History
CREATE TABLE messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id UUID REFERENCES cases(id),
    sender_type TEXT CHECK (sender_type IN ('PATIENT', 'AI', 'STAFF')),
    channel channel_type,
    content TEXT,
    metadata JSONB,
    sent_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_messages_case ON messages(case_id);

-- AI Analysis
CREATE TABLE ai_analysis (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    message_id UUID REFERENCES messages(id),
    detected_persona persona_type,
    detected_priority priority_level,
    detected_intent TEXT[],
    extracted_data JSONB,
    confidence_score FLOAT,
    analysis_raw JSONB,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Draft Replies for Approval
CREATE TABLE draft_replies (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id UUID REFERENCES cases(id),
    ai_generated_content TEXT,
    staff_edited_content TEXT,
    status TEXT CHECK (status IN ('PENDING', 'APPROVED', 'SENT', 'REJECTED')),
    approved_by UUID,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_drafts_status ON draft_replies(status);

-- Payments
CREATE TABLE payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id UUID REFERENCES cases(id),
    amount NUMERIC,
    currency TEXT DEFAULT 'INR',
    transaction_ref TEXT,
    payment_method TEXT,
    receipt_url TEXT,
    status TEXT CHECK (status IN ('DETECTED', 'VERIFIED', 'FAILED')),
    detected_at TIMESTAMPTZ DEFAULT NOW(),
    verified_at TIMESTAMPTZ,
    verified_by UUID
);

CREATE INDEX idx_payments_case ON payments(case_id);
CREATE INDEX idx_payments_status ON payments(status);

-- Booking Queue
CREATE TABLE booking_queue (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id UUID REFERENCES cases(id),
    checkfront_booking_id TEXT,
    room_id TEXT,
    status TEXT CHECK (status IN ('PENDING', 'PREPARING', 'COMPLETED')),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Staff Users
CREATE TABLE staff_users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    phone TEXT,
    role TEXT DEFAULT 'staff',
    department TEXT,
    is_active BOOLEAN DEFAULT TRUE,
    permissions JSONB DEFAULT '[]',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Conversation Context (LLM memory)
CREATE TABLE conversation_context (
    case_id UUID PRIMARY KEY REFERENCES cases(id),
    summary TEXT,
    key_facts JSONB,
    last_interaction_at TIMESTAMPTZ,
    interaction_count INTEGER DEFAULT 0,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Reply Improvements (learning feedback loop)
CREATE TABLE reply_improvements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id UUID REFERENCES cases(id),
    original_draft TEXT,
    final_version TEXT,
    edit_distance INTEGER,
    staff_feedback TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Patient Interaction Graph (analytics)
CREATE TABLE patient_interaction_graph (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id UUID REFERENCES patients(id),
    interaction_type TEXT,
    related_id UUID,
    nodes JSONB,
    edges JSONB,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- JOURNEY, TAXI, INTAKE, AUDIT TABLES
-- ============================================================

-- Digital Patient Journey — tracks stage progression
CREATE TABLE patient_journey (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id UUID REFERENCES cases(id),
    stage journey_stage NOT NULL,
    entered_at TIMESTAMPTZ DEFAULT NOW(),
    completed_at TIMESTAMPTZ,
    notes TEXT
);

CREATE INDEX idx_journey_case ON patient_journey(case_id);

-- Intake Forms — structured patient intake data
CREATE TABLE intake_forms (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id UUID REFERENCES cases(id),
    form_data JSONB NOT NULL,
    submitted_at TIMESTAMPTZ DEFAULT NOW(),
    processed BOOLEAN DEFAULT FALSE
);

-- Taxi Coordination
CREATE TABLE taxi_coordination (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id UUID REFERENCES cases(id),
    pickup_location TEXT,
    flight_number TEXT,
    arrival_datetime TIMESTAMPTZ,
    driver_name TEXT,
    driver_phone TEXT,
    status taxi_status DEFAULT 'requested',
    patient_confirmed BOOLEAN DEFAULT FALSE,
    dispatch_reminder_sent BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Audit Logs — governance layer
CREATE TABLE audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    action_type TEXT NOT NULL,
    actor TEXT,
    actor_type TEXT CHECK (actor_type IN ('SYSTEM', 'STAFF', 'AI')),
    case_id UUID REFERENCES cases(id),
    details JSONB,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_audit_case ON audit_logs(case_id);
CREATE INDEX idx_audit_action ON audit_logs(action_type);
CREATE INDEX idx_audit_time ON audit_logs(created_at DESC);

-- ============================================================
-- NEW TABLES — Consultations, Occupancy, Follow-ups, Notifications
-- ============================================================

-- Online/Onsite Consultations with Vaidyas
CREATE TABLE consultations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id UUID REFERENCES cases(id),
    patient_id UUID REFERENCES patients(id),
    vaidya_name TEXT,
    scheduled_at TIMESTAMPTZ,
    duration_minutes INTEGER DEFAULT 30,
    mode consultation_mode DEFAULT 'ZOOM',
    status consultation_status DEFAULT 'SCHEDULED',
    fee NUMERIC,
    fee_collected BOOLEAN DEFAULT FALSE,
    meeting_link TEXT,
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_consultations_case ON consultations(case_id);
CREATE INDEX idx_consultations_date ON consultations(scheduled_at);

-- Occupancy Income Chart (daily room tracking per SOP)
CREATE TABLE occupancy_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id UUID REFERENCES patients(id),
    case_id UUID REFERENCES cases(id),
    room_number TEXT NOT NULL,
    check_in DATE NOT NULL,
    check_out DATE,
    rate_per_day NUMERIC NOT NULL,
    discount_percent NUMERIC DEFAULT 0,
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_occupancy_dates ON occupancy_records(check_in, check_out);
CREATE INDEX idx_occupancy_room ON occupancy_records(room_number);

-- Post-Discharge Follow-ups
CREATE TABLE followups (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id UUID REFERENCES cases(id),
    patient_id UUID REFERENCES patients(id),
    followup_type followup_type NOT NULL,
    scheduled_date DATE,
    completed_date DATE,
    sent_via channel_type,
    content TEXT,
    response TEXT,
    forwarded_to TEXT,
    status TEXT CHECK (status IN ('PENDING', 'SENT', 'RESPONDED', 'COMPLETED', 'OVERDUE')) DEFAULT 'PENDING',
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_followups_status ON followups(status);
CREATE INDEX idx_followups_date ON followups(scheduled_date);

-- Internal Team Notifications
CREATE TABLE team_notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    recipient_role TEXT,
    recipient_id UUID REFERENCES staff_users(id),
    notification_type TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT,
    case_id UUID REFERENCES cases(id),
    is_read BOOLEAN DEFAULT FALSE,
    sent_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_notifications_read ON team_notifications(is_read) WHERE is_read = FALSE;
CREATE INDEX idx_notifications_role ON team_notifications(recipient_role);

-- Response Templates (for admissions team)
CREATE TABLE response_templates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    category TEXT,
    subject TEXT,
    body TEXT NOT NULL,
    variables JSONB DEFAULT '[]',
    is_active BOOLEAN DEFAULT TRUE,
    created_by UUID REFERENCES staff_users(id),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Automation Rules
CREATE TABLE automation_rules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    trigger_event TEXT NOT NULL,
    conditions JSONB DEFAULT '{}',
    actions JSONB NOT NULL,
    is_active BOOLEAN DEFAULT TRUE,
    run_count INTEGER DEFAULT 0,
    last_run_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Integration Configurations
CREATE TABLE integration_configs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    service_name TEXT UNIQUE NOT NULL,
    config JSONB NOT NULL DEFAULT '{}',
    is_active BOOLEAN DEFAULT FALSE,
    last_tested_at TIMESTAMPTZ,
    test_result TEXT,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- System Settings
CREATE TABLE system_settings (
    key TEXT PRIMARY KEY,
    value JSONB NOT NULL,
    description TEXT,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Insert default settings
INSERT INTO system_settings (key, value, description) VALUES
    ('sla_response_hours', '12', 'Maximum hours for first response before SLA breach'),
    ('auto_followup_days', '7', 'Days after discharge to send welfare check email'),
    ('annual_reminder_enabled', 'true', 'Whether to send annual treatment reminders'),
    ('default_currency', '"INR"', 'Default currency for payments'),
    ('taxi_reminder_hours', '3', 'Hours before arrival to send taxi confirmation reminder');

-- ============================================================
-- ROOM MANAGEMENT TABLES
-- ============================================================

-- Room Clusters
CREATE TABLE room_clusters (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    description TEXT,
    floor INTEGER,
    total_rooms INTEGER DEFAULT 0,
    is_active BOOLEAN DEFAULT TRUE,
    display_order INTEGER DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Rooms
CREATE TYPE room_level AS ENUM ('STANDARD', 'VIP', 'VVIP');
CREATE TYPE room_facing AS ENUM ('front', 'back', 'side');
CREATE TYPE room_status AS ENUM ('available', 'occupied', 'maintenance', 'reserved', 'blocked');

CREATE TABLE rooms (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    room_number TEXT UNIQUE NOT NULL,
    cluster_id UUID REFERENCES room_clusters(id),
    cluster_name TEXT,
    room_type TEXT,  -- 'standard', 'suite', 'apartment', 'nivrittigrama', etc.
    room_level room_level DEFAULT 'STANDARD',
    room_facing room_facing,
    floor INTEGER,
    max_guests INTEGER DEFAULT 2,
    amenities JSONB DEFAULT '[]',
    rate_inr NUMERIC DEFAULT 0,
    rate_usd NUMERIC DEFAULT 0,
    status room_status DEFAULT 'available',
    is_special BOOLEAN DEFAULT FALSE,
    is_active BOOLEAN DEFAULT TRUE,
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_rooms_cluster ON rooms(cluster_id);
CREATE INDEX idx_rooms_status ON rooms(status);
CREATE INDEX idx_rooms_number ON rooms(room_number);

-- Room Preferences (patient preferences for a booking)
CREATE TABLE room_preferences (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id UUID REFERENCES cases(id),
    patient_id UUID REFERENCES patients(id),
    preferred_rooms TEXT[],  -- Array of room numbers
    preferred_cluster TEXT,
    room_facing_preference room_facing,
    room_level_preference room_level DEFAULT 'STANDARD',
    room_arrangement_notes TEXT,
    storage_needs TEXT,
    special_requests TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(case_id)
);

-- Rate Masters
CREATE TABLE rate_masters (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    category TEXT NOT NULL,  -- 'rooms', 'treatments', 'laundry', 'wifi', 'taxi', 'lab', 'incidental'
    item_name TEXT NOT NULL,
    description TEXT,
    rate_inr NUMERIC NOT NULL,
    rate_usd NUMERIC DEFAULT 0,
    currency TEXT DEFAULT 'INR',
    unit TEXT,  -- 'per_day', 'per_kg', 'per_session', 'per_trip'
    is_active BOOLEAN DEFAULT TRUE,
    effective_from DATE,
    effective_to DATE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Agents / Group Leaders
CREATE TABLE agents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_name TEXT NOT NULL,
    agent_type TEXT DEFAULT 'individual',  -- 'individual', 'group_leader', 'travel_agent'
    email TEXT,
    phone TEXT,
    country TEXT,
    commission_percent NUMERIC DEFAULT 0,
    is_active BOOLEAN DEFAULT TRUE,
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Vaidyas (Doctors)
CREATE TABLE vaidyas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    role TEXT DEFAULT 'medical_officer',  -- 'medical_director', 'medical_officer'
    specialization TEXT,
    email TEXT,
    phone TEXT,
    consultation_fee_inr NUMERIC DEFAULT 500,
    consultation_fee_usd NUMERIC DEFAULT 60,
    is_active BOOLEAN DEFAULT TRUE,
    display_order INTEGER DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Consultation Slots
CREATE TABLE consultation_slots (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    vaidya_id UUID REFERENCES vaidyas(id),
    day_of_week INTEGER,  -- 0=Sunday, 1=Monday, ..., 6=saturday
    start_time TIME NOT NULL,
    end_time TIME NOT NULL,
    slot_duration_minutes INTEGER DEFAULT 30,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Consultation Bookings
CREATE TABLE consultation_bookings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id UUID REFERENCES cases(id),
    patient_id UUID REFERENCES patients(id),
    vaidya_id UUID REFERENCES vaidyas(id),
    scheduled_at TIMESTAMPTZ NOT NULL,
    duration_minutes INTEGER DEFAULT 30,
    platform TEXT DEFAULT 'zoom',  -- 'zoom', 'whatsapp_video', 'google_meet', 'onsite'
    status TEXT DEFAULT 'scheduled',  -- 'scheduled', 'completed', 'cancelled', 'no_show'
    fee_amount NUMERIC,
    fee_currency TEXT DEFAULT 'INR',
    fee_collected BOOLEAN DEFAULT FALSE,
    meeting_link TEXT,
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Patient Forms (Initial, Pre-arrival, C-Form, Check-in)
CREATE TABLE patient_forms (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    form_type TEXT NOT NULL,  -- 'initial', 'pre_arrival', 'c_form', 'checkin'
    case_id UUID REFERENCES cases(id),
    patient_id UUID REFERENCES patients(id),
    form_data JSONB NOT NULL,
    photo BYTEA,
    signature BYTEA,
    is_complete BOOLEAN DEFAULT FALSE,
    submitted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Taxi Bookings (enhanced)
CREATE TABLE taxi_bookings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id UUID REFERENCES cases(id),
    patient_id UUID REFERENCES patients(id),
    pickup_location TEXT,
    flight_number TEXT,
    arrival_datetime TIMESTAMPTZ,
    driver_name TEXT,
    driver_phone TEXT,
    vehicle_type TEXT,
    status TEXT DEFAULT 'pending',  -- 'pending', 'confirmed', 'dispatched', 'completed', 'cancelled'
    patient_confirmed BOOLEAN DEFAULT FALSE,
    confirmation_sent_to_patient BOOLEAN DEFAULT FALSE,
    confirmation_sent_at TIMESTAMPTZ,
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Email Queue (for automated sending)
CREATE TABLE email_queue (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id UUID REFERENCES cases(id),
    to_email TEXT NOT NULL,
    to_name TEXT,
    subject TEXT NOT NULL,
    body TEXT NOT NULL,
    template_name TEXT,  -- 'initial_form', 'pre_arrival', 'booking_confirmation', etc.
    status TEXT DEFAULT 'pending',  -- 'pending', 'sent', 'failed'
    sent_at TIMESTAMPTZ,
    error_message TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Report Schedules
CREATE TABLE report_schedules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    report_name TEXT NOT NULL,
    report_type TEXT NOT NULL,  -- 'occupancy', 'patients', 'consultations', etc.
    frequency TEXT DEFAULT 'daily',  -- 'daily', 'weekly', 'monthly'
    recipients JSONB DEFAULT '[]',
    is_active BOOLEAN DEFAULT TRUE,
    last_sent_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Analytics Events
CREATE TABLE analytics_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_type TEXT NOT NULL,
    case_id UUID REFERENCES cases(id),
    patient_id UUID REFERENCES patients(id),
    data JSONB,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_analytics_type ON analytics_events(event_type);
CREATE INDEX idx_analytics_time ON analytics_events(created_at);
