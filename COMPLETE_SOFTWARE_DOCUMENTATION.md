# Vaidyagrama Admissions Intelligence Agent - Complete Software Documentation

> **Last updated:** 16 November 2026 · branch `feat/agent-team-and-outreach` (commit `ef57899`)
>
> This revision keeps every section, table, schema and list of the previous
> version. Where the code has moved on, the original text is kept and an
> **Implementation status** note says what is built today. Sections 20–38 are
> new: they describe modules added since the last revision (safety and graded
> autonomy, the house voice, memory, learning, the Live Agent Console and its
> illustrated AI team, outreach & after-care, the in-house room management
> system, security, tenancy, migrations, the full API, scheduler, demo mode,
> tests, deployment and production readiness). A change log is at the end.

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
20. [Safety, Graded Autonomy & Confidence Scoring](#safety-graded-autonomy--confidence-scoring)
21. [The House Voice, Standing Answers & Tariff](#the-house-voice-standing-answers--tariff)
22. [Memory, Knowledge Grounding & Patient Identity](#memory-knowledge-grounding--patient-identity)
23. [Learning from Staff Edits](#learning-from-staff-edits)
24. [Central Brain & Live Agent Console](#central-brain--live-agent-console)
25. [The AI Team (Illustrated Console)](#the-ai-team-illustrated-console)
26. [Outreach & After-care](#outreach--after-care)
27. [Room Management System (roomsys) & Public Booking Page](#room-management-system-roomsys--public-booking-page)
28. [Staff Console (Dashboard)](#staff-console-dashboard)
29. [Security, Access Control & Patient-Data Audit](#security-access-control--patient-data-audit)
30. [Multi-Tenancy, Onboarding & Tenant Isolation](#multi-tenancy-onboarding--tenant-isolation)
31. [Database & Migrations](#database--migrations)
32. [Complete API Reference](#complete-api-reference)
33. [Scheduled Jobs & Internal Notifications](#scheduled-jobs--internal-notifications)
34. [Demo Mode](#demo-mode)
35. [Testing & Verification](#testing--verification)
36. [Deployment & Operations](#deployment--operations)
37. [Production Readiness & Known Gaps](#production-readiness--known-gaps)
38. [Related Documents](#related-documents)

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

**Added since the last revision:**

- **Graded autonomy with clinical hard-blocks**: every draft gets a 0–100 confidence score and a tier (auto-send / suggest / escalate). Emergencies, medical advice, complaints, refunds, payment and booking confirmations can never auto-send. Auto-send is **off by default**.
- **The house voice**: drafts are written in vaidyagrama's own voice ("Dear … ji", "Namaskar!", "Yours in the service of healing,"), learned from years of patient-relations mail. Settled answers (daily routine, vaccination, no air conditioning, intake form) are reproduced word for word.
- **Patient memory and grounding**: short-term session memory, long-term patient profile, RAG over the knowledge base, cross-channel identity resolution.
- **Learning from staff edits**: per-patient lessons from a single edit, house-wide lessons proposed with evidence and approved by a person.
- **Central Brain**: staff ask questions in plain English ("who arrives in the next three days?") and get answers from live data through 10 safe SQL tools.
- **Live Agent Console with an illustrated AI team**: five helpers process each message desk to desk, live, plus a sixth who runs outreach. Names, taglines and colours are set per hospital.
- **Outreach & after-care agent**: paced, human-rhythm follow-up for prospects and discharged patients, with daily limits, recipient-timezone sending windows, one-click unsubscribe and reply routing to doctors or admissions.
- **In-house Room Management System (roomsys)**: properties, rooms, bookings with a database guarantee against double-booking, check-in/out, housekeeping, doctors, consultations and free 15-minute chats. It replaces Checkfront as the system of record.
- **Public admissions page** (`/book`): written as a clinical admission request, not a hotel booking, with health-data consent.
- **Security**: JWT sign-in with role-based permissions, rate limits, patient-data read auditing, fail-closed configuration.
- **Demo mode**: the whole system runs on an in-memory dataset with no database, and a one-click Windows launcher (`Start AyuIQ.bat`).

### Implementation status at a glance

| Capability | Status today | Where |
|---|---|---|
| WhatsApp, Instagram, SMS (Twilio/Exotel), Voice (Exotel/Twilio), Website form | Built; all routed through one pipeline | `channels/`, `server.js` webhooks |
| Email | Outbound built (Gmail OAuth / SMTP); **inbound not yet built** | `routes/notifications.js` |
| Phone, Agents, OP, Old patients | Filed by staff through **+ New Case** in the console | `POST /api/v1/cases` |
| AI drafting, persona & priority classification | Built and tested | `ai_engine.js`, `classifier.js`, `message_analyzer.js` |
| Graded autonomy & hard-blocks | Built and tested; auto-send off by default | `autonomy/` |
| Room management, bookings, check-in/out, housekeeping | Built (roomsys, migrations 009–010) | `routes/room_management.js` |
| Online consultations & free 15-min chats | Built in roomsys + public booking page | `routes/room_management.js`, `public/book.html` |
| Rate masters, Vaidya master, forms, agent master, reports, legacy rooms API | **API code exists, but not reachable yet**: their tables live only in the quarantined legacy schema, and their permission names are missing from the permission matrix (see §37) | `routes/rates.js`, `consultations.js`, `forms.js`, `agents.js`, `reports.js`, `rooms.js` |
| Checkfront | Optional integration (`CHECKFRONT_ENABLED`); roomsys is the system of record | `checkfront_integration.js` |
| Payments | Recording + staff verification built; gateways are configuration only | `routes/payments.js` |
| Taxi coordination | Built | `routes/operations.js` |
| Outreach & after-care | Built (migration 015) | `outreach/`, `routes/outreach.js` |
| Excel export of reports, PDF of forms | Placeholder endpoints that return "not yet implemented" | `routes/reports.js`, `routes/forms.js` |
| Multi-tenant isolation | Scaffolded (migration 013); **not enforced** | `docs/TENANT_ISOLATION.md` |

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

**Current stack in detail:**

| Layer | Technology |
|---|---|
| Runtime | Node.js ≥ 20, Express 5 (`server.js`), CommonJS |
| Database | PostgreSQL via `pg` pool; optional `pgvector` for semantic memory; optional Redis (`ioredis`) for session memory |
| AI gateway | Provider chosen by `AI_PROVIDER` or by whichever key exists: **OpenRouter** (default, Claude models), OpenAI, or Gemini. Anthropic key used by the Central Brain where configured |
| Model tiers (OpenRouter) | `primary` claude-sonnet-5 (patient-facing copy), `fast` claude-haiku-4.5 (sentiment, language, intent), `brain` claude-sonnet-5 (tool loop), `vision` claude-sonnet-5 (medical reports) |
| Model tiers (OpenAI) | `primary` gpt-4o, `fast` gpt-4o-mini, `brain` gpt-4o, `vision` gpt-4o |
| Embeddings / speech | OpenAI `text-embedding-3-small` (1536 dims); OpenAI Whisper for voice transcription (OpenRouter cannot serve either) |
| Booking engine | In-house Room Management System (`/roomsys`); Checkfront optional |
| Channels | WhatsApp Business Cloud API, Instagram Messaging, Twilio & Exotel (SMS/voice), Gmail OAuth or SMTP (`nodemailer`) |
| Staff console | Vite + TypeScript single-page app in `dashboard/`, served by the API from `dashboard/dist` |
| Public pages | `public/book.html` + `book.js` (admissions request), `public/admin_rooms.html` (legacy room admin) |
| Security | `helmet`, `cors`, `express-rate-limit`, `jsonwebtoken`, `bcryptjs` |
| Logging / monitoring | `winston`; optional Sentry; deep health check at `/api/v1/health/deep` |
| Automation | n8n workflows **retired** (SQL-injectable); replaced by the API and scheduler. See `n8n_workflows/retired/README.md` |
| Tests | Jest (15 suites, 469 tests) + Playwright browser checks in `tools/` |
| Hosting | Docker (node:20-alpine) on Google Cloud Run; GitHub Actions and Cloud Build pipelines |

### System Structure

> **Implementation status:** the tree below is the current repository. Every
> entry from the previous revision is kept. The `forms/` folder was planned but
> never created: forms are served today by `routes/forms.js`.

```
VAIDYAGRAMA Agent/
├── server.js                    # Main application entry point (routes, webhooks, scheduler, static hosting)
├── config/index.js               # Centralized configuration (validates secrets; fails closed in production)
├── branding.js                  # Product + hospital identity (white-label point)
├── ai_engine.js                 # Draft generation with memory, grounding, voice, lessons
├── classifier.js                # Persona + priority scoring
├── message_analyzer.js          # Intent / entity extraction
├── notifications.js             # Automated notifications (SLA, arrivals, silent patients)
├── checkfront_integration.js   # Checkfront booking system (optional)
├── knowledge_base.json          # Hospital knowledge the agent may state as fact
├── ai_system_prompt.md          # Core system prompt
├── routes/                      # API route handlers
│   ├── cases.js                 # Patient case management
│   ├── payments.js              # Payment tracking & draft approvals
│   ├── operations.js            # Taxi, consultations, occupancy
│   ├── intake.js               # Medical file upload & intake forms
│   ├── brain.js                # AI analytics & knowledge engine
│   ├── admin.js                # Administrative functions (staff, audit, lessons, autonomy, learning)
│   ├── auth.js                 # Sign-in, refresh, change password
│   ├── agent.js                # Live Agent Console (simulate, stream, ask, briefing)
│   ├── agent_team.js           # AI team names + outreach-room state
│   ├── outreach.js             # Outreach & after-care (+ public unsubscribe)
│   ├── room_management.js      # Room Management System (/roomsys)
│   ├── rooms.js                # Legacy room master & preferences
│   ├── rates.js                # Rate masters
│   ├── forms.js                # Initial / pre-arrival / C-form / check-in forms
│   ├── consultations.js        # Vaidya master, slots, consultation bookings
│   ├── agents.js               # Agent / group-leader master
│   ├── reports.js              # 14+ reports
│   ├── notifications.js        # Outbound email / WhatsApp, email queue
│   ├── tenants.js              # Multi-hospital administration (super_admin)
│   └── dashboard.js            # Dashboard V2 analytics (not mounted yet)
├── brain/                       # AI Brain (Agent loop with tools)
│   ├── index.js                # Main agent loop
│   ├── tools.js                # Tool definitions
│   ├── executor.js             # Tool execution
│   └── schema_context.js       # What the brain knows about the data model
├── ai/                          # AI utilities
│   ├── intake.js               # Intake form generation
│   ├── sentiment.js           # Message sentiment analysis
│   ├── pdf_parser.js           # Medical file parsing
│   └── multilang.js            # Language detection + reply-in-kind
├── house/                       # vaidyagrama's own voice
│   ├── voice.js                # House style, first-reply shape, India/international tracks, signature
│   ├── sop_answers.js          # Verbatim standing answers
│   └── tariff.js               # Published tariff bands with an expiry
├── memory/                      # Patient memory
│   ├── index.js · session.js · longterm.js · rag.js · vectors.js · identity.js
├── learning/                    # Learning from staff edits
│   ├── index.js · tracker.js · analyzer.js · lessons.js · feedback_prompt.js
├── channels/                    # Multi-channel integrations
│   ├── index.js               # Unified inbound router (one pipeline for all channels)
│   ├── whatsapp.js            # WhatsApp messaging
│   ├── sms.js                 # SMS (Twilio/Exotel)
│   ├── voice.js               # Voice call handling
│   └── instagram.js           # Instagram DM
├── autonomy/                   # Autonomous agents
│   ├── index.js               # Orchestrator (processAutonomy)
│   ├── confidence.js          # 0–100 confidence scorer
│   ├── dispatcher.js          # Task dispatching (tier decision)
│   ├── rules.js               # Automation rules (hard blocks)
│   └── auto_send.js          # Auto-messaging
├── outreach/                    # Outreach & after-care engine
│   ├── engine.js · cadence.js · pacing.js · compose.js · reply_analysis.js
│   ├── likelihood.js · contacts.js · sender.js · timezones.js · unsubscribe.js
│   └── repo_sql.js · repo_demo.js
├── agent_team/                  # The illustrated AI team
│   ├── config.js               # Helper names, taglines, colours
│   └── outreach_room.js        # Outreach room state for the console
├── middleware/                  # auth.js (JWT + roles), security.js (helmet, CORS, limits), phi_audit.js
├── onboarding/self_serve.js     # Self-serve hospital onboarding wizard
├── monitoring/health.js         # Deep health check
├── demo/                        # In-memory demo dataset and handlers
├── migrations/                  # 001–016 SQL migrations (single source of truth)
├── legacy_schema/               # Quarantined old schema files — DO NOT RUN
├── n8n_workflows/retired/       # Retired n8n workflows (must be deactivated)
├── dashboard/                   # Admin dashboard (frontend) — Vite + TypeScript staff console
├── public/                      # book.html + book.js (admissions page), admin_rooms.html
├── scripts/                     # setup, demo, seed_demo, seed_rooms, backup, test_all
├── tests/                       # Jest suites
├── tools/                       # Browser verification scripts (Playwright)
├── docs/                        # Demo guide, outreach, production readiness, tenant isolation, mockups
├── utils/                       # llm_client.js (provider-neutral LLM calls), logger.js
└── forms/                       # Form templates and generators (planned — not created; see routes/forms.js)
    ├── initial_form.js
    ├── pre_arrival_form.js
    ├── c_form.js
    └── checkin_form.js
```

### One inbound pipeline

Every channel converges on `channels/index.js → processIncomingMessage()`:

```
Webhook (WhatsApp / Instagram / SMS / Voice transcript / Web form)
      │
      ▼
Find or create patient (cross-channel identity) and case
      │
      ▼
Store message → recall memory (session, profile, RAG chunks, similar messages)
      │
      ▼
Understand: language, sentiment, intent, entities  (fast model)
      │
      ▼
Classify: persona + priority (clinical intents set a floor)
      │
      ▼
Draft in the house voice, grounded in the knowledge base  (primary model)
      │
      ▼
Payment-detail guard → confidence score → hard rules → tier
      │
      ├─▶ auto_send  (only if enabled for the hospital) → sent, logged, daily digest
      ├─▶ suggest    → Approvals queue, one-click approve
      └─▶ escalate   → urgent notification, a person writes the reply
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

> **Implementation status:**
> - **Website:** the public admissions page (`/book`) files requests through `/api/v1/roomsys/book`, `/roomsys/consultations` and `/roomsys/free-sessions`. Each creates a case, a task, an audit line and a staff notification. External forms can still post to `/api/v1/webhook/enquiry-form`.
> - **Phone calls:** inbound calls arrive on `/api/v1/webhook/voice/exotel` or `/voice/twilio` and are transcribed with Whisper. Without a transcription key the call is recorded and escalated to a person rather than dropped. Calls taken by hand are filed through **+ New Case**.
> - **Emails:** outbound works. **Inbound email processing is not built yet**; replies are pasted in by staff.
> - **Agents/Group Leaders, OP, Old patients:** filed by staff through **+ New Case**. Returning patients are matched automatically by phone or email (`memory/identity.js`).
> - **Database channel values** (`channel_type`): `EMAIL`, `WHATSAPP`, `VOICE_CALL`, `WEBSITE_FORM`, `WALK_IN`, `SOCIAL_MEDIA`, `REFERRAL`, `INSTAGRAM`, `SMS`.
> - **Referral sources** (`referral_source_type`): `DIRECT`, `WEBSITE`, `SOCIAL_MEDIA`, `VAIDYA_REFERRAL`, `TRAVEL_OPERATOR`, `OLD_PATIENT`, `WALK_IN`, `GOOGLE`, `OTHER`.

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

> **Implementation status:** the live room inventory is held by the Room
> Management System (§27) in `properties`, `room_categories` and `rms_rooms`
> (migration 009). Its seed (`POST /api/v1/roomsys/seed`) creates 9 properties
> (Clusters 1–6, Ekanta, Nivrittigrama, Balagrama), 8 room categories (Economy to
> VVIP), 8 amenities and 64 rooms. The demo dataset uses an illustrative
> inventory of 24 rooms in four named clusters (Tulasi, Neem, Brahmi,
> Ashwagandha). The schemas below are the original design and are kept in
> `legacy_schema/schema.sql`. They are **not** applied by `npm run migrate`.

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

> **Implementation status:** `room_level` and `room_facing` enums are created
> by migration 009 for the Room Management System. Preferences are read and
> written through `GET /api/v1/rooms/preferences/case/:caseId` and
> `POST /api/v1/rooms/preferences` (see the access defect in §37).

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

> **Implementation status:** the Rate Master API is written (`routes/rates.js`:
> list/filter, get, create, update, delete, category list, `POST /calculate`,
> `POST /seed`). The `rate_masters` table exists only in
> `legacy_schema/schema.sql`, and `patient_billing` in neither. Room-night
> pricing in roomsys uses its own tables (`pricing_seasons`,
> `pricing_day_of_week`, `pricing_length_stay`, `pricing_special`). What the
> agent may tell a patient about price is governed separately by
> `house/tariff.js` (§21).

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

> **Implementation status:** consultations exist in three places today.
> 1. **Case consultations** (`consultations` table, migration 001), managed at
>    `/api/v1/operations/consultations`. Modes (`consultation_mode`): `ZOOM`,
>    `WHATSAPP_VIDEO`, `GOOGLE_MEET`, `SKYPE`, `ONSITE`.
> 2. **Public consultation booking** in roomsys: `doctors`,
>    `consultation_types` (Initial, Follow-up, Free chat), `doctor_availability`,
>    `doctor_date_availability`, `rms_consultations` and `free_sessions`
>    (migration 009). Patients book from `/book`; free 15-minute chats are
>    requested there too.
> 3. **Vaidya master & slots** API (`routes/consultations.js`), which uses
>    `vaidyas`, `consultation_slots` and `consultation_bookings` from the legacy
>    schema only.
>
> Zoom links are stored on the consultation. There is no live Zoom or Google
> Calendar API call yet (`ZOOM_*` / `CALENDAR_*` settings exist).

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

> **Implementation status:**
> - **Minimum stay:** a course of treatment needs at least **14 nights**. The public page says so up front and warns as dates are entered.
> - **Request, not confirmation:** a booking from the public page is a *request*. A physician screens suitability before the village commits a room, so an anonymous web form never takes inventory out of stock by itself.
> - **Double-booking is impossible by construction:** `POST /roomsys/book` runs in a transaction with a row lock, and migration 010 adds a database exclusion constraint. `v_booking_conflicts` lists any overlaps (it should always be empty).
> - **Validation:** past or reversed dates, invalid email, missing contact details, stays over the maximum and impossible party sizes (1–8 adults, 0–6 children) are rejected.
> - The `booking_rules` table is a design and is not in the migrations. The full case status list is in §17.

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

> **Implementation status:**
> - **Forms API** (`routes/forms.js`): `POST /forms`, `GET /forms/case/:caseId`, the four `GET /forms/{initial|pre_arrival|c_form|checkin}/template` endpoints, `GET /forms/:id`, `DELETE /forms/:id`. It stores into `patient_forms`, which exists only in the legacy schema. `GET /forms/:id/pdf` is a **placeholder** that returns "PDF generation not yet implemented".
> - **Medical intake** is built: `GET /cases/:caseId/intake` generates the intake form, and `POST /cases/:caseId/medical-file` uploads and parses a medical report (`ai/pdf_parser.js`, vision model). Results go into `intake_forms` (migration 001).
> - Medical reports are currently stored as base64 in the database (see §37).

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

> **Implementation status:** taxi coordination is built on `taxi_coordination`
> (migration 001) at `/api/v1/operations/taxi`, with
> `/operations/taxi-bookings` and `POST /operations/taxi-auto-trigger` for the
> pre-arrival auto-trigger. Taxi status (`taxi_status`): `requested → booked →
> dispatched → completed`, or `cancelled`. The console's **Taxi Coordination**
> view shows one row per airport transfer and is searchable. The upcoming-
> arrivals check reminds staff `TAXI_REMINDER_HOURS` (default 3) before pickup.

### Operations Management (from the earlier software documentation)

**Taxi coordination**
- Store pickup location, flight number, arrival datetime
- Assign driver and vehicle
- Send patient confirmation
- Track taxi status: requested → booked → dispatched → completed

**Consultations**
- Schedule online (Zoom/WhatsApp) or onsite consultations
- Track fee collection
- Store meeting links
- Record consultation notes

**Occupancy tracking**
- Record daily room occupancy
- Track rate per day and discounts
- Generate revenue reports
- Monitor occupancy rates

**Follow-ups** (follow-up types in the database: `WELFARE_CHECK`, `ANNUAL_REMINDER`, `MEDICINE_REQUEST`, `CONSULTATION_FOLLOWUP`, `GENERAL`)
- **Post-discharge welfare checks** (7 days after discharge; now the after-care track, §26)
- **Annual treatment reminders** (11 months after discharge; `ANNUAL_REMINDER_MONTHS`)
- **Medicine requests**
- **Consultation follow-ups**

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

Gateway configuration (from the earlier software documentation):

| Gateway | Use Case | Configuration |
|---------|----------|---------------|
| PayPal | International patients | PAYPAL_ENABLED |
| Razorpay | Indian patients | RAZORPAY_ENABLED |
| Stripe | International alternative | STRIPE_ENABLED |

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

> **Implementation status:**
> - Payments are recorded with `POST /api/v1/payments` (status `DETECTED`) and verified by a person with `POST /api/v1/payments/:id/verify` (`VERIFIED`). Verification moves the case to `payment_received`. The database statuses are `DETECTED`, `VERIFIED` and `FAILED`. "APPLIED" is represented by the case reaching `payment_received` / `booking_confirmed`.
> - **Gateways are configuration only.** The `PAYPAL_*`, `RAZORPAY_*` and `STRIPE_*` settings exist, but no gateway SDK or payment webhook is wired in yet.
> - **Published advance amounts** (`house/tariff.js`): international **USD 1000** by bank transfer or PayPal; India **Rs 75,000** by bank transfer.
> - **Safety:** payment confirmation can never auto-send. Drafts are scanned **after** generation for IFSC codes, IBANs, SWIFT/BIC codes, bank account numbers and payment links. A model must never produce payment details, which only ever come from the hospital's own record.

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

> **Implementation status:** two agent registries exist. The roomsys `agents`
> table (migration 009) holds travel agents and booking channels and is used
> by `/api/v1/roomsys/agents`. The Agent Master API (`routes/agents.js`: list,
> get, create, update, delete, bookings per agent, `POST /track`,
> `POST /seed` for the 30 names above) uses `agent_bookings`, which exists only
> in the legacy schema. The two `agents` table shapes differ.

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

> **Implementation status:**
> - **Report endpoints actually defined** (`routes/reports.js`): `/occupancy`, `/ip-patients`, `/op-patients`, `/country-wise`, `/vaidya-wise`, `/age-wise`, `/gender-wise`, `/disease-wise`, `/vip-patients`, `/repeat-patients`, `/time-series`, `/cluster-wise`, `/consultations`, `/tracker`, `/daily-summary`, `/export`. (`/reports/patients?type=ip` above was a design example; the real paths are `/ip-patients` and `/op-patients`.)
> - `/export` is a **placeholder** that returns "Excel export not yet implemented".
> - `analytics_events` is created by migration 001; `report_schedules` exists only in the legacy schema.
> - Reports in use today: the console's **Dashboard**, **Occupancy & Revenue** (`/operations/occupancy/report`), **Analytics** (`/admin/insights`), roomsys occupancy (`/roomsys/reports/occupancy`), and plain-English questions to the Central Brain (§24).
> - All `/reports/*` endpoints are currently blocked by the permission defect in §37.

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

> **Implementation status:**
> - **Language:** replies are written in the patient's own language, detected automatically (`ai/multilang.js`). In the demo a German message gets a German reply.
> - **Master files and audit:** every change is written to `audit_logs`, and every read of patient data to `phi_access_log` (§29).
> - **Silent patients:** `checkSilentPatients` flags enquiries with no reply after `FOLLOWUP_SILENCE_DAYS` (default 3).
> - **Follow-up mail automation** is now done by the Outreach & After-care agent (§26). Prospects are written to on day 0, 4, 11 and 25, then left alone. Discharged patients get notes on day 3, 14, 45 and 180. The day-180 note is about planning a return stay, which covers the annual-return reminder (`ANNUAL_REMINDER_MONTHS`, default 11). The fixed 3/6/9-day reminder chain and the phone-call step are not built as such; the outreach cadence replaces them.
> - **Daily notifications:** upcoming arrivals (with taxi status) and SLA breaches are checked every 30 minutes (§33). There is no Zoom reminder job yet.
> - **Report export:** see the placeholder note in Reports & Analytics.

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

> **Implementation status:**
> - **Email inbound (IMAP) is not built.** Only outbound email works today.
> - **WhatsApp** (`channels/whatsapp.js`): Meta webhook verification (`GET`) and events (`POST`). Handles text, image-with-caption, duplicate deliveries and failed-delivery receipts. Phone numbers are masked in logs, and webhook signatures are checked with `WHATSAPP_APP_SECRET`. WhatsApp used to run through a separate n8n agent with no safeguards; it now goes through the same pipeline as every other channel.
> - **Voice webhooks:** `/api/v1/webhook/voice/exotel` and `/api/v1/webhook/voice/twilio`.
> - **Outbound by staff:** `POST /api/v1/notifications/email`, `/email/template`, `/whatsapp`, `/whatsapp/template`, plus an email retry queue.
> - **Outreach WhatsApp** uses an approved Meta template for first contact (`WHATSAPP_OUTREACH_TEMPLATE`). Without one, WhatsApp is only used inside the 24-hour customer-service window.
> - **Webhook rate limit:** 300 calls per minute.

### Channel Routing (from the earlier software documentation)

All inbound messages are:
1. Received via platform-specific webhooks
2. Routed to n8n for processing (if configured) — **now retired**: every channel goes through `channels/index.js` instead
3. Stored as messages in the database
4. Analyzed by the AI for persona classification
5. Used to generate draft responses for staff approval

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

**Checkfront details (from the earlier software documentation).** The SOP calls Checkfront "checkfriend Software". Configuration:

```
CHECKFRONT_ENABLED=true
CHECKFRONT_API_KEY=<your_api_key>
CHECKFRONT_API_SECRET=<your_api_secret>
CHECKFRONT_HOST=https://yourhospital.checkfront.com
```

`checkAvailability` returns `availability_status` ("rooms_available" / "limited_availability" / "fully_booked"), `room_count`, `available_rooms`, `response_hint` and `manual_review_needed`. `createBooking` returns `success`, `booking_id` and `confirmation_code`.

**Step-by-step booking process (from the earlier software documentation):**

1. **Patient inquiry received:** webhook → new case `new_inquiry` → patient in `patients`, message in `messages`, journey stage `inquiry`.
2. **AI analysis & classification:** persona, priority (HIGH / MEDIUM / LOW, and now CRITICAL), detected intents and a confidence score.
3. **Draft response generation:** grounded in the knowledge base, persona-aware, in the house voice, and by default never sent without approval.
4. **Staff review & approval:** edit if needed. Approve → sent to the patient. Reject → new draft.
5. **Consultation scheduling:** Zoom / WhatsApp video / onsite; case → `consultation_scheduled`.
6. **Consultation completed:** case → `consultation_completed`; AI summary and recommendations.
7. **Availability check:** Checkfront `checkAvailability`, or roomsys `GET /roomsys/availability`.
8. **Advance payment:** `DETECTED` → `VERIFIED` by staff; case → `payment_received`.
9. **Booking creation:** Checkfront `createBooking`, or roomsys booking confirmed by staff (`PATCH /roomsys/bookings/:id/confirm`).
10. **Booking confirmed:** case → `booking_confirmed`. The patient receives dates and duration, what to bring and not bring, dietary guidance for the travel day, airport pickup information and emergency contacts.

> **Implementation status:** the in-house Room Management System
> (`/api/v1/roomsys`, §27) now plays Checkfront's part as the system of record
> for availability and bookings. `checkfront_integration.js` remains as an
> optional connector (`CHECKFRONT_ENABLED`), and `checkfront_sync_log`
> (migration 009) records any synchronisation. Approval now **delivers** the
> message: the SLA is marked met only after a successful send, and a failed
> send is reported as such.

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

**All case statuses in the database** (`case_status`, migration 001), in order:
`new_inquiry`, `awaiting_information`, `qualified_inquiry`,
`consultation_scheduled`, `consultation_completed`, `awaiting_payment`,
`payment_received`, `booking_confirmed`, `awaiting_travel_details`,
`taxi_required`, `taxi_booked`, `patient_arrived`, `orientation_pending`,
`treatment_stay`, `discharged`, `post_discharge_followup`, `closed`.

**Journey stages** (`journey_stage`): `inquiry`, `admission_evaluation`,
`consultation_scheduled`, `consultation_completed`, `booking`,
`travel_preparation`, `airport_pickup`, `arrival`, `orientation`,
`treatment_stay`, `discharge`, `post_discharge_followup`. Progression is
recorded in `patient_journey`. The console's **Patient Journey** view shows one
row per patient and is searchable.

> **Implementation status:** the 7-day welfare check is now done by the
> after-care track of the outreach agent (day 3, 14, 45, 180), which writes to
> the patient directly and routes the reply to the doctors (§26).

---

## AI-Powered Response System

### System Prompt Principles

- **Warm, unhurried, deeply caring** tone
- **Ayurvedic wisdom** and healing-village context
- **Professional but never clinical** or cold

Further principles (from the earlier software documentation):

- Never use pressure language, urgency, or sales tactics
- Never promise specific treatment outcomes
- Always acknowledge the person first, then the health concern
- Use "we" not "I" — the whole healing village speaks

### Critical Rules

1. **NEVER send a response directly** — always draft for human review
2. **NEVER invent medical facts** not in the knowledge base
3. If unsure about pricing, refer to rate master

Further rules (from the earlier software documentation):

4. If unsure about pricing, say "our team will provide an accurate estimate"
5. Never share specific room availability numbers — say "we have possibilities"
6. **NEVER auto-confirm bookings** or payment receipt — require staff verification
7. If a patient mentions an emergency, immediately flag for urgent staff attention

### Response Workflow

```
Patient Message
      │
      ▼
AI Analyzes Message
      │
      ▼
AI Classifies Persona & Priority
      │
      ▼
AI Generates Draft Response
      │
      ▼
Staff Reviews Draft
      │
      ├─▶ APPROVE ──▶ Message Sent to Patient
      │
      └─▶ REJECT ──▶ New Draft Generated
```

### Classification details

**Personas** (`persona_type`): `SERIOUS ADMISSION`, `CONSULTATION FIRST`,
`PRICE COMPARISON`, `GENERAL AYURVEDA INTEREST`, `LONG TERM PLANNING`.
(The earlier documentation wrote these with underscores: `SERIOUS_ADMISSION`,
`CONSULTATION_FIRST`, `PRICE_COMPARISON`, `GENERAL_AYURVEDA_INTEREST`,
`LONG_TERM_PLANNING`.)

**Intents** (`message_analyzer.js`): `admission_inquiry`, `room_availability`,
`consultation_request`, `treatment_info`, `pricing_inquiry`, `follow_up`,
`payment_confirmation`, `travel_details`, `taxi_request`, `general_inquiry`,
`emergency`, `medical_advice`, `complaint`, `refund_request`. Every intent the
analyser can emit is scored by the safety matrix, and a test enforces this.

**Priority** (`classifier.js`): lead-quality score ≥ 8 → `HIGH`, ≥ 4 →
`MEDIUM`, otherwise `LOW`. Clinical intents set a floor: an **emergency is
always `CRITICAL`**, a clinical question or complaint is raised to `HIGH`, and a
refund dispute is raised to `HIGH`. This stops a chest-pain message from
sinking below a question about room rates.

> **Implementation status of the rules above:**
> - **Rule 1** is still the default. Auto-send is **off** for every hospital until an admin turns it on, and even then only drafts that score ≥ 92 and pass every hard rule can auto-send (§20).
> - **Rule 3** is now handled by `house/tariff.js`. The agent may state the *published daily band* while it is fresh, but never a total, a quote or a discount (§21).
> - **Rules 6 and 7** are enforced in code by hard-blocks, not just by the prompt: emergencies get a fixed, reviewed safety reply with no model call, plus an urgent escalation.
> - Drafts carry `confidence_score`, `autonomy_tier` and `decision_reasons`, all shown in the Approvals queue.

---

## Configuration & Setup

### Required Environment Variables

```bash
# App
NODE_ENV=development
PORT=4817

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

Additional variables from the earlier software documentation:

```bash
WHATSAPP_PHONE_NUMBER_ID=...
WHATSAPP_ACCESS_TOKEN=...
EMAIL_PROVIDER=gmail  # or smtp
GMAIL_CLIENT_ID=...
GMAIL_CLIENT_SECRET=...
GMAIL_REFRESH_TOKEN=...
```

### Getting started

```bash
cp .env.example .env                 # fill in each section
npm install
npm run generate-secrets             # JWT secrets
npm run validate                     # check configuration
npm run migrate                      # apply migrations 001–016
npm run create-admin                 # first staff account
npm run build:dashboard              # build the staff console
npm start                            # or: npm run dev (nodemon)
```

No database? `npm run demo`, or double-click `Start AyuIQ.bat` (§34).

Other scripts: `npm run seed-demo`, `npm run seed-rooms`, `npm run backup`,
`npm run test-ai` (live AI check), `npm test`, `npm run test:coverage`,
`npm run demo:reset`, `npm run verify:console`.

### Complete environment variable reference

Every variable read by `config/index.js` and the modules. **Bold** variables
are read by the code but missing from `.env.example`. Add them there when you
next edit it.

| Group | Variables (default) |
|---|---|
| Hospital identity | `HOSPITAL_NAME`, `HOSPITAL_TAGLINE`, `HOSPITAL_WEBSITE`, `HOSPITAL_ADDRESS`, `HOSPITAL_PHONE_PRIMARY`, `HOSPITAL_PHONE_TOLLFREE`, `HOSPITAL_TIMEZONE` (Asia/Kolkata), `HOSPITAL_COUNTRY`, `HOSPITAL_LOGO_URL`, `HOSPITAL_BRAND_COLOR`, `EMAIL_FROM`, `EMAIL_FROM_NAME`, `AGENT_NAME`, **`AGENT_SIGNOFF`** |
| Application | `NODE_ENV`, `PORT` (4817), `APP_URL` (public address; used in unsubscribe links), `DASHBOARD_URL`, `DEFAULT_CURRENCY` (INR), **`DEMO_MODE`** (false; refused in production), **`AYUIQ_SKIP_DOTENV`** |
| Database | `DATABASE_URL`, `DB_POOL_MIN`, `DB_POOL_MAX`, `DB_SSL` |
| Security | `JWT_SECRET`, `JWT_EXPIRES_IN` (15m), `JWT_REFRESH_SECRET`, `JWT_REFRESH_EXPIRES_IN` (7d), `BCRYPT_ROUNDS`, `MOCK_ADMIN_EMAIL`, `MOCK_ADMIN_PASSWORD` (demo only), `CORS_ORIGINS`, `RATE_LIMIT_WINDOW_MS` (900000), `RATE_LIMIT_MAX` (1000), **`WEBHOOK_API_KEY`** |
| AI chat | `AI_PROVIDER` (openrouter / openai / gemini / none; inferred from keys), **`OPENROUTER_API_KEY`**, `OPENAI_API_KEY`, `OPENAI_MODEL`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `ANTHROPIC_API_KEY`, **`AI_API_KEY`**, `AI_BASE_URL`, `AI_MODEL` / `AI_MODEL_PRIMARY`, `AI_MODEL_FAST`, `AI_MODEL_BRAIN`, `AI_MODEL_VISION`, `AI_TEMPERATURE` (0.7), `AI_MAX_TOKENS` (1000), `AI_REQUEST_TIMEOUT_MS`, `AI_FALLBACK_ENABLED` |
| Embeddings & speech | `EMBEDDING_API_KEY`, `EMBEDDING_PROVIDER`, `EMBEDDING_BASE_URL`, `EMBEDDING_MODEL` (text-embedding-3-small), `EMBEDDING_DIMS` (1536), `TRANSCRIPTION_API_KEY`, `TRANSCRIPTION_BASE_URL`, `TRANSCRIPTION_MODEL` (whisper-1) |
| WhatsApp | `WHATSAPP_ENABLED`, `WHATSAPP_API_URL`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_APP_SECRET`, **`WHATSAPP_OUTREACH_TEMPLATE`**, **`WHATSAPP_OUTREACH_TEMPLATE_LANG`** (en) |
| Instagram | `INSTAGRAM_ENABLED`, `INSTAGRAM_PAGE_ACCESS_TOKEN`, `INSTAGRAM_VERIFY_TOKEN`, `INSTAGRAM_APP_SECRET` |
| Email | `EMAIL_PROVIDER` (gmail / smtp), `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE` |
| SMS & voice | `SMS_ENABLED`, `SMS_PROVIDER`, `VOICE_ENABLED`, `VOICE_PROVIDER`, `EXOTEL_SID`, `EXOTEL_API_KEY`, `EXOTEL_API_TOKEN`, `EXOTEL_TOLL_FREE`, `EXOTEL_VIRTUAL_NUMBER`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` (`.env.example` calls it `TWILIO_PHONE_NUMBER`) |
| Booking & payments | `CHECKFRONT_ENABLED`, `CHECKFRONT_API_KEY`, `CHECKFRONT_API_SECRET`, `CHECKFRONT_HOST`, `PAYPAL_ENABLED`, `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_MODE`, `RAZORPAY_ENABLED`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `STRIPE_ENABLED`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` |
| Calendar & video | `CALENDAR_ENABLED`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`, `GOOGLE_CALENDAR_ID`, `ZOOM_ENABLED`, `ZOOM_ACCOUNT_ID`, `ZOOM_CLIENT_ID`, `ZOOM_CLIENT_SECRET` |
| Outreach | **`OUTREACH_IDENTIFIER_KEY`** (set once, never change: it keys the opt-out hashes), **`OUTREACH_UNSUBSCRIBE_SECRET`** (defaults to `JWT_SECRET`) |
| Caching & monitoring | `REDIS_ENABLED`, `REDIS_URL`, `REDIS_SESSION_TTL`, `SENTRY_DSN`, `LOG_LEVEL` |
| Backups | **`GCS_BACKUP_BUCKET`**, **`GCS_KEY_FILE`**, **`BACKUP_RETENTION_DAYS`** |
| Business rules | `SLA_RESPONSE_HOURS` (12), `AUTO_APPROVE_CONFIDENCE` (0.92), `AUTO_APPROVE_AFTER_HOURS` (2), `FOLLOWUP_SILENCE_DAYS` (3), `AUTO_FOLLOWUP_DAYS` (7), `ANNUAL_REMINDER_MONTHS` (11), `TAXI_REMINDER_HOURS` (3) |
| n8n (retired) | `N8N_WEBHOOK_BASE_URL`, `N8N_API_KEY` |

**Fail-closed configuration.** In production the server refuses to start if
`JWT_SECRET` is missing, if `DEMO_MODE` is on, or if the database is
unreachable. It never serves patients from in-memory fixtures. In development
it prints a loud warning instead.

---

## Safety, Graded Autonomy & Confidence Scoring

`autonomy/` decides what happens to every draft. Hard-blocks are enforced by
tests that fail loudly if anyone weakens them.

### Confidence score (0–100) — `autonomy/confidence.js`

| Signal | Points | Question |
|---|---|---|
| Intent type | 30 | Is this a safe, simple intent? |
| KB match quality | 20 | Was the answer grounded in verified knowledge? |
| Entity completeness | 20 | Do we know enough about the patient? |
| Message complexity | 15 | One clear question, or many topics? |
| Draft quality | 15 | Does the draft itself read confidently? |

Self-doubt in a draft ("I am not sure… please verify with our team") and
self-escalation are **hard gates**. Without that gate, such a draft once scored
94. The audit reason names the intent that actually governed the score.

### Tiers — `autonomy/dispatcher.js`

| Tier | Rule | Action |
|---|---|---|
| `auto_send` | score ≥ **92** **and** auto-send enabled for the hospital **and** no hard rule fired | Sent immediately, logged in `auto_send_log`, staff told in a daily digest. Capped at 10 per hour |
| `suggest` | score ≥ **70** | Approvals queue, one-click approve |
| `escalate` | anything else, or any hard rule | Urgent notification; a person writes or edits the reply |

Auto-send is **off by default** (`autonomy_config.auto_send_enabled = FALSE`).
Admins switch it with `POST /admin/autonomy/enable|disable` and adjust the
thresholds with `PATCH /admin/autonomy/thresholds`. Every decision is written to
`autonomy_decisions`.

### Hard rules — `autonomy/rules.js` (first block wins)

| Rule | Blocks auto-send when… |
|---|---|
| `emergency_keywords` | the message contains emergency or distress keywords |
| `booking_confirmation` | it confirms, modifies or cancels a booking |
| `payment_related` | it involves payments, refunds or billing |
| `medical_advice` | the patient asks for specific medical advice or a diagnosis |
| `complaint` | the patient is complaining or dissatisfied |
| `first_message_new_patient` | it is a new patient's first message (always a human welcome) |
| `legal_or_liability` | it mentions legal, insurance or liability concerns |
| `price_commitment` | the draft commits to a specific price |
| `availability_commitment` | the draft commits to specific room or date availability |
| `sensitive_health_info` | the patient shared sensitive health details |
| `auto_send_master_disabled` | auto-send is switched off for the hospital |

The intents `medical_advice`, `emergency`, `complaint`, `refund_request`,
`payment_confirmation` and `booking_confirmation` can **never** auto-send.

### Emergencies

For a message such as *"tightness in my chest, my left arm is numb, what remedy
should I take?"* the score is **0**, it is hard-blocked, **no model is asked
for a remedy**, and a fixed, reviewed safety reply tells the person to get
emergency care. The case is filed `CRITICAL` and escalated.

### The road to more autonomy

Full autonomy is the wrong target for a clinical intake path; graded autonomy
is the ceiling. Start at 0% auto-send, run about four weeks in shadow mode,
then promote intent classes whose staff override rate stays under 5%.
Realistically that reaches **60–75%** of messages. Clinical questions, money,
complaints and emergencies stay with a person permanently.

| Tier | Traffic |
|---|---|
| Auto-send | FAQ, logistics, travel, dietary |
| Suggest | Pricing, availability, scheduling |
| Escalate | Clinical, payment, complaint, emergency — **human only, always** |

---

## The House Voice, Standing Answers & Tariff

`house/` makes drafts read as vaidyagrama wrote them. The rules come from the
hospital's own patient-relations mail templates, not from preference.

### Voice — `house/voice.js`

- **"ji" is the house default for every patient**, Indian or international ("Dear Anke ji").
- **"Namaskar!"** on its own line. Exclamation marks are house style, not marketing noise.
- The trailing ellipsis, the lowercase house name **vaidyagrama**, and "&" for "and".
- Replies close with **"Yours in the service of healing,"** or the full village signature, not "Vaidyagrama Admissions". The full signature block is used for confirmed patients.
- **Residency decides the track.** India and international enquiries differ in visa guidance, currency, advance amount and the insurance paragraph. An unknown country is treated as international.
- A fixed **shape for a first reply** and a list of the medical details to ask for.

### Standing answers — `house/sop_answers.js`

Settled answers are **reproduced word for word** (`verbatim: true`), never
paraphrased: the **daily routine**, the position on **vaccination** ("The
decision has to be that of the patient."), **eco construction and comfort**
(mud blocks, no air conditioning by design), and the **medical intake form**.
The house voice applies to the sentences around them, not to them.

### Tariff — `house/tariff.js`

| Track | Daily band | Advance | How to pay the advance |
|---|---|---|---|
| International | about USD 140–150 per person per day | USD 1000 | bank transfer or PayPal |
| India | about Rs 9000–11000 per person per day | Rs 75000 | bank transfer |

**Covers:** accommodation and diet food, treatments, medicines while in
treatment, and consultations. **Excludes:** internet, taxi, laundry and
take-home medicines.

The agent may state the **band** but never a total, a quote, a discount or any
arithmetic ("21 nights at $150 is $3,150" is a quotation, and quotations come
from a person). The band carries its own date (`as_of: 2025-03-01`) and expires
after **6 months**. **As of this revision the band is stale**, so the agent
does not quote it and says a colleague will confirm the current rate. Update
`as_of` together with the figures when patient relations publishes new ones.

---

## Memory, Knowledge Grounding & Patient Identity

`memory/` gives every draft what the hospital knows about this person and this
question.

| Layer | Module | What it holds |
|---|---|---|
| Short-term session | `session.js` | Last 24 hours per patient: last 20 messages, entities and intents this session, active case. Redis when available, PostgreSQL otherwise |
| Long-term profile | `longterm.js` | Facts extracted after each exchange (arrival date, condition, companions) and soft preferences (room, diet, language, budget) in `conversation_context`. Additive: keys are never deleted |
| Knowledge grounding (RAG) | `rag.js` | `knowledge_base.json` chunked (~300 words), embedded into `kb_embeddings`; the top 3 chunks per message go into the prompt. Falls back to keyword match without pgvector |
| Semantic recall | `vectors.js` | Message embeddings (1536 dims) in `message_embeddings`; "what has this patient asked before that relates to now?" |
| Identity | `identity.js` | Same person across WhatsApp, email and web: exact phone/email match, then name + country fuzzy match (confidence 0.6), else a new patient. Links in `patient_identity_links` |

The agent may only **state as fact** what is in the matched knowledge-base
articles. The Live Agent Console shows those articles in its third panel. The
knowledge base is synced at start-up (`initMemory`).

---

## Learning from Staff Edits

`learning/` turns coordinators' edits into better drafts, with a person in the
loop.

1. **Capture** (`tracker.js`): every reply a staff member sends records an **edit ratio** (0.00 sent as drafted … 1.00 completely rewritten) in `draft_edit_feedback`.
2. **Lessons** (`lessons.js`), in two scopes:
   - **patient**: one edit is enough. If "Dear Margaret" is edited to "Dear Mrs Sullivan", Margaret is addressed that way from then on, and only Margaret.
   - **global**: proposed with its evidence attached; **a person approves it** before it changes anything a patient reads (`GET /admin/lessons`, `POST /admin/lessons/:id/review`; console view **What it has learned**).
   - A newer lesson supersedes the one it contradicts.
3. **Patterns** (`analyzer.js`): nightly at **2 AM**, edits with ratio > 0.15 are analysed in batches. Patterns seen **5+ times** are promoted to active in `learned_patterns`. Runs are logged in `learning_run_log`.
4. **Feedback prompt** (`feedback_prompt.js`): active patterns relevant to the intent, case status and country are injected as a **LESSONS LEARNED** block into every draft prompt.

Admin endpoints: `GET /admin/learning/summary`, `GET /admin/learning/stats`,
`POST /admin/learning/run`.

---

## Central Brain & Live Agent Console

### Central Brain — `brain/`

Staff ask in plain English. The brain answers from live data through **10 tools**
that build safe, parameterised SQL. It makes at most 6 tool calls per question.

`get_overview_stats`, `query_cases`, `group_cases_by`, `query_patients`,
`query_revenue`, `query_ai_performance`, `query_messages`,
`get_patient_journey`, `calculate_funnel`, `query_learned_patterns`.

Conversations are stored (`brain_conversations`, `brain_messages`,
`brain_query_log`, migration 008). Endpoints: `POST /brain/ask`,
`GET /brain/status`, `GET|DELETE /brain/conversations[/:id]`.

### Live Agent Console — `routes/agent.js`

This shows the reasoning the agent normally does invisibly. It is **not a
mock**: `POST /agent/simulate` runs the same understanding, classification,
retrieval, drafting and autonomy scoring an inbound WhatsApp message goes
through, and returns the result as a trace instead of filing a draft. If the
console refuses to auto-send a clinical question, so does the real pipeline.

Five panels per run:

1. **What it understood:** language, sentiment, urgency
2. **How it classified:** intent, persona, priority
3. **What it may state as fact:** the matched knowledge-base articles
4. **What it wrote**
5. **What happens to it:** score out of 100, tier and reasons

Preset scenarios: Routine enquiry, Clinical question, Medical emergency, Price
comparison, Non-English message (German), Payment claim, Frustrated patient.

| Endpoint | Purpose |
|---|---|
| `GET /agent/scenarios` | Preset messages, including failure cases |
| `POST /agent/simulate` | Run the pipeline, return every stage |
| `POST /agent/simulate/stream` | The same, streamed stage by stage as NDJSON as each finishes |
| `POST /agent/ask` | Operational question answered only from the live record (e.g. "Who arrives in the next three days, and is their transport arranged?") |
| `GET /agent/briefing` | Written shift handover: what needs attention first, who is in the house, what money is outstanding |

The console does not return the provider's raw error text. A streamed run stops
before its next model call once the browser leaves.

---

## The AI Team (Illustrated Console)

The Live Agent Console draws the agent as a small team, so someone who has
never seen the software can follow what the AI does behind the scenes. Each
helper is a **real stage of the pipeline**.

| Desk | Default name | Tagline | Job |
|---|---|---|---|
| Front Desk | Tulsi | First to say Namaskar | Receives the message; language, sentiment |
| Sorter | Neem | Goes strictly by the rulebook | Intent, persona, priority |
| Librarian | Brahmi | Never forgets an approved fact | Knowledge-base grounding |
| Writer | Madhu | Words as warm as honey | Drafts the reply |
| Booking Manager | Chandan | Keeps a cool head | Score, tier, hand-off |
| Outreach | Elaichi | Writes the way your team would | Outreach & after-care, full time |

**Incoming room:** the five helpers pass each message desk to desk, then hand it
to **Your Team** behind glass. Runs are live via `/agent/simulate/stream`, so
the Writer types for exactly as long as the real draft takes. Each card says
whether its step used AI, fixed rules or a lookup, and the real time it took.
**Replay** re-plays a run without a new AI call, and there is a step-by-step
mode for presenting.

**Outreach room:** Elaichi's desk is drawn from the outreach engine's own state
(`GET /agent/outreach-room`, polled every 15 seconds, animating only what
changed). It shows the due-note board, stage drawers, clocks for where
recipients live (lit by the engine's own sending-window check), daily-limit
jars, and pigeonholes showing where each reply went. Contacts are counted in
SQL, not read from a capped list.

**Settings** (System Settings → Your AI team; `GET|PUT /agent/team`, admin only;
`agent_team_config`, migration 016): each helper's name (≤ 18 characters),
tagline (≤ 40) and colour (leaf, teal, indigo, saffron, plum, terracotta,
turmeric, peacock), plus display (`both` / `title`), pace (`relaxed` /
`normal` / `brisk`) and time of day (`auto` / `day` / `night`). These are
**display text only**: renaming the Writer cannot change what the Writer may
do. Input is cleaned of control characters and angle brackets.

Design mockups are in `docs/mockups/agent-team/`.

---

## Outreach & After-care

An agent that writes to people the team would otherwise chase by hand, at the
pace a person on the team would keep. Full guide: `docs/OUTREACH.md`.

### Two tracks

| Track | Who | Cadence |
|---|---|---|
| **Prospect** | Imported contacts: past enquirers, event contacts, referrals, former patients | Day 0 first note → day 4 gentle follow-up → day 11 something useful → day 25 last note, door left open. Then silence |
| **After-care** | Discharged patients (enrolled automatically) | Day 3 welfare check → day 14 routine & medicines → day 45 how are you now → day 180 planning a return stay |

### Replies stop the sequence and are routed

| Reply | What happens |
|---|---|
| "stop", "not interested", "remove me", unsubscribe link | Never written to again, even if re-imported later (keyed-hash suppression) |
| Possible emergency (chest pain, can't breathe…) | **Urgent** notification to the medical team and admissions |
| Health concern (pain back, rash, fever, stopped medicines…) | **High-priority** notification to the medical team, naming the patient's vaidya |
| Asking for more medicines | Notification to the medical team for the vaidya |
| Any other after-care reply | Shared with the medical team (normal priority) |
| Wants a vaidya / online consultation | Case filed for admissions (high priority) |
| Dates, booking, visa, advance | Case filed for admissions (high priority) |
| Questions | Case filed for admissions |
| "Not now / next year" | Case filed; checked back on once, about 90 days later |

A WhatsApp reply also goes through the normal drafting path, with its
safeguards. A "stop" never gets a drafted answer. Email replies are recorded by
hand until an inbound mailbox exists. Each prospect gets a **likelihood to
come** score with its reasons.

### Staying out of the spam folder

- **Hard daily limits:** 25 notes in all, 10 first notes, 10 WhatsApp (adjustable: total 1–200, new 0–100, WhatsApp 0–100).
- **The recipient's daytime:** 10:00–18:00 in their own timezone, Monday–Saturday, with a few minutes of jitter.
- Never two notes to one person within **3 days**.
- **Review mode by default:** every note waits in *Waiting for you* until a person presses **Send**. Automatic mode can be switched on under *Pace & limits*, which only hospital admins can change.
- Every email carries a one-click unsubscribe link and `List-Unsubscribe` headers. The link opens a "Stop these notes?" button rather than unsubscribing on open, because mail scanners open every link.
- **WhatsApp only with consent**, and a first message only through an approved template.

### Wording and import

The notes are **fixed text** in the house voice (`outreach/compose.js`), not
generated. They contain no prices, outcomes or clinical claims, and a test
enforces this. The medical director should read the after-care notes once
before switching on.

Import via **Outreach → Add contacts** (paste or CSV:
`name,email,phone,country,condition,source,whatsapp_opt_in`). Every row needs an
email or phone; a bare 10-digit number is treated as Indian. The importer must
confirm that everyone on the list has been in touch with vaidyagrama or agreed
to hear from it. **Never import purchased or scraped lists** (unlawful under
GDPR and DPDP, and the fastest way to get the domain and number blocked).

### Data and code

Tables (migration 015): `outreach_settings`, `outreach_contacts`,
`outreach_messages`, `outreach_suppressions`. Modules: `cadence.js`,
`pacing.js`, `compose.js`, `reply_analysis.js`, `likelihood.js`, `engine.js`,
`contacts.js`, `sender.js`, `timezones.js`, `unsubscribe.js`, `repo_sql.js` /
`repo_demo.js`. The round runs every 30 minutes with the scheduler.
Permissions: `outreach:read` (medical, admissions, admins), `outreach:write`
(admissions, admins), `outreach:settings` (admins).

---

## Room Management System (roomsys) & Public Booking Page

The in-house booking engine at `/api/v1/roomsys` (`routes/room_management.js`),
which replaces Checkfront as the system of record.

### Data model (migration 009, hardened by 010)

`properties`, `floors`, `room_categories`, `rms_rooms`, `room_amenities`,
`room_amenity_assignments`, `room_beds`, pricing (`pricing_seasons`,
`pricing_day_of_week`, `pricing_length_stay`, `pricing_special`), `guests`,
`bookings`, `booking_rooms`, `booking_waitlist`, `room_housekeeping`,
`room_changes`, `booking_communications`, `doctors`, `consultation_types`,
`doctor_availability`, `doctor_date_availability`, `rms_consultations`,
`free_sessions`, `agents`, `old_patients`, `booking_channels`,
`checkfront_sync_log`, `daily_room_stats`.

Enums: `room_type`, `room_level`, `room_facing`, `room_status`, `bed_type`,
`room_source`, `booking_status`, `booking_source`, `housekeeping_status`,
`pricing_season`.

**Integrity (010):** transaction + row lock on booking, a database exclusion
constraint against overlapping bookings, and the `v_booking_conflicts` view.

### Capabilities

- Availability search, booking requests, confirm / cancel, check-in / check-out
- Properties, categories, rooms, housekeeping status
- Doctors, consultation types, doctor availability, consultation booking, free 15-minute chat requests
- Travel agents, booking channels, occupancy report
- Staged demo seed: `POST /roomsys/seed?stage=1|2|3|reset` (see `SEED_ROOMS_README.md`)
  - **Stage 1:** 9 properties, 8 categories, 8 amenities
  - **Stage 2:** 64 rooms, 3 guests, 3 bookings
  - **Stage 3:** 4 doctors with schedules, 4 consultation types, 5 consultations, 3 free-session requests, 3 travel agents, 5 booking channels, housekeeping

### Public admissions page — `/book`

`public/book.html` + `public/book.js`, running under the strict
Content-Security-Policy with no inline script. Its content comes from the same
knowledge base the agent answers from, so the page and the agent cannot
contradict each other.

- **Request a room / Send request** (not "Confirm booking"); the confirmation says **"Request Received"** with a reference
- Rooms grouped by kind, showing how many are free; descriptions written from room data (no false "air conditioning")
- 14-night minimum stated up front and warned about live
- 1–8 adults (default 1), 0–6 children; all 195 countries
- **Explicit consent** required before health information can be sent
- Answers what a stay involves: minimum stay, food, the airport, visas, companions, medication, no air conditioning
- Book a consultation (doctor, date, time slot) or request a free 15-minute chat
- Each request files a case, a task, an audit line and a staff notification at once

`/rooms-admin` serves the legacy single-file staff page `admin_rooms.html`
(dashboard, rooms, bookings, check-in/out, housekeeping, consultations,
doctors, agents, reports). It is the last page that still needs an
inline-script CSP exception.

---

## Staff Console (Dashboard)

A Vite + TypeScript single-page app (`dashboard/`), built with
`npm run build:dashboard` and served by the API at `/`. Sign-in is required.
The theme switch offers Light, Match system or Dark (☀ ◐ ☾), applied before
first paint and remembered per browser.

| Section | Views |
|---|---|
| **Core** | Agent Console (LIVE), Dashboard, Cases, Approvals, Payments |
| **Operations** | Patient Journey, Consultations, Taxi Coordination, Occupancy & Revenue, Follow-ups, Outreach |
| **Intelligence** | Analytics, What it has learned, Knowledge Base, Templates, Automations |
| **Admin** | Staff, Integrations, Audit log, Settings (including *Your AI team*) |

Notes:

- **+ New Case** files phone and walk-in enquiries, with an audit line.
- **Approvals** shows each draft's score, tier and reasons. Approval and delivery are separate events, and a failed send is reported.
- **Cases** filters by status, priority, channel and search; channels are shown with display labels.
- The console polls only the supervision surface: 4 requests a minute.
- `dashboard/websocket.js` exists for live updates.

---

## Security, Access Control & Patient-Data Audit

### Sign-in and roles

JWT access tokens (15 minutes) with refresh tokens (7 days); passwords hashed
with bcrypt. Endpoints: `POST /auth/login`, `/auth/refresh`, `GET /auth/me`,
`POST /auth/change-password`, `/auth/logout`.

Roles, from lowest to highest privilege: `readonly`, `reception`, `medical`,
`accounts`, `admissions`, `hospital_admin`, `super_admin`.

| Permission | Roles |
|---|---|
| `cases:read` | all roles |
| `cases:write` | admissions, hospital_admin, super_admin |
| `cases:delete` | hospital_admin, super_admin |
| `drafts:read` / `approve` / `reject` | admissions, hospital_admin, super_admin |
| `payments:read` | accounts, admissions, hospital_admin, super_admin |
| `payments:verify` | accounts, hospital_admin, super_admin |
| `operations:read` | all roles |
| `operations:write` | reception, medical, admissions, hospital_admin, super_admin |
| `outreach:read` | medical, admissions, hospital_admin, super_admin |
| `outreach:write` | admissions, hospital_admin, super_admin |
| `outreach:settings` | hospital_admin, super_admin |
| `admin:read` / `admin:write`, `staff:*`, `insights:read`, `audit:read` | hospital_admin, super_admin |
| `knowledge_base:read` | admissions, medical, hospital_admin, super_admin |
| `knowledge_base:write` | hospital_admin, super_admin |
| `tenants:*`, `platform:settings`, `webhook:inbound` | super_admin |

### Protections

- **Every route carries an explicit permission.** Auth fails closed: a missing `JWT_SECRET` no longer grants anonymous admin.
- **Rate limits:** API 1000 requests / 15 min (sized above the console's own idle cost), sign-in 10 attempts / 15 min, webhooks 300 / min.
- `helmet` security headers, strict CSP (`script-src 'self'`), CORS allow-list, request IDs, request logging, an input sanitiser that preserves arrays, JSON 404s for API paths.
- Webhook signature checks (WhatsApp `WHATSAPP_APP_SECRET`, Instagram `INSTAGRAM_APP_SECRET`).
- Payment details are never generated by a model (post-generation guard).
- CI scans for committed secrets; test fixtures build keys at runtime.

### Patient-data audit — `middleware/phi_audit.js` (migration 014)

This records **who looked at which patient's information, and when**: reads,
not just changes. It is required under India's DPDP Act 2023 and GDPR
Article 15, and is the main defence against insider browsing. It never blocks a
clinician, writes after the response, records identifiers only (never record
contents), and logs only successful reads. Views: `v_patient_access_report`,
`v_unusual_phi_access`. Change history lives in `audit_logs`.

---

## Multi-Tenancy, Onboarding & Tenant Isolation

AyuIQ is built to serve several hospitals: a `tenants` table, `tenant_id` in
every JWT, and a `super_admin` role. White-label identity lives in
`branding.js` and the per-tenant branding endpoint.

- **Tenant administration** (`/tenants`, super_admin): list, create, branding, suspend / unsuspend, usage, invite, onboarding progress. Billing tables: `subscription_plans`, `usage_records`, `tenant_invitations`, `onboarding_steps` (migration 006).
- **Self-serve onboarding** (`/onboarding`, token-based): 1 create account → 2 verify email (OTP) → 3 hospital profile → 4 connect WhatsApp → 5 upload knowledge base → 6 invite team → 7 test message → 8 go live.
- **Tenant isolation is not enforced yet.** Migration 013 adds `tenant_id` to all room-management tables and creates row-level-security policies, **deliberately not enabled**. This is safe for Vaidyagrama alone and a **blocker before a second hospital**. The six-step enablement runbook is in `docs/TENANT_ISOLATION.md`. Check readiness with `v_tenant_isolation_status`.

---

## Database & Migrations

`migrations/` is the **single source of truth**. Apply with `npm run migrate`,
which keeps a `schema_migrations` ledger. `legacy_schema/` holds two old files
that must **never be run** (`schema_room_management.sql` opens with
`DROP TYPE … CASCADE`, and `schema.sql` has no `tenant_id`).

| # | Migration | Creates |
|---|---|---|
| 001 | Initial schema | Enums (persona, priority, case status, channel, journey stage, taxi status, referral source, consultation mode/status, follow-up type); `tenants`, `staff_users`, `patients`, `cases`, `messages`, `draft_replies`, `conversation_context`, `payments`, `patient_journey`, `taxi_coordination`, `consultations`, `occupancy_records`, `followups`, `team_notifications`, `reply_improvements`, `response_templates`, `automation_rules`, `integration_configs`, `system_settings`, `audit_logs`, `analytics_events`, `intake_forms`, `booking_queue`, `ai_analysis`, `patient_interaction_graph` |
| 002 | Memory | `message_embeddings`, `kb_embeddings`, `session_cache`, `patient_identity_links`, `fact_extraction_log`, `memory_recall_log` |
| 003 | Autonomy | `autonomy_decisions`, `auto_send_log`, `autonomy_config` |
| 004 | Learning | `draft_edit_feedback`, `learned_patterns`, `learning_run_log` |
| 005 | Channels | `voice_calls`, `sms_log`, `instagram_messages` |
| 006 | Enterprise | `subscription_plans`, `usage_records`, `tenant_invitations`, `onboarding_steps` |
| 007 | Onboarding & demo | Extends `tenants`; `v_health_table_check` |
| 008 | Central Brain | `brain_conversations`, `brain_messages`, `brain_query_log`, `v_brain_usage` |
| 009 | Room management baseline | All roomsys tables and enums (§27); renames the room-management consultations table to `rms_consultations` |
| 010 | Room management integrity | Booking exclusion constraint; `v_booking_conflicts` |
| 011 | Notification integrity | Fixes AI escalations being written to a non-existent table; `v_unacknowledged_escalations` |
| 012 | WhatsApp channel | `v_undelivered_replies` |
| 013 | Tenant isolation | `tenant_id` on room tables, `ayuiq_current_tenant()`, RLS policies (not enabled), `v_tenant_isolation_status` |
| 014 | Patient-data access audit | `phi_access_log`, `v_patient_access_report`, `v_unusual_phi_access` |
| 015 | Outreach & after-care | `outreach_settings`, `outreach_contacts`, `outreach_messages`, `outreach_suppressions` |
| 016 | AI team names | `agent_team_config` |

Core tables at a glance (from the earlier software documentation):

| Table | Purpose |
|-------|---------|
| `patients` | Patient personal information |
| `cases` | Patient inquiries and bookings |
| `messages` | All communications |
| `draft_replies` | AI-generated responses for approval |
| `payments` | Payment tracking |
| `booking_queue` | Checkfront booking queue |
| `consultations` | Doctor consultations |
| `taxi_coordination` | Airport pickup coordination |
| `occupancy_records` | Room occupancy tracking |
| `followups` | Post-discharge follow-ups |
| `patient_journey` | Stage progression tracking |
| `audit_logs` | All system actions for governance |

**Tables defined only in the legacy schema** (used by API modules but not
created by any migration): `room_clusters`, `rooms`, `room_preferences`,
`rate_masters`, `vaidyas`, `consultation_slots`, `consultation_bookings`,
`patient_forms`, `taxi_bookings`, `email_queue`, `report_schedules`;
`agent_bookings` is in neither. They need a safe migration before those modules
can run on PostgreSQL.

> The migrations pass static dependency-order, destructiveness and idempotency
> checks (`tests/migrations.test.js`) but **have not yet been executed against
> a live PostgreSQL**. Run them on a staging copy first.

---

## Complete API Reference

All paths are prefixed with `/api/v1`. Every route requires sign-in and a
permission unless marked *public*.

| Area | Endpoints |
|---|---|
| **Auth** | `POST /auth/login`, `POST /auth/refresh`, `GET /auth/me`, `POST /auth/change-password`, `POST /auth/logout` |
| **Cases** | `GET /cases`, `GET /cases/:id`, `POST /cases`, `PATCH /cases/:id/status`, `PATCH /cases/:id`, `POST /cases/:id/messages` |
| **Drafts & payments** | `GET /drafts`, `POST /drafts/:id/approve`, `POST /drafts/:id/reject`, `GET /payments`, `POST /payments`, `POST /payments/:id/verify` |
| **Operations** | `GET|POST /operations/taxi`, `PATCH /operations/taxi/:id`, `GET|POST /operations/taxi-bookings`, `PATCH /operations/taxi-bookings/:id`, `POST /operations/taxi-auto-trigger`, `GET|POST /operations/consultations`, `PATCH /operations/consultations/:id`, `GET|POST /operations/occupancy`, `GET /operations/occupancy/report`, `GET|POST /operations/followups`, `PATCH /operations/followups/:id` |
| **Intake** | `GET /cases/:caseId/intake`, `POST /cases/:caseId/medical-file` |
| **Agent Console** | `GET /agent/scenarios`, `POST /agent/simulate`, `POST /agent/simulate/stream`, `POST /agent/ask`, `GET /agent/briefing`, `GET|PUT /agent/team`, `GET /agent/outreach-room` |
| **Brain** | `POST /brain/ask`, `GET /brain/status`, `GET /brain/conversations`, `GET|DELETE /brain/conversations/:id` |
| **Message analysis** | `POST /messages/analyze` |
| **Outreach** | `GET /outreach/overview`, `/queue`, `/replies`, `/contacts`, `/contacts/:id`; `POST /outreach/import`, `/run`, `/messages/:id/send`, `/messages/:id/skip`, `/contacts/:id/reply`, `/contacts/:id/pause`, `/contacts/:id/resume`, `/contacts/:id/opt-out`; `PATCH /outreach/settings`; *public* `GET|POST /outreach/unsubscribe` |
| **Room Management (roomsys)** | `GET /roomsys/availability`, `POST /roomsys/book`, `POST /roomsys/consultations`, `POST /roomsys/free-sessions`, `GET /roomsys/doctors`, `GET /roomsys/doctors/:id/availability`, `GET /roomsys/consultation-types`, `GET|POST /roomsys/properties`, `PATCH /roomsys/properties/:id`, `GET|POST /roomsys/categories`, `GET /roomsys/bookings`, `PATCH /roomsys/bookings/:id/confirm`, `PATCH /roomsys/bookings/:id/cancel`, `POST /roomsys/bookings/:id/checkin`, `POST /roomsys/bookings/:id/checkout`, `GET|POST /roomsys/housekeeping`, `GET /roomsys/consultations`, `GET|POST /roomsys/agents`, `GET /roomsys/channels`, `GET /roomsys/reports/occupancy`, `GET|POST /roomsys/`, `GET|PATCH /roomsys/:id`, `POST /roomsys/seed` |
| **Admin** | `GET|POST /admin/staff`, `PATCH /admin/staff/:id`, `GET /admin/audit-logs`, `GET /admin/insights`, `GET /admin/lessons`, `POST /admin/lessons/:id/review`, `GET /admin/notifications`, `PATCH /admin/notifications/:id/read`, `PATCH /admin/notifications/read-all`, `GET|POST /admin/templates`, `PATCH|DELETE /admin/templates/:id`, `GET|POST /admin/automations`, `PATCH /admin/automations/:id`, `GET|POST /admin/integrations`, `GET /admin/settings`, `PATCH /admin/settings/:key`, `GET /admin/knowledge-base`, `GET /admin/autonomy/stats`, `POST /admin/autonomy/enable`, `POST /admin/autonomy/disable`, `PATCH /admin/autonomy/thresholds`, `GET /admin/learning/summary`, `POST /admin/learning/run`, `GET /admin/learning/stats` |
| **Notifications (outbound)** ⚠ | `POST /notifications/email`, `/email/template`, `/whatsapp`, `/whatsapp/template`, `GET /notifications/queue/email`, `POST /notifications/queue/email/:id/retry`, `POST /notifications/notify/admissions` |
| **Rooms (legacy)** ⚠ | `GET|POST /rooms/clusters`, `PATCH /rooms/clusters/:id`, `GET|POST /rooms`, `GET|PATCH|DELETE /rooms/:id`, `GET /rooms/availability/check`, `GET /rooms/preferences/case/:caseId`, `POST /rooms/preferences`, `POST /rooms/seed` |
| **Rates** ⚠ | `GET|POST /rates`, `GET|PATCH|DELETE /rates/:id`, `GET /rates/categories/list`, `POST /rates/calculate`, `POST /rates/seed` |
| **Forms** ⚠ | `POST /forms`, `GET /forms/case/:caseId`, `GET /forms/{initial,pre_arrival,c_form,checkin}/template`, `GET|DELETE /forms/:id`, `GET /forms/:id/pdf` (placeholder) |
| **Consultations / Vaidyas** ⚠ | `GET|POST /consultations/vaidyas`, `GET|PATCH /consultations/vaidyas/:id`, `GET /consultations/slots/available`, `POST /consultations/slots`, `GET|POST /consultations`, `GET|PATCH /consultations/:id`, `POST /consultations/:id/cancel`, `GET /consultations/book/available`, `POST /consultations/seed` |
| **Agents (master)** ⚠ | `GET|POST /agents`, `GET|PATCH|DELETE /agents/:id`, `GET /agents/:id/bookings`, `POST /agents/track`, `POST /agents/seed` |
| **Reports** ⚠ | `GET /reports/{occupancy, ip-patients, op-patients, country-wise, vaidya-wise, age-wise, gender-wise, disease-wise, vip-patients, repeat-patients, time-series, cluster-wise, consultations, tracker, daily-summary, export}` |
| **Tenants** (super_admin) | `GET|POST /tenants`, `GET /tenants/:id`, `PATCH /tenants/:id/branding`, `POST /tenants/:id/suspend`, `POST /tenants/:id/unsuspend`, `GET /tenants/:id/usage`, `POST /tenants/:id/invite`, `GET /tenants/:id/onboarding`, `PATCH /tenants/:id/onboarding/:step` (4 of these are affected by ⚠) |
| **Onboarding** (token) | `GET /onboarding/steps`, `POST /onboarding/start`, `POST /onboarding/verify-email`, `PATCH /onboarding/steps/:step`, `POST /onboarding/test-message`, `POST /onboarding/go-live` |
| **Webhooks** (*public*, signature-checked) | `GET|POST /webhook/whatsapp`, `GET|POST /webhook/instagram`, `POST /webhook/sms/twilio`, `POST /webhook/sms/exotel`, `POST /webhook/voice/exotel`, `POST /webhook/voice/twilio`, `POST /webhook/enquiry-form` |
| **Health & dashboard** | *public* `GET /health`, `GET /health/deep`; `GET /dashboard/stats` |
| **Demo** (only without a database) | `GET /demo/status`, `POST /demo/reset` |
| **Dashboard V2** (written, not mounted) | `/dashboard/overview`, `/ai-performance`, `/timeline/:caseId`, `/revenue`, `/activity-feed` |
| **Static pages** | `/` staff console, `/book` public admissions page, `/rooms-admin` legacy room admin, `/public/*` |

⚠ = guarded by permission names missing from `middleware/auth.js`; currently
returns HTTP 500 to every signed-in user (see §37).

---

## Scheduled Jobs & Internal Notifications

`server.js → startScheduledTasks()` runs **every 30 minutes** (first run about
10 seconds after start-up), only when a database is connected. The checks run
side by side, so one failure does not stop the others:

| Job | What it does |
|---|---|
| `checkSLABreaches` | Cases without a reply inside `SLA_RESPONSE_HOURS` (12) |
| `checkUpcomingArrivals` | Arrivals in the next three days, with taxi status, notified to the team |
| `checkSilentPatients` | Enquiries silent for `FOLLOWUP_SILENCE_DAYS` (3) |
| `runOutreachCycle` | The outreach & after-care round (limits and sending windows decide what actually goes) |
| Nightly learning | Once a day at **2 AM** (hospital time): `runLearningCycle` |

`notifications.js` writes to `team_notifications` (the bell in the console) for
the medical team, accounts, reception and admissions. Per the SOP this covers
upcoming arrivals, payment confirmations, medical reports, and rate and advance
information. Unacknowledged AI escalations are listed in
`v_unacknowledged_escalations`. The old seven-day discharge reminder has been
replaced by after-care.

---

## Demo Mode

The whole system runs **without a database, Docker or migrations**, on an
in-memory dataset that resets on restart. Full script: `docs/DEMO_GUIDE.md`
(the 12-minute run, including the demo sign-in).

| | |
|---|---|
| Start | `npm run build:dashboard` (once), then `npm run demo`; or double-click **`Start AyuIQ.bat`** (installs and builds on first run, then opens the browser) |
| Staff console | http://localhost:4817/ |
| Patient booking site | http://localhost:4817/book |
| Reset | `npm run demo:reset`, or restart |

- Demo mode is explicit (`DEMO_MODE=true` or no `DATABASE_URL`) and is **refused in production**. `/demo/*` endpoints exist only when there is no database.
- Every AI feature makes a **live model call**, so the laptop needs internet and a working `OPENROUTER_API_KEY`. Without the model, cases, approvals, bookings, occupancy and the audit trail still work locally.
- No email or WhatsApp leaves the machine in the demo.
- Port 4817 is fixed on purpose: other apps on the laptop use the common ports.

---

## Testing & Verification

- **Jest:** 15 suites, **469 tests, all passing** (run on 16 November 2026). Suites: agent team, agent-team routes, auth, booking, confidence, demo mode, house voice, intent safety, lessons, LLM client, migrations, outreach engine, outreach rules, security, sentiment & cost.
- **Coverage thresholds** where a regression is a safety or security incident: `autonomy/confidence.js` (90% statements / 80% branches / 100% functions), `middleware/auth.js` (80/70/70), `middleware/security.js` (60/60/50).
- **Safety tests** that fail loudly if weakened: clinical hard-blocks, every analyser intent present in the safety matrix, self-doubt gates, outreach notes free of prices and clinical claims.
- **Browser checks** (Playwright, `tools/verify-*.mjs`): console, ask, attribution, booking page, controls, data, house voice, intake, journey, learning loop, outreach, taxi, theme. `npm run verify:console`.
- Commands: `npm test`, `npm run test:watch`, `npm run test:coverage`, `npm run test-ai`.

---

## Deployment & Operations

| Item | Detail |
|---|---|
| Container | `Dockerfile`: two-stage `node:20-alpine`, production dependencies only, `tini`, non-root `ayuiq` user, `postgresql-client` for backups. Target: Google Cloud Run (amd64) |
| CI/CD | `.github/workflows/deploy.yml`: tests with coverage, config load check, syntax check of all modules, committed-secret scan, then build, push to Artifact Registry and deploy to Cloud Run |
| Cloud Build | `cloudbuild.ayuiq.yaml` (region `us-central1`, service `ayuiq-admissions`); `cloudbuild.yaml` |
| GCP secrets expected | `ayuiq-jwt-refresh-secret`, `ayuiq-openrouter-key`, `ayuiq-whatsapp-app-secret`, `ayuiq-whatsapp-token` (plus the JWT secret and database URL) |
| Health | `GET /api/v1/health` (liveness); `GET /api/v1/health/deep`: database, Redis, LLM (critical), embeddings, pgvector, memory, scheduler. Returns 503 if a critical subsystem is degraded |
| Backups | `npm run backup` (`pg_dump`, optional upload to `GCS_BACKUP_BUCKET`, retention `BACKUP_RETENTION_DAYS`) |
| Error tracking | Sentry when `SENTRY_DSN` is set |
| Shutdown | Graceful on SIGTERM/SIGINT: stops accepting requests, closes the pool, forced exit after 10 seconds |
| Dashboard container | `dashboard/Dockerfile` + `nginx.conf` for separate hosting if wanted |

---

## Production Readiness & Known Gaps

Full status: `docs/PRODUCTION_READINESS.md`. The platform was assessed at about
**75% production-ready**. The safety- and security-critical paths are fixed,
tested and verified running.

### Fixed (highlights)

Auth no longer falls open without `JWT_SECRET`. Every endpoint is permissioned.
Bookings are protected against double-booking. Approving a draft now actually
sends it. AI escalations reach a real table. WhatsApp runs through the guarded
pipeline. The migration chain runs and the destructive legacy schema is
quarantined. Clinical hard-blocks are reachable on real messages. Emergencies
are `CRITICAL`. Reasoning-token exhaustion is retried. Public website bookings
work. The booking page runs under a strict CSP. Demo filters, funnel counts,
dates (IST) and console controls are fixed.

### Found in this documentation review (16 November 2026)

- **63 endpoints return HTTP 500 to every signed-in user.** `routes/rooms.js`, `rates.js`, `forms.js`, `consultations.js`, `agents.js`, `reports.js`, `notifications.js` and 4 endpoints in `tenants.js` call `authorise()` with 15 permission names that are not in the permission matrix in `middleware/auth.js`: `agents:read|write`, `consultations:read|write`, `forms:read|write`, `notifications:read|write`, `rates:read|write`, `reports:read`, `rooms:read|write`, `super_admin:read|write`. `authorise()` treats an unknown permission as a configuration error. Fix: add these permissions to the matrix, with the roles that should hold them.
- **Those same modules use tables that no migration creates** (`rate_masters`, `vaidyas`, `consultation_slots`, `consultation_bookings`, `patient_forms`, `rooms`, `room_clusters`, `room_preferences`, `taxi_bookings`, `email_queue`, `report_schedules`, `agent_bookings`). Fix: a safe, re-runnable migration (`IF NOT EXISTS`, with `tenant_id`), or fold the modules into roomsys.
- **Eleven variables used by the code are missing from `.env.example`** (marked bold in §19).

### Not yet done

| Blocks | Item |
|---|---|
| A second hospital | Tenant isolation not enforced (§30) |
| A compliant launch | No consent records table (DPDP 2023); medical reports stored as base64 in the database (should be object storage with customer-managed keys, virus-scanned); no erasure endpoint (GDPR Art. 17); no Data Processing Agreement or zero-retention setting with the LLM provider; retention policy only for the access log |
| Should be done before launch | Inbound email handler; load test of the booking constraint (50 simultaneous requests for one room should yield exactly one booking); run migrations on a staging PostgreSQL |
| Features | Excel export, form PDFs, payment gateway integration, Zoom/Calendar API, Zoom reminders, Dashboard V2 routes |

### Immediate next actions

1. **Rotate the OpenRouter key.** It was shared in a chat transcript.
2. **Deactivate the three n8n workflows** in the running n8n instance. Moving the files does not stop them, and they hold SQL-injectable database access.
3. **Run the migrations on staging**, then check `v_booking_conflicts` and `v_tenant_isolation_status`.
4. **Create the GCP secrets** listed in §36.
5. **Point the Meta webhook** at `/api/v1/webhook/whatsapp` on the application (not n8n) and set `WHATSAPP_APP_SECRET`.
6. **Set `OUTREACH_IDENTIFIER_KEY` once** before the first outreach import, and have the medical director read the after-care notes.
7. **Refresh the tariff band** in `house/tariff.js`. It is older than 6 months, so the agent currently will not quote it.

**Do not go live before** running the migrations on staging, deactivating the
n8n workflows, rotating the shared API key, and recording patient consent.

---

## Related Documents

| Document | What it covers |
|---|---|
| `SOFTWARE_DOCUMENTATION.md` | The earlier, shorter software documentation (all of its content is folded into this file) |
| `docs/DEMO_GUIDE.md` | Starting the demo and the 12-minute client walkthrough |
| `docs/OUTREACH.md` | Outreach & after-care: setup, limits, import, wording |
| `docs/PRODUCTION_READINESS.md` | Defects fixed, what is verified, what remains |
| `docs/TENANT_ISOLATION.md` | Status and step-by-step enablement of multi-hospital isolation |
| `SEED_ROOMS_README.md` | Staged room-management demo seed |
| `WHATSAPP_AI_AGENT.md` | Base document for building the full WhatsApp agent (knowledge, behaviour, build) |
| `PRODUCTION_READY_CRM_ROADMAP.md` | Roadmap to an omnichannel, NABH/DPDP-compliant hospital CRM |
| `legacy_schema/README.md` | Why the old schema files must not be run |
| `n8n_workflows/retired/README.md` | Why the n8n workflows were retired, and what replaced them |
| `ai_system_prompt.md`, `knowledge_base.json` | Core prompt and the facts the agent may state |
| `PATIENT RELATION SOP.docx`, `Mail Templates.docx`, `Vaidyagrama_ERP_Requirements.docx` | Source material from the hospital |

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
13. **Graded Autonomy & Safety**: 0–100 confidence, auto-send / suggest / escalate, clinical hard-blocks, auto-send off by default
14. **The House Voice**: drafts in vaidyagrama's own voice, verbatim standing answers, dated tariff bands
15. **Patient Memory & Grounding**: session, long-term profile, RAG, semantic recall, cross-channel identity
16. **Learning Loop**: per-patient lessons from one edit, house-wide lessons approved by a person, nightly pattern analysis
17. **Central Brain & Live Agent Console**: plain-English questions over live data, shift handover, the real pipeline shown stage by stage
18. **The AI Team**: six illustrated helpers, named per hospital, animated from the real pipeline and outreach state
19. **Outreach & After-care**: paced prospect and after-care tracks, reply routing to doctors and admissions, consent and unsubscribe built in
20. **Room Management System**: in-house booking engine with database-guaranteed no double-booking, consultations, free chats, housekeeping
21. **Public Admissions Page**: a clinical admission request with consent, not a hotel booking form
22. **Security & Audit**: JWT roles, rate limits, fail-closed configuration, patient-data read auditing
23. **Demo Mode**: the whole system with no database, plus a one-click launcher
24. **Tested**: 469 automated tests and Playwright browser checks

The original summary is kept above. Items 2, 3, 4, 6, 9 and 10 are only partly
live today: see the implementation status notes and §37.

The system:

1. **Captures inquiries** from multiple channels
2. **Intelligently classifies** patient needs using AI
3. **Generates draft responses** for human review
4. **Integrates with Checkfront** (and its own room management system) for real-time availability and booking
5. **Tracks payments** from detection to verification
6. **Manages operations** including consultations, taxis, and occupancy
7. **Maintains complete audit trail** of all actions

The booking flow ensures that no action is taken automatically without human oversight, maintaining the warm, personal touch essential for healthcare while leveraging AI for efficiency and consistency.

---

## Document History

| Date | Change |
|---|---|
| 24 Oct 2026 | Previous revision: sections 1–19 and the summary |
| 16 Nov 2026 | Kept every earlier section, table, schema and list. Folded in the content of `SOFTWARE_DOCUMENTATION.md`. Fixed a garbled character in the structure tree. Added implementation-status notes throughout, an implementation-at-a-glance table, the current technology stack and repository tree, the one-pipeline diagram, the full case-status and enum lists, personas/intents/priority rules, the full environment reference, and sections 20–38 (safety & autonomy, house voice, memory, learning, Brain & Live Agent Console, AI team, outreach & after-care, roomsys & public page, staff console, security & audit, tenancy & onboarding, migrations, full API, scheduler, demo, tests, deployment, readiness & known gaps, related documents) |
