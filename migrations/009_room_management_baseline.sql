-- ─────────────────────────────────────────────────────────────
-- AyuIQ — Migration 012: Room Management Baseline
--
-- The room management tables lived only in schema_room_management.sql,
-- which the migration runner never executed. `npm run migrate` therefore
-- produced a database in which every /roomsys endpoint referenced tables
-- that did not exist.
--
-- Worse, that file was not safe to run against an existing database. It
-- opened with:
--
--     DROP TYPE IF EXISTS booking_status CASCADE;
--     ... nine more DROP TYPE ... CASCADE
--
-- Dropping an enum with CASCADE drops every column using it — including
-- bookings.status — and anything depending on those columns. It also ended
-- with unconditional seed INSERTs that duplicated reference data on every
-- run. It was a one-shot bootstrap script shaped like a schema file.
--
-- This migration is the same schema made safe to re-run:
--   * no DROP statements
--   * enums created only when absent
--   * CREATE TABLE / INDEX IF NOT EXISTS
--   * seed data with ON CONFLICT DO NOTHING, so staff edits survive
--
-- Idempotent: safe to run repeatedly.
-- ─────────────────────────────────────────────────────────────

-- ============================================================
-- COMPREHENSIVE ROOM MANAGEMENT SYSTEM
-- Vaidyagrama Custom Room Management
-- Replaces Checkfront - Full Property Management
-- ============================================================

-- ============================================================
-- ENUM TYPES
-- ============================================================


DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'room_type') THEN
        CREATE TYPE room_type AS ENUM (
            'standard', 'suite', 'deluxe', 'vip', 'vvip', 'economy',
            'apartment', 'nivrittigrama', 'ekanta', 'cottage', 'villa'
        );
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'room_level') THEN
        CREATE TYPE room_level AS ENUM ('standard', 'vip', 'vvip');
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'room_facing') THEN
        CREATE TYPE room_facing AS ENUM ('front', 'back', 'side', 'garden', 'pool');
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'room_status') THEN
        CREATE TYPE room_status AS ENUM ('available', 'occupied', 'reserved', 'blocked', 'maintenance', 'checkout_pending');
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'bed_type') THEN
        CREATE TYPE bed_type AS ENUM ('single', 'double', 'twin', 'queen', 'king', 'triple', 'quad');
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'room_source') THEN
        CREATE TYPE room_source AS ENUM ('internal', 'website', 'walk_in', 'phone', 'agent', 'ota', 'corporate');
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'booking_status') THEN
        CREATE TYPE booking_status AS ENUM (
            'provisional', 'confirmed', 'checked_in', 'checked_out', 
            'cancelled', 'no_show', 'transferred', 'extended'
        );
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'booking_source') THEN
        CREATE TYPE booking_source AS ENUM (
            'direct', 'website', 'walk_in', 'phone', 'agent', 
            'ota', 'corporate', 'whatsapp', 'email'
        );
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'housekeeping_status') THEN
        CREATE TYPE housekeeping_status AS ENUM (
            'ready', 'dirty', 'inspected', 'maintenance_required', 'cleaning_in_progress'
        );
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'pricing_season') THEN
        CREATE TYPE pricing_season AS ENUM (
            'peak', 'off_peak', 'festive', 'standard'
        );
    END IF;
END $$;

-- ============================================================
-- PROPERTY/BUILDING STRUCTURE
-- ============================================================

