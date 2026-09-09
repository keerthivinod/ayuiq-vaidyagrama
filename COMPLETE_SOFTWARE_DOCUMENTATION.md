# Vaidyagrama Admissions Intelligence Agent - Complete Software Documentation

## Table of Contents

1. [System Overview](#system-overview)
2. [Architecture](#architecture)
3. [Booking Enquiries (Channels)](#booking-enquiries-channels)
4. [Room Management](#room-management)
5. [Room Booking Preferences](#room-booking-preferences)
6. [Rate Masters](#rate-masters)
7. [Consultation Booking](#consultation-booking)
8. [Booking Criteria](#booking-criteria)
9. [Forms Management](#forms-management)
10. [Taxi Booking Module](#taxi-booking-module)
11. [Payment Processing](#payment-processing)
12. [Agent/Group Leader Management](#agentgroup-leader-management)
13. [Reports & Analytics](#reports--analytics)
14. [ERP Scope & Automation](#erp-scope--automation)
15. [Multi-Channel Communication](#multi-channel-communication)
16. [Booking Flow with Checkfront Integration](#booking-flow-with-checkfront-integration)
17. [Patient Journey Stages](#patient-journey-stages)
18. [AI-Powered Response System](#ai-powered-response-system)
19. [Configuration & Setup](#configuration--setup)

---

## System Overview

The **Vaidyagrama Admissions Intelligence Agent** (AyuIQ) is an enterprise AI-powered patient admissions system designed specifically for Vaidyagrama Ayurvedic hospital. It manages the entire patient journey from initial inquiry through treatment stay and post-discharge follow-up.

### Key Capabilities

- **Multi-Channel Ingestion**: Receive inquiries from Website, Phone, Email, WhatsApp, Social Media, Agents, OP, and Old Patients
- **Complete Room Management**: All room clusters, categories (Normal/VIP/VVIP), and preferences
- **Online Consultation Booking**: Calendly-style scheduling for Zoom consultations
- **Rate Management**: Master rates for rooms, treatments, laundry, Wi-Fi, taxi, lab tests, and incidentals
- **Complete Forms System**: Initial, Pre-arrival, C-Form, Check-in forms
- **AI-Powered Response Drafting**: Generate warm, personalized draft responses for human staff approval
- **Checkfront Integration**: Real-time room availability checking and booking creation
- **Intelligent Prioritization**: Auto-classify cases by persona and priority
- **End-to-End Journey Tracking**: Complete patient journey from inquiry to discharge
- **Payment Tracking**: Monitor and verify advance payments via multiple methods
- **Operational Tools**: Taxi coordination, consultations, occupancy tracking
- **Agent Management**: Master file for agents and group leaders
- **Comprehensive Reports**: Occupancy, patient analytics, consultations, and more

---

## Architecture

### Technology Stack

- **Backend**: Node.js with Express
- **Database**: PostgreSQL with connection pooling
- **AI**: OpenAI GPT-4o / Anthropic Claude (configurable)
- **Booking Engine**: Checkfront API integration
- **Communication Channels**: WhatsApp Business API, Twilio (SMS/Voice), Instagram Messaging
- **Payment Gateways**: PayPal, Razorpay, Stripe, UPI, Wise
- **Automation**: n8n workflow integration

### System Structure

```
VAIDYAGRAMA Agent/
├── server.js                    # Main application entry point
├── config/index.js               # Centralized configuration
├── routes/                      # API route handlers
│   ├── cases.js                 # Patient case management
│   ├── payments.js              # Payment tracking & draft approvals
│   ├── operations.js            # Taxi, consultations, occupancy
│   ├── intake.js               # Medical file upload & intake forms
│   ├── brain.js                # AI analytics & knowledge engine
│   └── admin.js                # Administrative functions
├── brain/                       # AI Brain (Agent loop with tools)
│   ���── index.js                # Main agent loop
│   ├── tools.js                # Tool definitions
│   └── executor.js             # Tool execution
├── ai/                          # AI utilities
│   ├── intake.js               # Intake form generation
│   ├── sentiment.js           # Message sentiment analysis
│   └── pdf_parser.js           # Medical file parsing
├── channels/                    # Multi-channel integrations
│   ├── whatsapp.js            # WhatsApp messaging
│   ├── sms.js                 # SMS (Twilio/Exotel)
│   ├── voice.js               # Voice call handling
│   └── instagram.js           # Instagram DM
├── checkfront_integration.js   # Checkfront booking system
├── notifications.js           # Automated notifications
├── autonomy/                   # Autonomous agents
│   ├── dispatcher.js          # Task dispatching
│   ├── rules.js               # Automation rules
│   └── auto_send.js          # Auto-messaging
├── dashboard/                   # Admin dashboard (frontend)
└── forms/                       # Form templates and generators
    ├── initial_form.js
    ├── pre_arrival_form.js
    ├── c_form.js
    └── checkin_form.js
```

---

## Booking Enquiries (Channels)

The system captures inquiries from multiple channels:

| Channel | Description | Implementation |
|---------|-------------|----------------|
| Website | Website enquiry forms | `/api/v1/webhook/enquiry-form` |
| Phone calls | Calls to PR, Vaidyas, Tollfree, Vaidyagrama | Voice channel + manual entry |
| Emails | Email inquiries | Inbound email processing |
| WhatsApp messages | WhatsApp Business API | `/api/v1/webhook/whatsapp` |
| Social Media | Instagram DMs | `/api/v1/webhook/instagram` |
| Agents/Group Leaders | Booking agents and group leaders | Agent field in patient form |
| OP (Outpatient) | Walk-in outpatients | Manual case creation |
| Old patients | Previous VG patients | Patient lookup by email/phone |

### Channel Routing Flow

```
Inquiry Received
      │
      ├─▶ Website Form ──────────┐
      ├─▶ Phone Call ───────────┤
      ├─▶ Email ────────────────┤
      ├─▶ WhatsApp ────────────┤
      ├─▶ Social Media ────────┤
      ├─▶ Agent Referral ───────┤
      ├─▶ OP Visit ────────────┤
      └─▶ Old Patient ─────────┘
              │
              ▼
       Create Case
       (new_inquiry)
              │
              ▼
       AI Analysis &
       Classification
              │
              ▼
       Draft Response
       (Pending Review)
```

---

## Room Management

### Room Categories

| Cluster | Rooms | Count | Notes |
|---------|-------|-------|-------|
| Cluster 1 | 101-112 | 12 rooms | Main building |
| Cluster 2 | 201-212 | 12 rooms | Main building |
| Cluster 3 | 301-312 | 12 rooms | Main building |
| Cluster 4 | 401-412 | 12 rooms | |
| Cluster 5 | 501-512 | 12 rooms | |
| Cluster 6 | 601-612 | 12 rooms | |
| Ekanta | 4 apartments (8 rooms) | 8 rooms | 4 Master + 4 Guest bedrooms |
| Nivrittigrama | NG1-NG19 | 19 homes | Regular Nivrittigrama |
| Special Nivrittigrama | NG10, NG16, NG4 | 3 homes | Premium homes |
| Acharya Nivas | 1 house | 2 rooms | |
| Balagrama | BG401-BG415 | 15 simple rooms | |
| Physician Block | PB2A, PB2B, PB4, PB5 | 4 rooms | |

**Total Room Count**: ~108 rooms

### Room Database Schema

```sql
CREATE TABLE rooms (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    room_number TEXT UNIQUE NOT NULL,
    cluster_name TEXT,
    room_type TEXT,  -- 'standard', 'vip', 'vvip'
    facing TEXT,     -- 'front', 'back', 'side'
    floor INTEGER,
    is_active BOOLEAN DEFAULT TRUE,
    max_guests INTEGER DEFAULT 2,
    amenities JSONB DEFAULT '[]',
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE room_preferences (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id UUID REFERENCES patients(id),
    preferred_room TEXT,
    preferred_cluster TEXT,
    room_arrangement_notes TEXT,
    storage_needs TEXT,
    special_requests TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);
```

### Room Status Tracking

| Status | Description |
|--------|-------------|
| available | Room is free |
| occupied | Room is occupied by patient |
| maintenance | Room under maintenance |
| reserved | Room reserved for upcoming booking |
| blocked | Blocked for VIP/VVIP guests |

---

## Room Booking Preferences

### Room Facing Options

**Front Facing Rooms** (Higher demand - garden/ramada view):
- 101, 104, 105, 108, 109, 112
- 201, 204, 205, 208, 209, 212
- 301, 304, 305, 308, 309, 312

**Back Facing Rooms** (Quieter - back view):
- 102, 103, 106, 107, 110, 111
- 202, 203, 206, 207, 210, 211
- 302, 303, 306, 307, 310, 311

### Room Classification Levels

| Level | Code | Description |
|-------|------|-------------|
| Normal Room | STANDARD | Regular guest rooms |
| VIP Room | VIP | Priority guests, special amenities |
| VVIP Room | VVIP | Highest priority, premium services |

### Patient Room Preferences Fields

The system captures:
- **preferred_room**: Specific room number request
- **preferred_cluster**: Cluster preference
- **room_arrangement_notes**: Special arrangement requests
- **storage_needs**: Patient box storage requirements
- **special_category**: Mark as special room category

### Preference Database Schema

```sql
CREATE TYPE room_level AS ENUM ('STANDARD', 'VIP', 'VVIP');
CREATE TYPE room_facing AS ENUM ('front', 'back', 'side');

CREATE TABLE room_preferences (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id UUID REFERENCES cases(id),
    patient_id UUID REFERENCES patients(id),
    preferred_rooms TEXT[],          -- Array of room preferences
    preferred_cluster TEXT,
    room_facing_preference room_facing,
    room_level room_level DEFAULT 'STANDARD',
    room_arrangement_notes TEXT,
    storage_needs TEXT,
    special_requests TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);
```

---

## Rate Masters

### Rate Categories

| Category | Examples | Fields |
|----------|----------|--------|
| Rooms | All room types | rate_per_day, discount_percent |
| Treatments | Therapies, Panchakarma | treatment_type, duration, fee |
| Laundry | Per-kg laundry service | rate_per_kg |
| Wi-Fi | Internet charges | daily_rate, weekly_rate |
| Taxi | Airport pickup, tours | pickup_rate, per_km |
| Lab tests | Medical tests | test_name, fee |
| Incidental expenses | Purchases, extras | item_name, rate |

### Rate Master Database Schema

```sql
CREATE TABLE rate_masters (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    category TEXT NOT NULL,  -- 'rooms', 'treatments', 'laundry', etc.
    item_name TEXT NOT NULL,
    description TEXT,
    rate NUMERIC NOT NULL,
    currency TEXT DEFAULT 'INR',
    unit TEXT,                -- 'per_day', 'per_kg', 'per_session'
    is_active BOOLEAN DEFAULT TRUE,
    effective_from DATE,
    effective_to DATE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE patient_billing (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id UUID REFERENCES cases(id),
    room_id UUID REFERENCES rooms(id),
    rate_id UUID REFERENCES rate_masters(id),
    quantity NUMERIC,
    subtotal NUMERIC,
    discount_percent NUMERIC DEFAULT 0,
    total NUMERIC,
    status TEXT DEFAULT 'pending',
    created_at TIMESTAMPTZ DEFAULT NOW()
);
```

### Sample Rate Data

```sql
INSERT INTO rate_masters (category, item_name, rate, currency, unit) VALUES
('rooms', 'Standard Room (Cluster 1-3)', 2500, 'INR', 'per_day'),
('rooms', 'Standard Room (Cluster 4-6)', 2000, 'INR', 'per_day'),
('rooms', 'Ekanta Master Bedroom', 5000, 'INR', 'per_day'),
('rooms', 'Nivrittigrama Home', 8000, 'INR', 'per_day'),
('rooms', 'Balagrama Room', 1500, 'INR', 'per_day'),
('treatments', 'Panchakarma Full', 3500, 'INR', 'per_session'),
('treatments', 'Abhyanga', 1200, 'INR', 'per_session'),
('laundry', 'Laundry Service', 150, 'INR', 'per_kg'),
('wifi', 'Wi-Fi Daily', 200, 'INR', 'per_day'),
('wifi', 'Wi-Fi Weekly', 1000, 'INR', 'per_week'),
('taxi', 'Airport Pickup', 1500, 'INR', 'per_trip'),
('lab', 'Blood Test Basic', 500, 'INR', 'per_test'),
('lab', 'Blood Test Complete', 1500, 'INR', 'per_test');
```

---

## Consultation Booking

### Online Consultation Booking System

**Calendly-style Features:**
- View available time slots for each vaidya
- Book specific doctors
- Automatic confirmation emails
- Reminder notifications
- Rescheduling/cancellation options

### Vaidya Master

| Vaidya Name | Role | Consultation Fee (INR) | Consultation Fee (USD) |
|------------|------|----------------------|----------------------|
| Medical Director | Director | Rs 1000 | USD 95 |
| Medical Officer | Officer | Rs 500 | USD 60 |

### Zoom Consultation Fees

**Indian Patients:**
- With Medical Director: Rs 1000
- With Medical Officer: Rs 500

**International Patients:**
- With Medical Director: USD 95 (includes one month medicines - courier extra)
- With Medical Officer: USD 60

**Note**: Consultation fees can later be considered as part of advance payment for patients coming for admission.

### Consultation Database Schema

```sql
CREATE TYPE consultation_platform AS ENUM ('zoom', 'whatsapp_video', 'google_meet', 'skype', 'onsite');
CREATE TYPE vaidya_role AS ENUM ('medical_director', 'medical_officer');

CREATE TABLE vaidyas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    role vaidya_role NOT NULL,
    specialization TEXT,
    is_active BOOLEAN DEFAULT TRUE,
    consultation_fee_inr NUMERIC,
    consultation_fee_usd NUMERIC,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE consultation_slots (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    vaidya_id UUID REFERENCES vaidyas(id),
    day_of_week INTEGER,  -- 0=Sunday, 6=saturday
    start_time TIME NOT NULL,
    end_time TIME NOT NULL,
    is_active BOOLEAN DEFAULT TRUE
);

CREATE TABLE consultations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id UUID REFERENCES cases(id),
    patient_id UUID REFERENCES patients(id),
    vaidya_id UUID REFERENCES vaidyas(id),
    scheduled_at TIMESTAMPTZ NOT NULL,
    duration_minutes INTEGER DEFAULT 30,
    platform consultation_platform DEFAULT 'zoom',
    status consultation_status DEFAULT 'SCHEDULED',
    fee NUMERIC,
    fee_currency TEXT DEFAULT 'INR',
    fee_collected BOOLEAN DEFAULT FALSE,
    meeting_link TEXT,
    notes TEXT,
    zoom_recording_url TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
```

### Consultation Fee Logic

```javascript
// Fee calculation based on patient country and vaidya role
function calculateConsultationFee(vaidyaRole, patientCountry) {
    if (patientCountry === 'India' || patientCountry === 'IN') {
        return vaidyaRole === 'medical_director' ? 1000 : 500;
    } else {
        return vaidyaRole === 'medical_director' ? 95 : 60;
    }
}

// Apply to advance payment
function applyToAdvance(consultationFee, currency, caseId) {
    // If patient converts to admission, add to advance payment
    // INR equivalent for USD
}
```

---

## Booking Criteria

### Temporary Booking Rules

| Scenario | Rule |
|----------|------|
| 1-5 days before arrival | No temporary booking needed - Straight booking |
| 6+ days before arrival | Advance payment mandatory |
| Walk-in like bookings | Allow 2-3-6 hours before arrival |

### Booking Rules Implementation

```sql
CREATE TABLE booking_rules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    rule_name TEXT NOT NULL,
    min_days_before_arrival INTEGER,
    max_days_before_arrival INTEGER,
    advance_payment_required BOOLEAN DEFAULT FALSE,
    temp_booking_allowed BOOLEAN DEFAULT FALSE,
    min_hours_before_arrival INTEGER,
    is_active BOOLEAN DEFAULT TRUE
);

INSERT INTO booking_rules (rule_name, min_days_before_arrival, advance_payment_required) VALUES
('Standard Booking', 6, TRUE),
('Short Notice Booking', 1, FALSE),
('Walk-in Booking', 0, FALSE);
```

### Booking Status Flow

```
new_inquiry → qualified_inquiry → consultation_scheduled → consultation_completed
    → awaiting_payment → payment_received → booking_confirmed → travel_details_received
    → taxi_booked → patient_arrived → treatment_stay → discharged
```

---

## Forms Management

### 1. Initial Form

**Purpose**: First contact form filled by patient

**Fields**:
| Field | Type | Notes |
|-------|------|-------|
| Name | TEXT | Patient full name |
| Address | TEXT | Residential address |
| Country | TEXT | |
| Phone number | TEXT | |
| Email ID | TEXT | |
| From date | DATE | Requested admission start |
| To date | DATE | Requested admission end |
| Referred by | TEXT | Referral source |
| Rate display | TEXT | Show INR and USD based on patient |

### 2. Pre-Arrival Form

**Purpose**: Gather travel and advance payment details before arrival

**Fields from Initial Form** (Auto-populated):
- All fields from Initial Form

**Additional Fields**:
| Field | Type | Notes |
|-------|------|-------|
| Any Other Name | TEXT | Alternate name for documents |
| Travel info | TEXT | Flight details, arrival time |
| Advance payment info | TEXT | Payment mode, transaction ref |
| Passport (Foreigners) | TEXT | Passport number |
| Visa details (Foreigners) | TEXT | Visa type, expiry |
| Aadhar card (Indians) | TEXT | Aadhar number |
| Insurance info (Indians) | TEXT | Insurance provider, policy number |

### 3. C-Form

**Purpose**: For foreign patients - legal document

**Features**:
- Auto-populated from Initial/Pre-arrival forms
- Sent via email before arrival
- Printable for signature on arrival

**Required Fields**:
- Full name (as in passport)
- Passport number
- Nationality
- Visa details
- Indian address during stay
- Dates of stay

### 4. Check-In Form

**Purpose**: Final registration on arrival

**Features**:
- Guest photo attachment (taken on arrival)
- All available info pre-populated
- Printable for signature

**Required Fields**:
- Photo (captured or uploaded)
- Full name
- Passport/ID verification
- Contact in home country
- Emergency contact
- Medical conditions/allergies
- Dietary restrictions

### Forms Database Schema

```sql
CREATE TABLE forms (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    form_type TEXT NOT NULL,  -- 'initial', 'pre_arrival', 'c_form', 'checkin'
    case_id UUID REFERENCES cases(id),
    form_data JSONB NOT NULL,
    submitted_at TIMESTAMPTZ,
    signature_data BYTEA,
    photo BYTEA,
    is_complete BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);
```

---

## Taxi Booking Module

### Workflow

```
Pre-arrival Form Submitted
        │
        ▼
Travel Info Detected
        │
        ▼
Auto-trigger Note to Taxi Module
        │
        ▼
Taxi Booking Created
        │
        ▼
Driver Info Added
        │
        ▼
Confirmation Sent to Patient
(via Email/WhatsApp)
```

### Taxi Booking Features

- Auto-trigger from Pre-arrival form travel info
- Driver name and phone tracking
- Patient confirmation status
- Send confirmation to patient via email/WhatsApp

### Taxi Database Schema

```sql
CREATE TABLE taxi_bookings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id UUID REFERENCES cases(id),
    pickup_location TEXT,
    flight_number TEXT,
    arrival_datetime TIMESTAMPTZ,
    driver_name TEXT,
    driver_phone TEXT,
    vehicle_type TEXT,
    status taxi_status DEFAULT 'requested',
    patient_confirmed BOOLEAN DEFAULT FALSE,
    confirmation_sent_to_patient BOOLEAN DEFAULT FALSE,
    confirmation_sent_at TIMESTAMPTZ,
    dispatch_reminder_sent BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
```

---

## Payment Processing

### Supported Payment Methods

| Method | Use Case | Implementation |
|--------|----------|----------------|
| UPI | Indian patients | Direct UPI transfer |
| Netbanking | Indian patients | Bank transfer |
| PayPal | International patients | PayPal gateway |
| Card | All patients | Credit/Debit card |
| Wise | International patients | Wise transfer |

### Payment Flow

```
Payment Initiated
      │
      ▼
┌─────────────────────────┐
│  Payment Detection    │
│  (Webhook/Manual)   │
└────────┬──────────────┘
         │
         ▼
   ┌─────────────┐
   │ DETECTED   │ ──── Payment recorded
   └──────┬──────┘
          │
          ▼
   ┌─────────────┐
   │ VERIFIED   │ ──── Staff confirms
   └──────┬──────┘
          │
          ▼
   ┌─────────────┐
   │ APPLIED   │ ──── Applied to booking
   └─────────────┘
```

### Advance Payment Tracking

- **advance_amount**: Amount paid
- **advance_date**: Date of payment
- **advance_mode**: Payment method (UPI, Netbanking, PayPal, Card, Wise)

---

## Agent/Group Leader Management

### Agent Master List

| # | Agent/Group Leader |
|---|-------------------|
| 1 | Sample Group Leader 1 |
| 2 | Sample Group Leader 2 |
| 3 | Sample Referral Partner 1 |
| 4 | Sample Referral Partner 2 |
| 5 | Sample Referral Partner 3 |
| 6 | Sample Group Leader 3 |
| 7 | Sample Referral Partner 4 |
| 8 | Sample Referral Partner 5 |
| 9 | Sample Referral Partner 6 |
| 10 | Sample Referral Partner 7 |
| 11 | Sample Referral Partner 8 |
| 12 | Sample Referral Partner 9 |
| 13 | Sample Referral Partner 10 |
| 14 | Sample Referral Partner 11 |
| 15 | Sample Travel Agent 1 |
| 16 | Sample Referral Partner 12 |
| 17 | Sample Referral Partner 13 |
| 18 | Sample Travel Agent 2 |
| 19 | Sample Travel Agent 3 |
| 20 | Sample Referral Partner 14 |
| 21 | Sample Referral Partner 15 |
| 22 | Sample Referral Partner 16 |
| 23 | Sample Referral Partner 17 |
| 24 | Sample Referral Partner 18 |
| 25 | Sample Referral Partner 19 |
| 26 | Sample Referral Partner 20 |
| 27 | Sample Referral Partner 21 |
| 28 | Sample Referral Partner 22 |
| 29 | Sample Referral Partner 23 |
| 30 | Sample Referral Partner 24 |

### Agent Database Schema

```sql
CREATE TABLE agents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_name TEXT NOT NULL,
    agent_type TEXT,  -- 'individual', 'group_leader', 'travel_agent'
    email TEXT,
    phone TEXT,
    country TEXT,
    commission_percent NUMERIC,
    is_active BOOLEAN DEFAULT TRUE,
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE agent_bookings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id UUID REFERENCES cases(id),
    agent_id UUID REFERENCES agents(id),
    commission_amount NUMERIC,
    commission_paid BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);
```

---

## Reports & Analytics

### Reports to be Generated

| # | Report | Description |
|---|--------|-------------|
| 1 | Occupancy Income Chart | Daily revenue by room |
| 2 | Tracker Sheet | Patient conversion info |
| 3 | Online Consultations | All Zoom consultations |
| 4 | OP Patients | Outpatient details |
| 5 | IP Patients | Inpatient details |
| 6 | Country-wise IP | Patients by country |
| 7 | Vaidya-wise IP | Patients by vaidya |
| 8 | Age-wise IP | Patients by age group |
| 9 | Gender-wise IP | Patients by gender |
| 10 | Disease-wise IP | Patients by condition |
| 11 | VIP Patients | VIP patient list |
| 12 | Repeat patients | Returning patients |
| 13 | Month-wise/Yearly | Time-series data |
| 14 | Cluster-wise | Occupancy by cluster |

### Report Database Schema

```sql
-- Analytics Events for Reporting
CREATE TABLE analytics_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_type TEXT NOT NULL,
    case_id UUID REFERENCES cases(id),
    patient_id UUID REFERENCES patients(id),
    data JSONB,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Report Schedules
CREATE TABLE report_schedules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    report_name TEXT NOT NULL,
    frequency TEXT,  -- 'daily', 'weekly', 'monthly'
    recipients JSONB,
    last_sent_at TIMESTAMPTZ,
    is_active BOOLEAN DEFAULT TRUE
);
```

### Report Generation Endpoints

```javascript
// Example report queries
GET /api/v1/reports/occupancy?month=1&year=2024
GET /api/v1/reports/patients?type=ip&period=month
GET /api/v1/reports/consultations?status=completed
GET /api/v1/reports/export?format=excel
```

---

## ERP Scope & Automation

### Communication Features

| Feature | Implementation |
|---------|---------------|
| Language option | Multi-language support for forms/emails |
| Emails through ERP | Gmail/SMTP integration |
| WhatsApp messages | WhatsApp Business API |
| Social Media Chatbot | Instagram AI chatbot |

### Master File Accessibility

- Admin can access and amendments all master files
- Audit trail for changes
- Version history

### Email Tracking & Reminders

| Metric | Description |
|--------|-------------|
| Daily mail count | Number of emails sent |
| Daily reply count | Number of replies sent |
| Response rate | Percentage of inquiries responded |

### Automated Reminder Sequence

```
No Response for 3 days
        │
        ▼
Reminder 1 (Day 3)
        │
        ▼
No Response
        │
        ▼
Reminder 2 (Day 6)
        │
        ▼
No Response
        │
        ▼
Reminder 3 (Day 9)
        │
        ▼
No Response
        │
        ▼
Phone Call Reminder
```

### Follow-up Mail Automation

| Trigger | Timing | Sender |
|---------|--------|--------|
| Last year patients | 6 months before annual date | PR |
| Discharged patients | 6 weeks after discharge | Vaidya |
| Unresponsive inquiry | After 3 days (x3) | PR |

### Daily Notifications

The system sends alerts for:
- **Next day admissions**: List of patients arriving
- **Zoom call reminders**: Upcoming consultations

### Report Export

- Export to Excel
- Email reports on schedule

---

## Multi-Channel Communication

### Supported Channels

| Channel | Inbound | Outbound | Webhook |
|---------|--------|----------|---------|
| WhatsApp | ✅ | ✅ | `/api/v1/webhook/whatsapp` |
| Email | ✅ (via IMAP) | ✅ (SMTP/Gmail) | - |
| Instagram DM | ✅ | ✅ | `/api/v1/webhook/instagram` |
| SMS (Twilio) | ✅ | ✅ | `/api/v1/webhook/sms/twilio` |
| SMS (Exotel) | ✅ | ✅ | `/api/v1/webhook/sms/exotel` |
| Voice Calls | ✅ | ✅ | `/api/v1/webhook/voice/*` |
| Website Form | ✅ | - | `/api/v1/webhook/enquiry-form` |

---

## Booking Flow with Checkfront Integration

### Complete Booking Flow

```
Patient Inquiry
      │
      ▼
┌─────────────────┐
│  Channel        │
│  Received      │
└────────┬────────┘
         │
         ▼
┌─────────────────┐
│  Case Created   │
│  new_inquiry   │
└────────┬────────┘
         │
         ▼
┌─────────────────┐
│  AI Analysis    │
│  - Persona     │
│  - Priority    │
│  - Intent      │
└────────┬────────┘
         │
         ▼
┌─────────────────┐
│  Draft Response │
│  Generated     │
└────────┬────────┘
         │
    ┌────┴────┐
    │         │
    ▼         ▼
APPROVED    REJECTED
    │         │
    ▼         ▼
Message    New Draft
Sent      Generated
    │         │
    ▼         ▼
Consultation ──► Consultation
Scheduled    Completed
    │              │
    ▼              ▼
Checkfront      Checkfront
Availability  Availability
Check          Check
    │              │
    ▼              ▼
Patient       Advance
Confirms     Payment
Dates        Received
    │              │
    ▼              ▼
Checkfront Booking Created
    │
    ▼
Case Status:
booking_confirmed
    │
    ▼
Pre-Arrival Form
    │
    ▼
Travel Info
Received
    │
    ▼
Taxi Module
Triggered
    │
    ▼
Taxi Booked
    │
    ▼
Patient Arrival
    │
    ▼
Check-In Form
    │
    ▼
Treatment Stay
```

### Checkfront Integration

```javascript
// Check availability
const availability = await checkfront.checkAvailability(startDate, endDate, partySize);

// Create booking
const booking = await checkfront.createBooking({
  itemId,
  startDate,
  endDate,
  guestName,
  guestEmail,
  guestPhone,
  notes
});
```

---

## Patient Journey Stages

| Stage | Case Status | Description |
|-------|-------------|-------------|
| inquiry | new_inquiry | Initial patient inquiry |
| admission_evaluation | qualified_inquiry | Patient qualified |
| consultation_scheduled | consultation_scheduled | Doctor consultation booked |
| consultation_completed | consultation_completed | Consultation finished |
| booking | booking_confirmed | Booking confirmed |
| travel_preparation | awaiting_travel_details | Collecting travel info |
| airport_pickup | taxi_booked | Taxi arranged |
| arrival | patient_arrived | Patient arrived |
| orientation | orientation_pending | Orientation pending |
| treatment_stay | treatment_stay | Active treatment |
| discharge | discharged | Patient discharged |
| post_discharge_followup | post_discharge_followup | 7-day welfare check |

---

## AI-Powered Response System

### System Prompt Principles

- **Warm, unhurried, deeply caring** tone
- **Ayurvedic wisdom** and healing-village context
- **Professional but never clinical** or cold

### Critical Rules

1. **NEVER send a response directly** — always draft for human review
2. **NEVER invent medical facts** not in the knowledge base
3. If unsure about pricing, refer to rate master

---

## Configuration & Setup

### Required Environment Variables

```bash
# App
NODE_ENV=development
PORT=3000

# Database
DATABASE_URL=postgresql://user:pass@host:5432/db

# AI
OPENAI_API_KEY=sk-...
# OR
GEMINI_API_KEY=...
# AND/OR
ANTHROPIC_API_KEY=sk-ant...

# Checkfront
CHECKFRONT_ENABLED=true
CHECKFRONT_API_KEY=...
CHECKFRONT_API_SECRET=...
CHECKFRONT_HOST=https://yourhospital.checkfront.com

# Hospital
HOSPITAL_NAME=Vaidyagrama
HOSPITAL_PHONE_PRIMARY=+91 422 2364200
HOSPITAL_PHONE_TOLLFREE=1800 123 2230
HOSPITAL_WEBSITE=www.vaidyagrama.com

# WhatsApp
WHATSAPP_ENABLED=true

# Email
EMAIL_PROVIDER=gmail

# Payment
PAYPAL_ENABLED=true
RAZORPAY_ENABLED=true
```

---

## Summary

The Vaidyagrama Admissions Intelligence Agent provides a complete, end-to-end solution for managing patient admissions:

1. **Multi-Channel Enquiries**: Website, Phone, Email, WhatsApp, Social Media, Agents, OP, Old Patients
2. **Complete Room Management**: 108+ rooms across 10+ categories with front/back facing, VIP/VVIP levels
3. **Rate Masters**: Rooms, treatments, laundry, Wi-Fi, taxi, lab tests, incidentals
4. **Online Consultation Booking**: Calendly-style scheduling with vaidya-specific slots
5. **Flexible Booking Criteria**: Straight booking up to 5 days, advance payment after
6. **Complete Forms**: Initial, Pre-arrival, C-Form, Check-in with photo
7. **Taxi Module**: Auto-trigger from travel info, driver tracking
8. **Multiple Payment Methods**: UPI, Netbanking, PayPal, Card, Wise
9. **Agent Management**: 30+ agents/group leaders
10. **Comprehensive Reports**: 14+ report types with Excel export
11. **ERP Automation**: Email tracking, reminder sequences, follow-ups, notifications
12. **Checkfront Integration**: Real-time availability and booking