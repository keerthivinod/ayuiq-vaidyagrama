# Vaidyagrama Admissions Intelligence Agent - Software Documentation

## Table of Contents

1. [System Overview](#system-overview)
2. [Architecture](#architecture)
3. [Multi-Channel Communication](#multi-channel-communication)
4. [Booking Flow with Checkfront Integration](#booking-flow-with-checkfront-integration)
5. [Patient Journey Stages](#patient-journey-stages)
6. [AI-Powered Response System](#ai-powered-response-system)
7. [Payment Processing](#payment-processing)
8. [Operations Management](#operations-management)
9. [Configuration & Setup](#configuration--setup)

---

## System Overview

The **Vaidyagrama Admissions Intelligence Agent** (AyuIQ) is an enterprise AI-powered patient admissions system designed specifically for Ayurvedic hospitals. It manages the entire patient journey from initial inquiry through treatment stay and post-discharge follow-up.

### Key Capabilities

- **Multi-Channel Ingestion**: Receive inquiries from WhatsApp, Email, Instagram, SMS, Voice calls, and Website forms
- **AI-Powered Response Drafting**: Generate warm, personalized draft responses for human staff approval
- **Checkfront Integration**: Real-time room availability checking and booking creation
- **Intelligent Prioritization**: Auto-classify cases by persona and priority
- **End-to-End Journey Tracking**: Complete patient journey from inquiry to discharge
- **Payment Tracking**: Monitor and verify advance payments
- **Operational Tools**: Taxi coordination, consultations, occupancy tracking

---

## Architecture

### Technology Stack

- **Backend**: Node.js with Express
- **Database**: PostgreSQL with connection pooling
- **AI**: OpenAI GPT-4o / Anthropic Claude (configurable)
- **Booking Engine**: Checkfront API integration
- **Communication Channels**: WhatsApp Business API, Twilio (SMS/Voice), Instagram Messaging
- **Payment Gateways**: PayPal, Razorpay, Stripe
- **Automation**: n8n workflow integration

### System Structure

```
VAIDYAGRAMA Agent/
├── server.js              # Main application entry point
├── config/index.js        # Centralized configuration
├── routes/                # API route handlers
│   ├── cases.js          # Patient case management
│   ├── payments.js       # Payment tracking & draft approvals
│   ├── operations.js     # Taxi, consultations, occupancy
│   ├── intake.js         # Medical file upload & intake forms
│   ├── brain.js          # AI analytics & knowledge engine
│   └── admin.js          # Administrative functions
├── brain/                 # AI Brain (Agent loop with tools)
│   ├── index.js          # Main agent loop
│   ├── tools.js          # Tool definitions
│   └── executor.js       # Tool execution
├── ai/                    # AI utilities
│   ├── intake.js         # Intake form generation
│   ├── sentiment.js      # Message sentiment analysis
│   └── pdf_parser.js     # Medical file parsing
├── channels/              # Multi-channel integrations
│   ├── whatsapp.js       # WhatsApp messaging
│   ├── sms.js            # SMS (Twilio/Exotel)
│   ├── voice.js          # Voice call handling
│   └── instagram.js      # Instagram DM
├── checkfront_integration.js  # Checkfront booking system
├── notifications.js      # Automated notifications
├── autonomy/             # Autonomous agents
│   ├── dispatcher.js     # Task dispatching
│   ├── rules.js          # Automation rules
│   └── auto_send.js      # Auto-messaging
└── dashboard/            # Admin dashboard (frontend)
```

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

### Channel Routing

All inbound messages are:
1. Received via platform-specific webhooks
2. Routed to n8n for processing (if configured)
3. Stored as messages in the database
4. Analyzed by the AI for persona classification
5. Used to generate draft responses for staff approval

---

## Booking Flow with Checkfront Integration

### Overview

The booking system integrates with **Checkfront** (referred to as "checkfriend Software" in the SOP) for real-time room availability checking and booking creation.

### Checkfront Configuration

Required environment variables:
```
CHECKFRONT_ENABLED=true
CHECKFRONT_API_KEY=<your_api_key>
CHECKFRONT_API_SECRET=<your_api_secret>
CHECKFRONT_HOST=https://yourhospital.checkfront.com
```

### Complete Booking Flow

```
┌─────────────────┐
│  Patient        │
│  Inquiry        │
└────────┬────────┘
         │
         ▼
┌─────────────────┐     ┌─────────────────┐
│  Channel        │────▶│  Case Created   │
│  (WhatsApp/     │     │  Status:        │
│  Email/etc)     │     │  new_inquiry    │
└─────────────────┘     └────────┬────────┘
                                 │
                                 ▼
                        ┌─────────────────┐
                        │  AI Analysis    │
                        │  - Persona       │
                        │  - Priority      │
                        │  - Intent        │
                        └────────┬────────┘
                                 │
                                 ▼
                        ┌─────────────────┐
                        │  Draft Response │
                        │  Generated       │
                        │  (Pending Review)│
                        └────────┬────────┘
                                 │
                    ┌────────────┴────────────┐
                    │                         │
                    ▼                         ▼
            ┌─────────────┐           ┌─────────────┐
            │  APPROVED   │           │  REJECTED  │
            │  by Staff   │           │  by Staff  │
            └──────┬──────┘           └─────────────┘
                   │
                   ▼
          ┌─────────────────┐
          │  Response Sent  │
          │  to Patient     │
          └────────┬────────┘
                   │
                   ▼
          ┌─────────────────┐     ┌─────────────────┐
          │  Consultation   │────▶│  Consultation  │
          │  Scheduled      │     │  Completed      │
          └────────┬────────┘     └────────┬────────┘
                   │                        │
                   ▼                        ▼
          ┌─────────────────┐     ┌─────────────────┐
          │  Checkfront     │     │  Checkfront     │
          │  Availability   │     │  Availability   │
          │  Check          │     │  Check          │
          └────────┬────────┘     └────────┬────────┘
                   │                        │
                   ▼                        ▼
          ┌─────────────────┐     ┌─────────────────┐
          │  Dates          │     │  Advance        │
          │  Confirmed      │     │  Payment        │
          │                 │     │  Received       │
          └────────┬────────┘     └────────┬────────┘
                   │                        │
                   ▼                        ▼
          ┌─────────────────────────────────────────┐
          │  CHECKFRONT BOOKING CREATED             │
          │  - Room reserved                        │
          │  - Booking ID generated                 │
          │  - Status: booking_confirmed            │
          └─────────────────────────────────────────┘
```

### Step-by-Step Booking Process

#### Step 1: Patient Inquiry Received

When a patient contacts Vaidyagrama through any channel:
- Inquiry is received via webhook
- New case created with status `new_inquiry`
- Patient information stored in `patients` table
- Message stored in `messages` table
- Journey stage set to `inquiry`

#### Step 2: AI Analysis & Classification

The system analyzes the message to determine:
- **Persona Type**:
  - `SERIOUS_ADMISSION` - Seeking treatment admission
  - `CONSULTATION_FIRST` - Wants doctor consultation first
  - `PRICE_COMPARISON` - Comparing prices
  - `GENERAL_AYURVEDA_INTEREST` - General inquiry
  - `LONG_TERM_PLANNING` - Planning extended stay

- **Priority Level**: HIGH / MEDIUM / LOW
- **Detected Intent**: Array of detected intents
- **Confidence Score**: AI confidence in classification

#### Step 3: Draft Response Generation

AI generates a personalized draft response:
- Uses hospital knowledge base
- Follows persona-specific templates
- Warm, Ayurvedic-inspired tone
- **NEVER sent directly** - always requires staff approval

#### Step 4: Staff Review & Approval

Staff review draft responses in the dashboard:
- Edit if needed
- Approve → Message sent to patient
- Reject → New draft generated

#### Step 5: Consultation Scheduling

For serious admission inquiries:
- Consultation scheduled with vaidya
- Mode: Zoom / WhatsApp Video / Onsite
- Date/time stored in `consultations` table
- Case status: `consultation_scheduled`

#### Step 6: Consultation Completed

After consultation:
- Case status: `consultation_completed`
- AI provides summary and recommendations

#### Step 7: Checkfront Availability Check

Before confirming booking:
```
AI calls checkfront.checkAvailability(startDate, endDate, partySize)
```

**Response includes:**
- `availability_status`: "rooms_available" / "limited_availability" / "fully_booked"
- `room_count`: Number of available rooms
- `available_rooms`: Array of room details
- `response_hint`: Suggested response to patient
- `manual_review_needed`: Boolean flag

#### Step 8: Advance Payment

Patient sends advance payment:
- Payment detected via webhook or manual entry
- Status: `DETECTED` → `VERIFIED` (after staff confirmation)
- Case status: `payment_received`

#### Step 9: Checkfront Booking Creation

Once payment confirmed:
```
AI calls checkfront.createBooking({
  itemId,           // Room/package ID
  startDate,        // Check-in date
  endDate,          // Check-out date
  guestName,        // Patient name
  guestEmail,       // Patient email
  guestPhone,       // Patient phone
  notes             // Special requests
})
```

**Returns:**
- `success`: Boolean
- `booking_id`: Checkfront booking ID
- `confirmation_code`: Booking reference code

#### Step 10: Booking Confirmed

- Case status: `booking_confirmed`
- Patient receives confirmation email with:
  - Dates and duration
  - What to bring / what NOT to bring
  - Dietary guidance for travel day
  - Airport pickup information
  - Emergency contacts

---

## Patient Journey Stages

| Stage | Case Status | Description |
|-------|-------------|-------------|
| inquiry | new_inquiry | Initial patient inquiry |
| admission_evaluation | qualified_inquiry | Patient qualified for admission |
| consultation_scheduled | consultation_scheduled | Doctor consultation booked |
| consultation_completed | consultation_completed | Consultation finished |
| booking | booking_confirmed | Booking confirmed with Checkfront |
| travel_preparation | awaiting_travel_details | Patient sharing travel info |
| airport_pickup | taxi_booked | Taxi arranged for pickup |
| arrival | patient_arrived | Patient arrived at facility |
| orientation | orientation_pending | Orientation pending |
| treatment_stay | treatment_stay | Active treatment in progress |
| discharge | discharged | Patient discharged |
| post_discharge_followup | post_discharge_followup | 7-day welfare check |

---

## AI-Powered Response System

### System Prompt Principles

- **Warm, unhurried, deeply caring** tone
- **Ayurvedic wisdom** and healing-village context
- **Professional but never clinical** or cold
- Never use pressure language, urgency, or sales tactics
- Never promise specific treatment outcomes
- Always acknowledge the person first, then the health concern
- Use "we" not "I" — the whole healing village speaks

### Critical Rules

1. **NEVER send a response directly** — always draft for human review
2. **NEVER invent medical facts** not in the knowledge base
3. If unsure about pricing, say "our team will provide an accurate estimate"
4. Never share specific room availability numbers — say "we have possibilities"
5. **NEVER auto-confirm bookings** or payment receipt — require staff verification
6. If a patient mentions an emergency, immediately flag for urgent staff attention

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

---

## Payment Processing

### Supported Payment Methods

| Gateway | Use Case | Configuration |
|---------|----------|---------------|
| PayPal | International patients | PAYPAL_ENABLED |
| Razorpay | Indian patients | RAZORPAY_ENABLED |
| Stripe | International alternative | STRIPE_ENABLED |

### Payment Flow

1. **Detection**: Payment detected via webhook or manual entry
2. **Recording**: Payment stored in `payments` table
   - `DETECTED` - Initial state
   - `VERIFIED` - Staff confirmed
   - `FAILED` - Payment failed
3. **Verification**: Staff verifies payment amount and transaction
4. **Case Update**: Case status changes to `payment_received`

### Advance Payment Tracking

Fields stored in `cases` table:
- `advance_amount`: Amount paid
- `advance_date`: Date of payment
- `advance_mode`: Payment method (bank transfer, card, etc.)

---

## Operations Management

### Taxi Coordination

- Store pickup location, flight number, arrival datetime
- Assign driver and vehicle
- Send patient confirmation
- Track taxi status: requested → booked → dispatched → completed

### Consultations

- Schedule online (Zoom/WhatsApp) or onsite consultations
- Track fee collection
- Store meeting links
- Record consultation notes

### Occupancy Tracking

- Record daily room occupancy
- Track rate per day and discounts
- Generate revenue reports
- Monitor occupancy rates

### Follow-ups

- **Post-discharge welfare checks** (7 days after discharge)
- **Annual treatment reminders** (11 months after discharge)
- **Medicine requests**
- **Consultation follow-ups**

---

## Configuration & Setup

### Required Environment Variables

```bash
# App
NODE_ENV=development
PORT=4817

# Database (PostgreSQL)
DATABASE_URL=postgresql://user:pass@host:5432/db

# AI (at least one)
OPENAI_API_KEY=sk-...
# OR
GEMINI_API_KEY=...
# AND/OR
ANTHROPIC_API_KEY=sk-ant...

# Checkfront (Booking System)
CHECKFRONT_ENABLED=true
CHECKFRONT_API_KEY=...
CHECKFRONT_API_SECRET=...
CHECKFRONT_HOST=https://yourhospital.checkfront.com

# Hospital Identity
HOSPITAL_NAME=Vaidyagrama
HOSPITAL_PHONE_PRIMARY=+91 422 2364200
HOSPITAL_PHONE_TOLLFREE=1800 123 2230
HOSPITAL_WEBSITE=www.vaidyagrama.com

# WhatsApp
WHATSAPP_ENABLED=true
WHATSAPP_PHONE_NUMBER_ID=...
WHATSAPP_ACCESS_TOKEN=...

# Email
EMAIL_PROVIDER=gmail  # or smtp
GMAIL_CLIENT_ID=...
GMAIL_CLIENT_SECRET=...
GMAIL_REFRESH_TOKEN=...
```

### API Endpoints

| Endpoint | Description |
|----------|-------------|
| `GET /api/v1/cases` | List all cases |
| `GET /api/v1/cases/:id` | Get case details |
| `POST /api/v1/cases` | Create new case |
| `PATCH /api/v1/cases/:id/status` | Update case status |
| `GET /api/v1/payments/drafts` | Get pending AI drafts |
| `POST /api/v1/payments/drafts/:id/approve` | Approve draft |
| `POST /api/v1/payments/drafts/:id/reject` | Reject draft |
| `GET /api/v1/operations/taxi` | List taxi requests |
| `POST /api/v1/operations/taxi` | Create taxi request |
| `GET /api/v1/operations/consultations` | List consultations |
| `POST /api/v1/operations/consultations` | Schedule consultation |
| `GET /api/v1/operations/occupancy` | List occupancy records |
| `GET /api/v1/brain` | AI analytics query |
| `GET /api/v1/health` | Health check |

---

## Database Schema Overview

### Core Tables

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

---

## Summary

The Vaidyagrama Admissions Intelligence Agent provides a complete, end-to-end solution for managing patient admissions in an Ayurvedic hospital setting. The system:

1. **Captures inquiries** from multiple channels
2. **Intelligently classifies** patient needs using AI
3. **Generates draft responses** for human review
4. **Integrates with Checkfront** for real-time availability and booking
5. **Tracks payments** from detection to verification
6. **Manages operations** including consultations, taxis, and occupancy
7. **Maintains complete audit trail** of all actions

The booking flow ensures that no action is taken automatically without human oversight, maintaining the warm, personal touch essential for healthcare while leveraging AI for efficiency and consistency.