-- Property/Building (e.g., Cluster 1, Cluster 2, Ekanta, etc.)
CREATE TABLE IF NOT EXISTS properties (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,  -- 'Cluster 1', 'Ekanta', 'Nivrittigrama', etc.
    code TEXT UNIQUE,  -- 'C1', 'EK', 'NG', etc.
    description TEXT,
    address TEXT,
    total_rooms INTEGER DEFAULT 0,
    floors INTEGER DEFAULT 1,
    is_active BOOLEAN DEFAULT TRUE,
    sort_order INTEGER DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Floors within a property
CREATE TABLE IF NOT EXISTS floors (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    property_id UUID REFERENCES properties(id) ON DELETE CASCADE,
    floor_number INTEGER NOT NULL,  -- 1, 2, 3, Ground, First
    floor_name TEXT,  -- 'Ground Floor', 'First Floor'
    total_rooms INTEGER DEFAULT 0,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- ROOMS
-- ============================================================

-- Room Categories (for reporting)
CREATE TABLE IF NOT EXISTS room_categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL UNIQUE,  -- 'Standard Room', 'Deluxe Suite'
    code TEXT UNIQUE,  -- 'STD', 'DLX'
    description TEXT,
    base_rate_inr NUMERIC DEFAULT 0,
    base_rate_usd NUMERIC DEFAULT 0,
    max_occupancy INTEGER DEFAULT 2,
    max_adults INTEGER DEFAULT 2,
    max_children INTEGER DEFAULT 1,
    bed_count INTEGER DEFAULT 1,
    bed_type bed_type DEFAULT 'double',
    room_size_sqft INTEGER,
    room_level room_level DEFAULT 'standard',
    is_active BOOLEAN DEFAULT TRUE,
    sort_order INTEGER DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Individual Rooms
CREATE TABLE IF NOT EXISTS rms_rooms (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    room_number TEXT NOT NULL,  -- '101', '201A', 'NG-4'
    property_id UUID REFERENCES properties(id),
    floor_id UUID REFERENCES floors(id),
    category_id UUID REFERENCES room_categories(id),
    
    -- Basic Info
    room_type room_type DEFAULT 'standard',
    room_level room_level DEFAULT 'standard',
    room_name TEXT,  -- 'Room 101 - Garden View'
    description TEXT,
    
    -- Location
    floor_number INTEGER,
    building_section TEXT,  -- 'East Wing', 'West Wing'
    
    -- Physical Attributes
    room_size_sqft INTEGER,
    bed_arrangements JSONB DEFAULT '[]',  -- [{'bed_number': 1, 'bed_type': 'double', 'size': 'queen'}]
    total_beds INTEGER DEFAULT 1,
    max_occupancy INTEGER DEFAULT 2,
    
    -- View/Facing
    room_facing room_facing DEFAULT 'front',
    view_description TEXT,  -- 'Garden View', 'Pool View'
    
    -- Amenities (JSON array of amenity IDs)
    amenities JSONB DEFAULT '[]',
    
    -- Directions/Notes
    directions TEXT,  -- 'First floor right wing, near staircase'
    internal_notes TEXT,  -- 'AC unit replaced Jan 2024'
    
    -- Pricing (can override category rate)
    rate_inr NUMERIC,
    rate_usd NUMERIC,
    
    -- Status
    status room_status DEFAULT 'available',
    is_active BOOLEAN DEFAULT TRUE,
    is_visible_on_website BOOLEAN DEFAULT TRUE,
    is_blocked BOOLEAN DEFAULT FALSE,
    block_reason TEXT,
    blocked_until TIMESTAMPTZ,
    
    -- Photo
    photos JSONB DEFAULT '[]',  -- [{'url': '...', 'caption': 'Main View'}]
    
    -- Metadata
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_rms_room_number ON rms_rooms(room_number);
CREATE INDEX IF NOT EXISTS idx_rms_property ON rms_rooms(property_id);
CREATE INDEX IF NOT EXISTS idx_rms_category ON rms_rooms(category_id);
CREATE INDEX IF NOT EXISTS idx_rms_status ON rms_rooms(status);

-- Room Features/Amenities Master
CREATE TABLE IF NOT EXISTS room_amenities (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL UNIQUE,  -- 'Air Conditioning', 'WiFi', 'TV'
    code TEXT,  -- 'AC', 'WIFI'
    category TEXT,  -- 'basic', 'comfort', 'entertainment', 'bathroom'
    icon TEXT,  -- Emoji for UI
    description TEXT,
    is_active BOOLEAN DEFAULT TRUE
);

-- Room Feature Assignments (Many-to-Many)
CREATE TABLE IF NOT EXISTS room_amenity_assignments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    room_id UUID REFERENCES rms_rooms(id) ON DELETE CASCADE,
    amenity_id UUID REFERENCES room_amenities(id),
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- BEDS (Detailed Bed Management)
-- ============================================================

-- Individual Beds in rooms
CREATE TABLE IF NOT EXISTS room_beds (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    room_id UUID REFERENCES rms_rooms(id) ON DELETE CASCADE,
    bed_number TEXT NOT NULL,  -- 'Bed A', 'Bed 1', 'Main Bed'
    bed_type bed_type DEFAULT 'double',
    bed_size TEXT,  -- 'Queen', 'King', 'Single'
    mattress_size TEXT,  -- '6x6', '5x6'
    is_available BOOLEAN DEFAULT TRUE,
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- DYNAMIC PRICING
-- ============================================================

-- Seasonal Pricing
CREATE TABLE IF NOT EXISTS pricing_seasons (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,  -- 'Summer 2024', 'Festive Season'
    season pricing_season DEFAULT 'standard',
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    multiplier NUMERIC DEFAULT 1.0,  -- 1.0 = no change, 1.5 = 50% extra
    description TEXT,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Day-of-Week Pricing Overrides
CREATE TABLE IF NOT EXISTS pricing_day_of_week (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    day_of_week INTEGER NOT NULL,  -- 0=Sunday, 1=Monday...6=Saturday
    category_id UUID REFERENCES room_categories(id),
    property_id UUID REFERENCES properties(id),
    multiplier NUMERIC DEFAULT 1.0,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Length-of-Stay Discounts
CREATE TABLE IF NOT EXISTS pricing_length_stay (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    min_nights INTEGER NOT NULL,
    max_nights INTEGER,
    discount_percent NUMERIC DEFAULT 0,
    category_id UUID REFERENCES room_categories(id),
    property_id UUID REFERENCES properties(id),
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Special Event Pricing
CREATE TABLE IF NOT EXISTS pricing_special (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,  -- 'New Year Eve', 'Diwali'
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    category_id UUID REFERENCES room_categories(id),
    property_id UUID REFERENCES properties(id),
    fixed_rate_inr NUMERIC,  -- Override with fixed rate
    fixed_rate_usd NUMERIC,
    minimum_nights INTEGER DEFAULT 1,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- BOOKINGS
-- ============================================================

-- Guest Master (one per guest, links to patients)
CREATE TABLE IF NOT EXISTS guests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    guest_type TEXT DEFAULT 'individual',  -- 'individual', 'corporate', 'agent'
    
    -- Personal Info
    first_name TEXT NOT NULL,
    last_name TEXT,
    full_name TEXT NOT NULL,
    email TEXT,
    phone TEXT,
    phone_country TEXT,
    whatsapp TEXT,
    date_of_birth DATE,
    gender TEXT,
    
    -- ID Verification
    id_type TEXT,  -- 'passport', 'aadhar', 'driving_license'
    id_number TEXT,
    id_expiry DATE,
    
    -- Address
    address TEXT,
    city TEXT,
    state TEXT,
    country TEXT NOT NULL,
    pincode TEXT,
    
    -- Company (for corporate bookings)
    company_name TEXT,
    company_gst TEXT,
    
    -- Agent reference
    agent_id UUID,
    
    -- Preferences
    dietary_restrictions TEXT,
    allergies TEXT,
    smoking_room_required BOOLEAN DEFAULT FALSE,
    
    -- Stats
    total_bookings INTEGER DEFAULT 0,
    total_nights INTEGER DEFAULT 0,
    total_spent NUMERIC DEFAULT 0,
    last_visit DATE,
    is_blacklisted BOOLEAN DEFAULT FALSE,
    blacklisted_reason TEXT,
    
    -- Status
    is_active BOOLEAN DEFAULT TRUE,
    notes TEXT,
    
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Room Bookings
CREATE TABLE IF NOT EXISTS bookings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_reference TEXT UNIQUE NOT NULL,  -- Generated like 'VG-2024-001'
    
    -- Guest
    guest_id UUID REFERENCES guests(id),
    guest_name TEXT NOT NULL,
    guest_email TEXT,
    guest_phone TEXT,
    guest_country TEXT,
    
    -- Room(s)
    room_id UUID REFERENCES rms_rooms(id),
    category_id UUID REFERENCES room_categories(id),
    
    -- Dates
    check_in_date DATE NOT NULL,
    check_out_date DATE NOT NULL,
    check_in_time TIMESTAMPTZ,
    check_out_time TIMESTAMPTZ,
    number_of_nights INTEGER NOT NULL,
    
    -- Guests Count
    adults INTEGER DEFAULT 1,
    children INTEGER DEFAULT 0,
    total_guests INTEGER DEFAULT 1,
    
    -- Pricing
    room_rate_inr NUMERIC NOT NULL,
    room_rate_usd NUMERIC,
    room_total_inr NUMERIC NOT NULL,
    room_total_usd NUMERIC,
    discount_amount NUMERIC DEFAULT 0,
    discount_reason TEXT,
    
    -- Add-on services
    add_ons JSONB DEFAULT '[]',  -- [{'name': 'WiFi', 'amount': 200}]
    add_ons_total NUMERIC DEFAULT 0,
    
    -- Total
    total_inr NUMERIC NOT NULL,
    total_usd NUMERIC,
    amount_paid NUMERIC DEFAULT 0,
    payment_status TEXT DEFAULT 'pending',  -- 'pending', 'partial', 'paid', 'refunded'
    payment_mode TEXT,  -- 'upi', 'card', 'cash', 'bank_transfer'
    transaction_reference TEXT,
    
    -- Source
    source booking_source DEFAULT 'direct',
    agent_id UUID,
    agent_commission NUMERIC,
    referring_guest_id UUID,  -- If referred by existing guest
    
    -- Status
    status booking_status DEFAULT 'provisional',
    provisional_until TIMESTAMPTZ,  -- Auto-cancel if not confirmed by this time
    confirmation_method TEXT,  -- 'email', 'whatsapp', 'phone'
    cancelled_at TIMESTAMPTZ,
    cancellation_reason TEXT,
    cancelled_by TEXT,
    
    -- Special Requests
    special_requests TEXT,
    arrival_info TEXT,  -- Flight details
    
    -- Check-in details
    id_verified BOOLEAN DEFAULT FALSE,
    id_proof_type TEXT,
    id_proof_number TEXT,
    emergency_contact_name TEXT,
    emergency_contact_phone TEXT,
    
    -- Internal
    booked_by TEXT,  -- Staff who created booking
    booking_notes TEXT,
    
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bookings_reference ON bookings(booking_reference);
CREATE INDEX IF NOT EXISTS idx_bookings_guest ON bookings(guest_id);
CREATE INDEX IF NOT EXISTS idx_bookings_dates ON bookings(check_in_date, check_out_date);
CREATE INDEX IF NOT EXISTS idx_bookings_status ON bookings(status);

-- Booking Room Assignments (for multi-room bookings)
CREATE TABLE IF NOT EXISTS booking_rooms (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id UUID REFERENCES bookings(id) ON DELETE CASCADE,
    room_id UUID REFERENCES rms_rooms(id),
    rate_inr NUMERIC,
    rate_usd NUMERIC,
    notes TEXT
);

-- Booking Waitlist
CREATE TABLE IF NOT EXISTS booking_waitlist (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    guest_id UUID REFERENCES guests(id),
    category_id UUID REFERENCES room_categories(id),
    property_id UUID REFERENCES properties(id),
    check_in_date DATE,
    check_out_date DATE,
    adults INTEGER DEFAULT 1,
    children INTEGER DEFAULT 0,
    priority INTEGER DEFAULT 0,  -- Higher = more priority
    status TEXT DEFAULT 'waiting',  -- 'waiting', 'notified', 'booked', 'expired'
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- OPERATIONS
-- ============================================================

-- Housekeeping Status
CREATE TABLE IF NOT EXISTS room_housekeeping (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    room_id UUID REFERENCES rms_rooms(id),
    status housekeeping_status DEFAULT 'ready',
    assigned_to TEXT,  -- Staff name
    inspected_by TEXT,
    inspected_at TIMESTAMPTZ,
    notes TEXT,
    issues JSONB DEFAULT '[]',  -- [{'issue': 'AC not cooling', 'reported_at': '...'}]
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Room Changes (Upsell/Downgrade/Transfer)
CREATE TABLE IF NOT EXISTS room_changes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id UUID REFERENCES bookings(id),
    from_room_id UUID REFERENCES rms_rooms(id),
    to_room_id UUID REFERENCES rms_rooms(id),
    reason TEXT,
    rate_difference NUMERIC DEFAULT 0,
    approved_by TEXT,
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Guest Messages/Communications
CREATE TABLE IF NOT EXISTS booking_communications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id UUID REFERENCES bookings(id),
    type TEXT NOT NULL,  -- 'confirmation', 'reminder', 'followup', 'cancellation'
    channel TEXT DEFAULT 'email',  -- 'email', 'whatsapp', 'sms'
    subject TEXT,
    body TEXT,
    sent_at TIMESTAMPTZ,
    delivered_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- CONSULTATIONS MANAGEMENT (Online & Onsite)
-- ============================================================

-- Doctors/Vaidyas Master
CREATE TABLE IF NOT EXISTS doctors (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    first_name TEXT,
    last_name TEXT,
    full_name TEXT NOT NULL,
    display_name TEXT,  -- 'Vaidya Devan Nair'
    email TEXT,
    phone TEXT,
    specializations JSONB DEFAULT '[]',  -- ['General Health', 'Eye Health']
    qualification TEXT,
    registration_number TEXT,
    photo_url TEXT,
    bio TEXT,
    is_available_online BOOLEAN DEFAULT TRUE,
    is_available_onsite BOOLEAN DEFAULT TRUE,
    is_active BOOLEAN DEFAULT TRUE,
    sort_order INTEGER DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Consultation Types
CREATE TABLE IF NOT EXISTS consultation_types (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,  -- 'Initial Full Online Consultation', 'Follow Up'
    code TEXT UNIQUE,
    duration_minutes INTEGER DEFAULT 30,
    fee_inr NUMERIC DEFAULT 0,
    fee_usd NUMERIC DEFAULT 0,
    description TEXT,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Doctor Availability (Weekly Schedule)
CREATE TABLE IF NOT EXISTS doctor_availability (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    doctor_id UUID REFERENCES doctors(id),
    day_of_week INTEGER NOT NULL,  -- 0=Sunday, 1=Monday...6=Saturday
    start_time TIME NOT NULL,  -- '09:00'
    end_time TIME NOT NULL,  -- '17:00'
    is_available BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Doctor Specific Date Availability (Overrides/Blackouts)
CREATE TABLE IF NOT EXISTS doctor_date_availability (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    doctor_id UUID REFERENCES doctors(id),
    date DATE NOT NULL,
    is_available BOOLEAN DEFAULT FALSE,
    reason TEXT,  -- 'Conference', 'Leave', etc.
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Consultation Bookings

-- ─────────────────────────────────────────────────────────────
-- NAME COLLISION: consultations -> rms_consultations
--
-- migrations/001 already defines a `consultations` table for clinician
-- consultations attached to an existing case (case_id, vaidya_name,
-- scheduled_at). The room-management module defines a DIFFERENT
-- `consultations` table for public online consultation bookings
-- (consultation_reference, guest_name, doctor_id, fee_inr).
--
-- Because 001 runs first, CREATE TABLE IF NOT EXISTS consultations here
-- silently did nothing, and POST /roomsys/consultations then inserted
-- guest_name / doctor_id / consultation_reference into a table with none
-- of those columns. Public consultation booking failed on any correctly
-- migrated database.
--
-- Renamed to rms_consultations, matching the rms_rooms convention the
-- original author already used to resolve the identical clash on `rooms`.
-- ─────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS rms_consultations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    consultation_reference TEXT UNIQUE NOT NULL,  -- 'CON-2024-001'
    
    -- Guest/Patient
    guest_id UUID REFERENCES guests(id),
    guest_name TEXT NOT NULL,
    guest_email TEXT,
    guest_phone TEXT,
    guest_country TEXT,
    
    -- Consultation Details
    doctor_id UUID REFERENCES doctors(id),
    consultation_type_id UUID REFERENCES consultation_types(id),
    
    -- Scheduling
    consultation_date DATE NOT NULL,
    start_time TIME NOT NULL,
    end_time TIME,
    duration_minutes INTEGER DEFAULT 30,
    
    -- Platform
    platform TEXT,  -- 'Google Meet', 'Zoom', 'Skype', 'WhatsApp', 'Onsite'
    meeting_link TEXT,
    
    -- Status
    status TEXT DEFAULT 'scheduled',  -- 'scheduled', 'confirmed', 'completed', 'cancelled', 'no_show'
    
    -- Fee
    fee_inr NUMERIC DEFAULT 0,
    fee_usd NUMERIC DEFAULT 0,
    amount_paid NUMERIC DEFAULT 0,
    payment_status TEXT DEFAULT 'pending',
    
    -- Notes
    chief_complaint TEXT,
    notes TEXT,
    prescription TEXT,
    follow_up_required BOOLEAN DEFAULT FALSE,
    follow_up_date DATE,
    
    -- Source
    source booking_source DEFAULT 'direct',
    
    -- Timing
    scheduled_at TIMESTAMPTZ DEFAULT NOW(),
    confirmed_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    cancelled_at TIMESTAMPTZ,
    cancellation_reason TEXT,
    
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Free Session Requests (15-min free chat)
CREATE TABLE IF NOT EXISTS free_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    guest_name TEXT NOT NULL,
    guest_email TEXT,
    guest_phone TEXT,
    preferred_doctor_id UUID REFERENCES doctors(id),
    preferred_date DATE,
    preferred_platform TEXT,
    health_issue_summary TEXT,
    status TEXT DEFAULT 'pending',  -- 'pending', 'scheduled', 'completed', 'cancelled'
    scheduled_consultation_id UUID,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- AGENTS & OLD PATIENTS (Booking Channels)
-- ============================================================

-- Agents (30+ agents from SOP)
CREATE TABLE IF NOT EXISTS agents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    code TEXT UNIQUE,
    company_name TEXT,
    email TEXT,
    phone TEXT,
    commission_percent NUMERIC DEFAULT 10,
    contact_person TEXT,
    is_active BOOLEAN DEFAULT TRUE,
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Old Patients (for repeat bookings/referrals)
CREATE TABLE IF NOT EXISTS old_patients (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    guest_id UUID REFERENCES guests(id),
    patient_id TEXT UNIQUE,  -- VG Patient ID like 'VG-2019-001'
    first_visit_date DATE,
    last_visit_date DATE,
    total_visits INTEGER DEFAULT 0,
    total_nights INTEGER DEFAULT 0,
    referred_by UUID,  -- Old patient who referred
    is_active BOOLEAN DEFAULT TRUE,
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- BOOKING CHANNELS
-- ============================================================

-- Booking Enquiry Channels (from SOP: Website, Phone, Email, WhatsApp, Social, Agents, OP, Old patients)
CREATE TABLE IF NOT EXISTS booking_channels (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL UNIQUE,
    code TEXT NOT NULL UNIQUE,
    description TEXT,
    icon TEXT,
    is_active BOOLEAN DEFAULT TRUE,
    sort_order INTEGER DEFAULT 0
);

-- ============================================================
-- CHECKFRONT SYNC (Optional - if using Checkfront too)
-- ============================================================

CREATE TABLE IF NOT EXISTS checkfront_sync_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sync_type TEXT NOT NULL,  -- 'push', 'pull'
    direction TEXT NOT NULL,  -- 'checkfront_to_local', 'local_to_checkfront'
    status TEXT DEFAULT 'pending',  -- 'pending', 'success', 'failed'
    records JSONB DEFAULT '[]',
    error_message TEXT,
    synced_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- REPORTS & ANALYTICS TABLES
-- ============================================================

-- Daily Room Stats (for quick reporting)
CREATE TABLE IF NOT EXISTS daily_room_stats (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    date DATE NOT NULL,
    property_id UUID REFERENCES properties(id),
    room_id UUID REFERENCES rms_rooms(id),
    category_id UUID REFERENCES room_categories(id),
    
    total_rooms INTEGER DEFAULT 0,
    available_rooms INTEGER DEFAULT 0,
    occupied_rooms INTEGER DEFAULT 0,
    blocked_rooms INTEGER DEFAULT 0,
    
    check_ins INTEGER DEFAULT 0,
    check_outs INTEGER DEFAULT 0,
    no_shows INTEGER DEFAULT 0,
    
    revenue_inr NUMERIC DEFAULT 0,
    revenue_usd NUMERIC DEFAULT 0,
    
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(date, room_id)
);

-- ============================================================
-- SEED DATA: CHANNELS
-- ============================================================

INSERT INTO booking_channels (name, code, description, icon, sort_order) VALUES
('Website', 'WEB', 'Direct website booking', '🌐', 1),
('Phone', 'PHONE', 'Phone call booking', '📞', 2),
('Email', 'EMAIL', 'Email enquiry', '📧', 3),
('WhatsApp', 'WA', 'WhatsApp message', '💬', 4),
('Social Media', 'SOCIAL', 'Social media enquiry', '📱', 5),
('Agents', 'AGENT', 'Travel agents', '🤝', 6),
('Old Patients', 'OP', 'Returning patients', '🔄', 7),
('Walk-in', 'WALKIN', 'Walk-in enquiry', '🚶', 8)
ON CONFLICT (code) DO NOTHING;

-- ============================================================
-- SEED DATA: DOCTORS (From www.vaidyagrama.com)
-- ============================================================

INSERT INTO doctors (full_name, display_name, email, specializations, is_available_online, is_available_onsite, sort_order) VALUES
('Devan Nair', 'Vaidya Devan Nair', 'devan@vaidyagrama.com', '["General Health", "Eye Health"]', TRUE, TRUE, 1),
('Mohan Iyer', 'Vaidya Mohan Iyer', 'mohan@vaidyagrama.com', '["General Health"]', TRUE, TRUE, 2),
('Kiran Das', 'Vaidya Kiran Das', 'kiran@vaidyagrama.com', '["General Health", "Gut Health"]', TRUE, TRUE, 3),
('Gopal Rao', 'Vaidya Gopal Rao', 'gopal@vaidyagrama.com', '["General Health"]', TRUE, TRUE, 4),
('Ravi Pillai', 'Vaidya Ravi Pillai', 'ravi.pillai@vaidyagrama.com', '["General Health", "Skin Health"]', TRUE, TRUE, 5),
('Hari Shankar', 'Vaidya Hari Shankar', 'harishankar@vaidyagrama.com', '["Cancer", "Autoimmune", "Neuro-Degenerative"]', TRUE, TRUE, 6),
('Meera Joshi', 'Vaidya Meera Joshi', 'meera@vaidyagrama.com', '["General Health"]', TRUE, TRUE, 7),
('Leela Kurup', 'Vaidya Leela Kurup', 'leela@vaidyagrama.com', '["Digestive Disorders", "Womens Health", "Insomnia"]', TRUE, TRUE, 8),
('Divya Rajan', 'Vaidya Divya Rajan', 'divya@vaidyagrama.com', '["Cancer", "Fertility", "Womens Health"]', TRUE, TRUE, 9),
('Nisha Paul', 'Vaidya Nisha Paul', 'nisha@vaidyagrama.com', '["General Health"]', TRUE, TRUE, 10),
('Vivek Menon', 'Vaidya Vivek Menon', 'vivek@vaidyagrama.com', '["General Health"]', TRUE, TRUE, 11),
('Kavya Nambiar', 'Vaidya Kavya Nambiar', 'kavya@vaidyagrama.com', '["General Health"]', TRUE, TRUE, 12),
('Rohan Mathew', 'Vaidya Rohan Mathew', 'rohan@vaidyagrama.com', '["General Health"]', TRUE, TRUE, 13),
('Sneha Varghese', 'Vaidya Sneha Varghese', 'sneha@vaidyagrama.com', '["General Health"]', TRUE, TRUE, 14),
('Lata Krishnan', 'Vaidya Lata Krishnan', 'lata@vaidyagrama.com', '["General Health"]', TRUE, TRUE, 15)
ON CONFLICT (email) DO NOTHING;

-- ============================================================
-- SEED DATA: CONSULTATION TYPES
-- ============================================================

INSERT INTO consultation_types (name, code, duration_minutes, fee_inr, fee_usd, description) VALUES
('Initial Full Online Consultation', 'INITIAL', 30, 1000, 95, '30-minute paid consultation with diagnosis and prescription'),
('Follow Up Consultation', 'FOLLOWUP', 30, 500, 60, '30-minute follow up consultation'),
('Free 15-Minute Chat', 'FREE', 15, 0, 0, 'Complimentary 15-minute chat - no diagnosis'),
('Onsite First Consultation', 'ONSITE_INITIAL', 30, 1000, 95, 'Onsite consultation at Vaidyagrama'),
('Onsite Follow Up', 'ONSITE_FOLLOWUP', 30, 500, 60, 'Onsite follow up consultation')
ON CONFLICT (code) DO NOTHING;

-- ============================================================
-- SEED DATA: DOCTOR AVAILABILITY (From booking.html - Days)
-- ============================================================

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM doctor_availability LIMIT 1) THEN
        INSERT INTO doctor_availability (doctor_id, day_of_week, start_time, end_time) 
        SELECT d.id, dow.day, '09:00', '17:00'
        FROM doctors d
        CROSS JOIN (VALUES (1,'Mon'),(2,'Tue'),(3,'Wed'),(4,'Thu'),(5,'Fri'),(6,'Sat'),(0,'Sun')) AS dow(day, day_name)
        WHERE (
            (d.display_name LIKE '%Devan Nair%' AND dow.day IN (1,3)) OR
            (d.display_name LIKE '%Kiran Das%' AND dow.day IN (3,5)) OR
            (d.display_name LIKE '%Ravi Pillai%' AND dow.day IN (1,4)) OR
            (d.display_name LIKE '%Meera Joshi%' AND dow.day IN (1,3,5)) OR
            (d.display_name LIKE '%Gopal Rao%' AND dow.day IN (0,5)) OR
            (d.display_name LIKE '%Leela Kurup%' AND dow.day IN (1,2,3,4,5,6)) OR
            (d.display_name LIKE '%Hari Shankar%' AND dow.day IN (1,2,3,4,5,6)) OR
            (d.display_name LIKE '%Divya Rajan%' AND dow.day IN (1,2,3,4,5)) OR
            (d.display_name LIKE '%Nisha Paul%' AND dow.day IN (1,2,3,4,5,6)) OR
            (d.display_name LIKE '%Vivek Menon%' AND dow.day IN (0,1,2,3,4,5)) OR
            (d.display_name LIKE '%Kavya Nambiar%' AND dow.day IN (0,1,2,3,4,5)) OR
            (d.display_name LIKE '%Rohan Mathew%' AND dow.day IN (1,2,3,4,5,6)) OR
            (d.display_name LIKE '%Sneha Varghese%' AND dow.day IN (6,1,2,3,4)) OR
            (d.display_name LIKE '%Lata Krishnan%' AND dow.day IN (2,3,4,5,6,0))
        );
        RAISE NOTICE 'Seeded default doctor availability';
    ELSE
        RAISE NOTICE 'doctor_availability already populated - seed skipped';
    END IF;
END $$;

-- ============================================================
-- SEED DATA: AGENTS (30+ from SOP)
-- ============================================================

INSERT INTO agents (name, code, company_name, commission_percent) VALUES
('Saji Kumar', 'AG001', 'Travel Connect', 10),
('Rajesh Menon', 'AG002', 'Ayur Tours', 10),
('Anil George', 'AG003', 'Heal Way', 10),
('Shaji KP', 'AG004', 'Wellness Travel', 10),
('Bijoy Thomas', 'AG005', 'Thomas Tours', 10),
('Suresh Babu', 'AG006', 'Suresh Travels', 10),
('Jose Paul', 'AG007', 'Paul Tours', 10),
('Mathew John', 'AG008', 'John Travel', 10),
('Paul John', 'AG009', 'Johny Tours', 10),
('Sony John', 'AG010', 'Sony Travels', 10),
('Rony Mathew', 'AG011', 'Mathew Tours', 10),
('Tony Joseph', 'AG012', 'Joseph Travels', 10),
('Varghese M', 'AG013', 'M Varghese Tours', 10),
('George K', 'AG014', 'George Travels', 10),
('John K', 'AG015', 'John K Tours', 10),
('Mathew K', 'AG016', 'K Mathew Tours', 10),
('Joseph K', 'AG017', 'K Joseph Tours', 10),
('Thomas K', 'AG018', 'Thomas Travel', 10),
('Shaji K', 'AG019', 'Shaji Tours', 10),
('Raju K', 'AG020', 'Raju Travel', 10),
('Babu K', 'AG021', 'Babu Tours', 10),
('Ali K', 'AG022', 'Ali Travel', 10),
('Razi K', 'AG023', 'Razi Tours', 10),
('Nazeer K', 'AG024', 'Nazeer Travels', 10),
('Ashraf K', 'AG025', 'Ashraf Tours', 10),
('Jafar K', 'AG026', 'Jafar Travel', 10),
('Yusuf K', 'AG027', 'Yusuf Tours', 10),
('Hafees K', 'AG028', 'Hafees Travel', 10),
('Moustafa K', 'AG029', 'Moustafa Tours', 10),
('Karim K', 'AG030', 'Karim Travel', 10),
('Raheem K', 'AG031', 'Raheem Tours', 10),
('Sameer K', 'AG032', 'Sameer Travel', 10),
('Vijay K', 'AG033', 'Vijay Tours', 10)
ON CONFLICT (code) DO NOTHING;

-- ============================================================
-- SEED DATA: AMENITIES
-- ============================================================

INSERT INTO room_amenities (name, code, category, icon) VALUES
('Air Conditioning', 'AC', 'basic', '❄️'),
('WiFi', 'WIFI', 'basic', '📶'),
('Television', 'TV', 'entertainment', '📺'),
('Hot Water', 'HW', 'bathroom', '🚿'),
('Attached Bathroom', 'AB', 'bathroom', '🚽'),
('Balcony', 'BAL', 'comfort', '🌿'),
('Garden View', 'GV', 'comfort', '🌸'),
('Pool View', 'PV', 'comfort', '🏊'),
('Mini Fridge', 'FRG', 'basic', '🧊'),
('Tea/Coffee Maker', 'TC', 'basic', '☕'),
('Wardrobe', 'WR', 'basic', '👕'),
('Work Desk', 'WD', 'comfort', '💼'),
('Room Safe', 'RS', 'security', '🔐'),
('Intercom', 'INT', 'security', '📞')
ON CONFLICT (code) DO NOTHING;

-- ============================================================
-- SEED DATA: ROOM CATEGORIES (Updated with VG rates from www.vaidyagrama.com)
-- Rates: USD 100-180/day based on treatment
-- ============================================================

INSERT INTO room_categories (name, code, description, base_rate_inr, base_rate_usd, max_occupancy, bed_type, room_level) VALUES
('Economy Room', 'ECON', 'Basic affordable accommodation', 1500, 18, 2, 'twin', 'standard'),
('Standard Room', 'STD', 'Simple comfortable room with essential amenities', 2500, 30, 2, 'double', 'standard'),
('Deluxe Room', 'DLX', 'Spacious room with upgraded amenities', 3500, 42, 2, 'queen', 'standard'),
('Suite', 'SUITE', 'Luxurious suite with separate living area', 5000, 60, 3, 'king', 'vip'),
('VIP Room', 'VIP', 'Premium room with exclusive amenities', 6000, 72, 2, 'king', 'vip'),
('VVIP Room', 'VVIP', 'Ultimate luxury experience', 8000, 96, 2, 'king', 'vvip'),
('Nivrittigrama Home', 'NG', 'Traditional Kerala home', 8000, 96, 4, 'queen', 'vip'),
('Ekanta Apartment', 'EK', 'Private apartment with kitchen', 5000, 60, 3, 'king', 'vip')
ON CONFLICT (code) DO NOTHING;

INSERT INTO properties (name, code, description, total_rooms, floors, sort_order) VALUES
('Cluster 1', 'C1', 'Main building - Floor 1', 12, 1, 1),
('Cluster 2', 'C2', 'Main building - Floor 2', 12, 1, 2),
('Cluster 3', 'C3', 'Main building - Floor 3', 12, 1, 3),
('Cluster 4', 'C4', 'New wing - Floor 4', 12, 1, 4),
('Cluster 5', 'C5', 'New wing - Floor 5', 12, 1, 5),
('Cluster 6', 'C6', 'New wing - Floor 6', 12, 1, 6),
('Ekanta', 'EK', 'Private apartments', 8, 1, 7),
('Nivrittigrama', 'NG', 'Traditional Kerala homes', 19, 1, 8),
('Balagrama', 'BG', 'Simple budget rooms', 15, 1, 9),
('Physician Block', 'PB', 'Staff quarters', 4, 1, 10),
('Acharya Nivas', 'AN', 'Guest house', 2, 1, 11)
ON CONFLICT (code) DO NOTHING;