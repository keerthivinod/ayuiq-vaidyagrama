# Vaidyagrama Hospital CRM & Admissions Agent
## Production Readiness Blueprint & Omnichannel Roadmap

> **Target Goal:** Transition AyuIQ / Vaidyagrama Admissions Intelligence Agent from a demo prototype into an enterprise-grade, NABH/DPDP-compliant, production-ready Hospital CRM and Patient Journey Platform with a **Unified Omnichannel Inbound Communications Hub**.
>
> **Core Principle:** **Zero Social Media Marketing Bloat — 100% Patient Care & Admissions Management.** The CRM does *not* schedule public reels, posts, or marketing ads. Instead, it serves as the hospital's central switchboard: **every single private inquiry and message across WhatsApp, Telegram, Instagram DMs, Facebook Messenger, Website Forms, and Email funnels into ONE single dashboard for instant review, AI triage, and 1-click staff response.**

---

## 1. Executive Summary & System Audit

AyuIQ currently has a robust architectural foundation with 100% test suite pass rate (11 test suites, 310 unit/integration tests), an active Room Management System (RMS) managing 108 rooms, an OpenRouter-powered AI agent with clinical guardrails, and an 18-view Vite/TypeScript staff console.

However, to operate as a live hospital CRM without manual workarounds, specific technical debt, missing document exports, automated SOP reminders, and multi-channel adapters (notably Telegram and contact linking) must be completed.

```
┌─────────────────────────────────────────────────────────────────────────────────┐
│                           CURRENT MATURITY LEVEL                                │
├───────────────────────────────┬─────────────────────────┬───────────────────────┤
│ Core API & Security           │ 🟢 95% Complete         │ Production grade      │
│ Room Management Engine (RMS)  │ 🟢 90% Complete         │ Database locks active │
│ Test Coverage (Jest)          │ 🟢 100% Pass (310 tests)│ Comprehensive         │
│ Staff Console UI (TypeScript) │ 🟢 90% Complete         │ 18 views wired to API │
│ Omnichannel Inbound Hub       │ 🟡 70% Complete         │ WhatsApp/IG built     │
│ Telegram & Channel Linking    │ 🔴 0% Complete          │ Pending implementation│
│ Document Generation (PDF/XLSX)│ 🔴 10% Complete         │ Stubs only (TODOs)    │
│ SOP Reminder Automation Loops │ 🟡 40% Complete         │ Basic checks only     │
│ Production Infrastructure     │ 🟡 50% Configured       │ Demo mode fallback    │
└───────────────────────────────┴─────────────────────────┴───────────────────────┘
```

---

## 2. Omnichannel Inbound Communications Hub (Single Pane of Glass)

The hospital's Patient Relations (PR) officers must **never** juggle multiple phones, iPad apps, and separate browser tabs. Every incoming message must arrive in **one single unified Case Inbox** ([`Case Management`](file:///d:/Project%20AI/VAIDYAGRAMA%20agent.%20For%20booking/dashboard/src/main.ts#L94) & [`AI Draft Approvals`](file:///d:/Project%20AI/VAIDYAGRAMA%20agent.%20For%20booking/dashboard/src/main.ts#L94)).

```
┌─────────────────────────────────────────────────────────────────────────────────┐
│                     OMNICHANNEL INBOUND ARCHITECTURE                            │
└─────────────────────────────────────────────────────────────────────────────────┘
    [ 💬 WhatsApp Business Cloud API ] ─────────┐
    [ ✈️ Telegram Official Bot API   ] ─────────┤
    [ 📱 Instagram Direct Messages    ] ─────────┤
    [ 🌐 Facebook Page Messenger     ] ─────────┼─▶ [ Unified Router ]
    [ 📧 Email (Gmail OAuth2 / IMAP) ] ─────────┤   (channels/index.js)
    [ 🖥️ Website Admissions Page     ] ─────────┤
    [ 📞 Phone Calls / IVR Transcripts] ─────────┘
                                                       │
                                                       ▼
                                            [ 1. Identity Resolution ]
                                            Matches Phone, Email, Telegram
                                            ID, or IG Handle to 1 Patient
                                                       │
                                                       ▼
                                            [ 2. AI Brain & Guardrails ]
                                            • Clinical emergency hard-block
                                            • Vaidyagrama authentic voice
                                            • Sentiment & Language detection
                                            • Knowledge Base RAG grounding
                                                       │
                                                       ▼
                                            [ 3. Single Staff Inbox ]
                                            • View all pending drafts in 1 queue
                                            • 1-Click "Approve & Send"
                                                       │
                                                       ▼
                                            [ 4. Dynamic Auto-Dispatch ]
                                            Automatically sent back via the
                                            exact channel the patient used!
```

---

### 2.1. Channel-by-Channel Technical Specifications

#### A. WhatsApp Business Cloud API ([`channels/whatsapp.js`](file:///d:/Project%20AI/VAIDYAGRAMA%20agent.%20For%20booking/channels/whatsapp.js))
- **Status:** Architecture built; pending live Meta API credentials.
- **Webhook Endpoint:** `GET /api/v1/webhook/whatsapp` (hub challenge handshake) & `POST /api/v1/webhook/whatsapp`.
- **Requirements:**
  1. Set Meta System User Token in `WHATSAPP_ACCESS_TOKEN`, Phone Number ID in `WHATSAPP_PHONE_NUMBER_ID`.
  2. Implement HMAC-SHA256 signature verification using `WHATSAPP_APP_SECRET` on raw body (`req.rawBody`).
  3. Memory deduplication: Meta delivers webhooks at least once; `alreadyProcessed(wamid)` prevents duplicate replies.
  4. Outbound reply function: `POST https://graph.facebook.com/v18.0/{phone_number_id}/messages`.

#### B. Telegram Bot Integration (*New Adapter: `channels/telegram.js`*)
- **Status:** **PENDING IMPLEMENTATION**.
- **Webhook Endpoint:** `POST /api/v1/webhook/telegram`.
- **Implementation Blueprint:**
  1. Create official Telegram Bot via `@BotFather` (e.g. `@VaidyagramaAdmissionsBot`) and store token in `TELEGRAM_BOT_TOKEN`.
  2. Register webhook on startup:
     ```
     POST https://api.telegram.org/bot<TOKEN>/setWebhook?url=https://<DOMAIN>/api/v1/webhook/telegram
     ```
  3. Create [`channels/telegram.js`](file:///d:/Project%20AI/VAIDYAGRAMA%20agent.%20For%20booking/channels/telegram.js):
     - Inbound payload parser: extracts `message.chat.id`, `message.from.id`, `message.from.username`, `message.text`, or media attachments (medical PDFs, photos).
     - Call `processIncomingMessage(db, { channel: 'telegram', sender_id: from.id, content: msg.text, reply_fn })`.
     - Outbound reply function:
       ```javascript
       async function sendTelegram(chatId, text) {
         await fetch(`https://api.telegram.org/bot${config.telegram.bot_token}/sendMessage`, {
           method: 'POST',
           headers: { 'Content-Type': 'application/json' },
           body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML' }),
         });
       }
       ```
  4. Mount route in [`server.js`](file:///d:/Project%20AI/VAIDYAGRAMA%20agent.%20For%20booking/server.js): `app.post(`${prefix}/webhook/telegram`, ...)`.
  5. Add Telegram icon (`✈️`) and label to [`dashboard/src/main.ts`](file:///d:/Project%20AI/VAIDYAGRAMA%20agent.%20For%20booking/dashboard/src/main.ts).

#### C. Instagram DMs & Facebook Messenger ([`channels/instagram.js`](file:///d:/Project%20AI/VAIDYAGRAMA%20agent.%20For%20booking/channels/instagram.js))
- **Status:** Architecture built; pending Meta Page Access Token.
- **Webhook Endpoint:** `GET /api/v1/webhook/instagram` & `POST /api/v1/webhook/instagram`.
- **Requirements:**
  1. Uses Meta Graph API Messenger Platform (`https://graph.facebook.com/v18.0/me/messages`).
  2. Handles both Instagram Direct Messages (`object: 'instagram'`) and Facebook Page Messages (`object: 'page'`).
  3. Extracts sender ID (`entry[0].messaging[0].sender.id`) and message text.
  4. Stores `ig_sender_id` to link future DMs from the same user.
  5. Outbound reply function: sends text back to Meta Messenger recipient ID.

#### D. Email Integration (Gmail OAuth2 / SMTP) ([`routes/notifications.js`](file:///d:/Project%20AI/VAIDYAGRAMA%20agent.%20For%20booking/routes/notifications.js))
- **Status:** Outbound nodemailer ready; Inbound polling/webhook pending.
- **Requirements:**
  1. Google Workspace OAuth2 credentials for `healing@punarnava.org`.
  2. Inbound email ingestion: configure Google Cloud Pub/Sub push notification or an IMAP listener (`node-imap`) to detect incoming patient emails and pipe them directly into `processIncomingMessage(db, { channel: 'email' })`.
  3. Outbound emails auto-threaded with `In-Reply-To` and `References` headers so patient email clients keep the entire discussion in one conversation thread.

#### E. Website Admissions & Public Booking ([`public/book.html`](file:///d:/Project%20AI/VAIDYAGRAMA%20agent.%20For%20booking/public/book.html) & [`server.js:230`](file:///d:/Project%20AI/VAIDYAGRAMA%20agent.%20For%20booking/server.js#L230))
- **Status:** Live & working.
- **Endpoint:** `POST /api/v1/webhook/enquiry-form`.
- **Flow:** Creates patient record (or matches existing email), creates case in `new_inquiry` status, triggers AI classification and initial response drafting.

#### F. SMS & Toll-Free Phone Calls ([`channels/sms.js`](file:///d:/Project%20AI/VAIDYAGRAMA%20agent.%20For%20booking/channels/sms.js) & [`channels/voice.js`](file:///d:/Project%20AI/VAIDYAGRAMA%20agent.%20For%20booking/channels/voice.js))
- **Status:** Adapters built for Exotel (`18001232230`) and Twilio.
- **Endpoints:** `/webhook/sms/exotel`, `/webhook/sms/twilio`, `/webhook/voice/exotel`, `/webhook/voice/twilio`.
- **Voice Flow:** When a patient calls, Exotel records the call or IVR prompt. Call recording URL is transcribed (via Whisper/OpenAI), stored in `messages`, and passed to the AI to draft follow-up notes for the admissions team.

---

### 2.2. Cross-Channel Identity Resolution (Linking Patient Accounts)

Patients frequently reach out across multiple platforms:
- Step 1: Patient asks preliminary questions on **Instagram DM** (`@hans_becker`).
- Step 2: Patient submits medical reports on **WhatsApp** (`+49 170 1234567`).
- Step 3: Patient sends flight itinerary via **Email** (`hans.becker@example.de`).
- Step 4: Patient contacts emergency support on **Telegram** (`@hans_b`).

**Without cross-channel linking, staff sees 4 disconnected cases. With linking, staff sees 1 unified medical journey.**

#### Database Schema Enhancement (Migration `015_channel_identities.sql`):
```sql
-- Maps multiple platform handles and identifiers to a single master patient record
CREATE TABLE patient_channel_identities (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
    channel TEXT NOT NULL,           -- 'whatsapp', 'telegram', 'instagram', 'email', 'phone'
    identifier TEXT NOT NULL,        -- phone number / telegram user_id / ig_sender_id / email
    username TEXT,                   -- @username if available
    display_name TEXT,
    verified BOOLEAN DEFAULT FALSE,
    linked_at TIMESTAMPTZ DEFAULT NOW(),
    linked_by UUID REFERENCES staff_users(id),
    UNIQUE (channel, identifier)
);

CREATE INDEX idx_channel_identities_lookup 
ON patient_channel_identities (channel, identifier);
```

#### Resolution Logic in [`channels/index.js`](file:///d:/Project%20AI/VAIDYAGRAMA%20agent.%20For%20booking/channels/index.js):
1. **Automated Match:** Query `patient_channel_identities` where `channel = :channel AND identifier = :sender_id`.
2. **Phone / Email Fallback:** If incoming WhatsApp/SMS has phone `+91...`, query `patients.phone`. If Email, query `patients.email`.
3. **Staff "Merge/Link Profile" Button in UI:**
   - On the Case Details screen in [`dashboard/src/main.ts`](file:///d:/Project%20AI/VAIDYAGRAMA%20agent.%20For%20booking/dashboard/src/main.ts), add a button: **"🔗 Link to Existing Patient"**.
   - Allows PR staff to merge an Instagram handle or Telegram ID to an existing patient's master record with 1 click.

---

### 2.3. Unified Staff Console Experience

The staff dashboard console already tags every incoming message by channel:

```
┌─────────────────────────────────────────────────────────────────────────────────┐
│                           STAFF INBOX — UNIFIED QUEUE                           │
├───────────────────┬──────────────┬──────────────────┬──────────────┬────────────┤
│ Patient Name      │ Channel      │ Subject / Need   │ SLA Status   │ Action     │
├───────────────────┼──────────────┼──────────────────┼──────────────┼────────────┤
│ Hans Becker       │ 💬 WhatsApp  │ 21-day Pancha... │ 🟢 14m ago   │ [Review]   │
│ Elena Rostova     │ ✈️ Telegram  │ Cluster 3 room...│ 🟢 28m ago   │ [Review]   │
│ Dr. Sarah Jenkins │ 📧 Email     │ Medical reports  │ 🟡 3h ago    │ [Review]   │
│ Carlos Mendez     │ 📱 Instagram │ Daily activities │ 🟢 45m ago   │ [Review]   │
│ Priya Sharma      │ 🌐 Website   │ Online consult...│ 🔴 11h ago   │ [URGENT]   │
└───────────────────┴──────────────┴──────────────────┴──────────────┴────────────┘
```

When PR staff clicks **"Approve & Send"**:
- The system checks `d.channel` (or patient's preferred channel).
- If `WHATSAPP` → calls `channels/whatsapp.js` `sendWhatsApp()`.
- If `TELEGRAM` → calls `channels/telegram.js` `sendTelegram()`.
- If `INSTAGRAM` → calls `channels/instagram.js` `sendDM()`.
- If `EMAIL` → calls `routes/notifications.js` `sendEmail()`.
- If `SMS` → calls `channels/sms.js` `sendSMS()`.
- **The staff never needs to open the external apps.**

---

## 3. Infrastructure & Service Activation (P0 Blockers)

These items must be resolved so the application runs with live data persistence and real-time capabilities.

### 3.1. Activate Live PostgreSQL Database
- **Current Issue:** Local PostgreSQL on port `5432` is unreachable (`ECONNREFUSED`). System falls back to in-memory `demo/store.js`.
- **Pending Tasks:**
  1. Start the PostgreSQL service (Windows Service `postgresql-x64-16` or Docker container).
  2. Run database migration chain:
     ```bash
     npm run migrate
     ```
     *(Executes migrations `001_initial_schema.sql` through `014_phi_access_audit.sql`)*.
  3. Run initial seeders to populate hospital rooms and baseline data:
     ```bash
     npm run seed-rooms
     npm run create-admin
     ```
  4. Verify production connection pool configuration in [`config/index.js`](file:///d:/Project%20AI/VAIDYAGRAMA%20agent.%20For%20booking/config/index.js) (minimum 5, maximum 20 connections with SSL enabled for cloud hosting).

### 3.2. Re-enable Real-Time WebSocket Server
- **Current Issue:** Lines 603–604 in [`server.js`](file:///d:/Project%20AI/VAIDYAGRAMA%20agent.%20For%20booking/server.js) are commented out:
  ```javascript
  // const { createWebSocketServer } = require('./dashboard/websocket');
  // createWebSocketServer(server);
  ```
- **Pending Tasks:**
  1. Uncomment and initialize the WebSocket server on HTTP server listen.
  2. Connect frontend client [`dashboard/websocket.js`](file:///d:/Project%20AI/VAIDYAGRAMA%20agent.%20For%20booking/dashboard/websocket.js) to push live events (`new_message`, `draft_ready`, `case_updated`, `sla_breach`, `payment_detected`).
  3. Ensure token re-authentication and reconnection heartbeats handle mobile/tablet connections used on campus.

### 3.3. Reconnect Analytics & Dashboard V2 API
- **Current Issue:** In [`server.js:280`](file:///d:/Project%20AI/VAIDYAGRAMA%20agent.%20For%20booking/server.js#L280), `routes/dashboard` is disabled.
- **Pending Tasks:**
  1. Re-mount [`routes/dashboard.js`](file:///d:/Project%20AI/VAIDYAGRAMA%20agent.%20For%20booking/routes/dashboard.js) alongside existing [`/dashboard/stats`](file:///d:/Project%20AI/VAIDYAGRAMA%20agent.%20For%20booking/server.js#L286) endpoint.
  2. Wire up rich analytics endpoints:
     - `GET /api/v1/dashboard/overview` (pipeline KPIs, distressed patients count)
     - `GET /api/v1/dashboard/ai-performance` (confidence distributions, autonomous draft ratios)
     - `GET /api/v1/dashboard/revenue` (realized vs expected income)
     - `GET /api/v1/dashboard/channels` (message volume by channel)
     - `GET /api/v1/dashboard/activity-feed` (last 50 audit events).

### 3.4. Production Secret Provisioning
- **Current Issue:** [`.env`](file:///d:/Project%20AI/VAIDYAGRAMA%20agent.%20For%20booking/.env) holds placeholder strings.
- **Pending Tasks:**
  - [ ] **Meta WhatsApp Business API:** Set `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, and `WHATSAPP_APP_SECRET`.
  - [ ] **Telegram Bot:** Set `TELEGRAM_BOT_TOKEN`.
  - [ ] **Google Workspace (Gmail):** Configure OAuth2 Client ID, Secret, and Refresh Token for `healing@punarnava.org`.
  - [ ] **Exotel Voice / SMS:** Fill in `EXOTEL_SID`, `EXOTEL_API_KEY`, and `EXOTEL_API_TOKEN`.
  - [ ] **Embeddings Engine:** Provide `EMBEDDING_API_KEY` for OpenAI `text-embedding-3-small` so patient memory uses true vector similarity search rather than keyword fallback.

---

## 4. Document Generation & Export Engines (P1)

Hospital administration and Indian statutory requirements require physical and spreadsheet documents that cannot be handled via web UI alone.

### 4.1. PDF Generation Engine ([`routes/forms.js:278`](file:///d:/Project%20AI/VAIDYAGRAMA%20agent.%20For%20booking/routes/forms.js#L278))
*Replace stub endpoint `GET /api/v1/forms/:id/pdf` with a high-fidelity PDF renderer using `pdfkit` or server-side HTML-to-PDF templates.*

- [ ] **Foreigner C-Form (Statutory FRRO Compliance):**
  - **Requirement:** Mandatory by Indian Bureau of Immigration for foreign nationals admitted to hospitals/wellness centers.
  - **Data Fields to Bind:** Full Name (as per Passport), Nationality, Passport Number, Issue/Expiry Date, Visa Number, Visa Valid Till, Country of Residence, Date of Arrival in India, Purpose of Visit ("Ayurvedic Medical Treatment"), Expected Stay, and Digital/Physical Signature line.
  - **Format:** Standard FRRO C-Form format with Vaidyagrama letterhead and registration stamp box.
- [ ] **Patient Check-In Registration Card:**
  - **Requirement:** Printed at the reception desk when a guest arrives at the gate.
  - **Data Fields to Bind:** Patient Photo (from camera capture), Medical Officer assigned, Emergency Contact, Allergies / Dietary flags, Room number assigned, Advance payment verified receipt number, and Patient Declaration & Signature.
- [ ] **Discharge Summary & Prescription Sheet:**
  - **Requirement:** Given to patient at checkout with post-care routine.
  - **Data Fields to Bind:** Admission & Discharge dates, Chief complaints on admission, Treatments administered, Diet recommendations, Discharge medications list, and Doctor's signature.

### 4.2. Excel Report Generator ([`routes/reports.js:426`](file:///d:/Project%20AI/VAIDYAGRAMA%20agent.%20For%20booking/routes/reports.js#L426))
*Replace placeholder endpoint `GET /api/v1/reports/export` using `exceljs`.*

- [ ] **Occupancy & Revenue Sheet:**
  - Monthly view by Cluster (Clusters 1–6, Ekanta, Nivrittigrama, Balagrama).
  - Columns: Room Number, Patient Name, Country, Check-in, Check-out, Total Days, Base Rate/Day, Discount %, Net Revenue, Advance Paid, Balance Due.
  - Summary row calculating Total Room Nights, Average Daily Rate (ADR), and Total Revenue.
- [ ] **Patient Conversion Tracker:**
  - Tracking inquiries from receipt to admission.
  - Columns: Inquiry Date, Channel (WhatsApp, Telegram, Website, Email, Phone, Agent), Patient Name, Country, Chief Health Concern, Persona, Status, Response Time (hours), SLA Met/Breached, Assigned Vaidya, Converted (Yes/No), Booking Value.
- [ ] **Inpatient (IP) & Outpatient (OP) Master Registers:**
  - Dynamic filters by date range, country, and treating doctor.

### 4.3. Check-In Media: Photo Capture & Signature Canvas
- [ ] **Front Desk Photo Capture:**
  - Add camera stream input to [`public/admin_rooms.html`](file:///d:/Project%20AI/VAIDYAGRAMA%20agent.%20For%20booking/public/admin_rooms.html) (Check-in tab) using `navigator.mediaDevices.getUserMedia` to snap guest photos upon arrival.
  - Compress and store in `patient_forms.photo` as base64 or upload to cloud storage bucket.
- [ ] **Digital Signature Canvas:**
  - Integrate signature pad on Check-In and C-Form modals to collect arrival signatures directly on tablets/iPads.

---

## 5. Hospital SOP & Automated Communication Sequences (P2)

As specified in [`PATIENT RELATION SOP.docx`](file:///d:/Project%20AI/VAIDYAGRAMA%20agent.%20For%20booking/PATIENT%20RELATION%20SOP.docx) and [`Mail Templates.docx`](file:///d:/Project%20AI/VAIDYAGRAMA%20agent.%20For%20booking/Mail%20Templates.docx), the Patient Relations department follows strict communication timelines that must be automated in [`notifications.js`](file:///d:/Project%20AI/VAIDYAGRAMA%20agent.%20For%20booking/notifications.js).

### 5.1. 3-Stage Unresponsive Guest Reminder Sequence
When a patient receives an initial reply with questions/rates but does not respond:

- [ ] Add `reminder_count` (0, 1, 2, 3) and `last_reminder_sent_at` columns to `cases`.
- [ ] **Day 3 (Reminder 1):** Automate sending the exact template text from [`Mail Templates.docx`](file:///d:/Project%20AI/VAIDYAGRAMA%20agent.%20For%20booking/Mail%20Templates.docx):
  > *"REMINDER MAIL FOR ANY PATIENT WHO DOES NOT REPLY IN 3 DAYS"*
- [ ] **Day 6 (Reminder 2):** Follow-up inquiry regarding preferred admission dates.
- [ ] **Day 9 (Reminder 3):** Final loop closure notice.
- [ ] **Day 9 Breach:** Generate an urgent phone call alert on the PR team dashboard with the patient's phone number and timezone.

### 5.2. Vaidya Clinical 6-Week Post-Discharge Check
- **Requirement:** Treating Vaidya (Doctor) must follow up with a clinical email 6 weeks after discharge to check medicine efficacy and dietary adherence.
- [ ] In [`notifications.js`](file:///d:/Project%20AI/VAIDYAGRAMA%20agent.%20For%20booking/notifications.js), add `scheduleVaidyaSixWeekFollowup(db)`:
  - Query cases where `status = 'discharged'` and `actual_discharge_date = CURRENT_DATE - INTERVAL '42 days'`.
  - Auto-draft personalized clinical inquiry attributed to assigned Vaidya.

### 5.3. Annual Repeat Patient 6-Month Reminder
- **Requirement:** Chronic and wellness patients often return annually. SOP requires an outreach email from PR 6 months before their 1-year anniversary.
- [ ] Add scheduled query in `notifications.js`:
  - Find patients whose last discharge was approximately 180 days ago (6 months).
  - Draft early planning email: *"Planning your annual wellness stay at Vaidyagrama"*.

### 5.4. Zoom Consultation Fee Credit into Admission Advance
- **Requirement:** Consultation fee paid by Indian (₹1,000 / ₹500) or International ($95 / $60) patients must automatically credit toward their room advance payment if they convert to an inpatient admission stay.
- [ ] In [`routes/payments.js`](file:///d:/Project%20AI/VAIDYAGRAMA%20agent.%20For%20booking/routes/payments.js), add consultation fee deduction logic when generating advance payment links.

---

## 6. Payment Gateways & Financial Reconciliation (P3)

Vaidyagrama receives advance payments from both domestic (Indian) and overseas guests through multiple channels.

### 6.1. Indian Payment Gateways
- [ ] **Razorpay / UPI Integration:**
  - Implement Razorpay payment link generation for consultation fees and booking advances.
  - Implement Razorpay webhook receiver at `/api/v1/webhook/razorpay`:
    - On `payment.captured`, auto-update `payments` table to `VERIFIED`.
    - Auto-transition case from `awaiting_payment` to `payment_received`.
    - Post confirmation notification to Accounts and Admissions teams.
- [ ] **Bank Transfer (NEFT/RTGS) Verification Flow:**
  - UI interface for Accounts team to input UTR number to match detected patient payments.

### 6.2. International Payment Gateways
- [ ] **PayPal Webhook Integration:**
  - Activate `/api/v1/webhook/paypal` for `PAYMENT.CAPTURE.COMPLETED`.
  - Automatically convert USD amount to INR using daily exchange rate or fixed rate master for billing ledgers.
- [ ] **Wise & International Wire Tracking:**
  - Standardized form to capture MT103 / SWIFT transaction references from overseas patients.

---

## 7. Front-End Refactoring & Security Hardening (P4)

### 7.1. Modernize & Secure Room Admin ([`public/admin_rooms.html`](file:///d:/Project%20AI/VAIDYAGRAMA%20agent.%20For%20booking/public/admin_rooms.html))
- **Current Issue:** [`public/admin_rooms.html`](file:///d:/Project%20AI/VAIDYAGRAMA%20agent.%20For%20booking/public/admin_rooms.html) is a 1,488-line monolithic HTML file with inline JavaScript and inline `onclick` handlers, forcing a relaxed CSP policy (`unsafe-inline`) in [`server.js:417`](file:///d:/Project%20AI/VAIDYAGRAMA%20agent.%20For%20booking/server.js#L417).
- **Pending Tasks:**
  1. Extract JavaScript from `admin_rooms.html` into a separate module (e.g. `public/admin_rooms.js`).
  2. Eliminate all inline `onclick` attributes and replace with `addEventListener`.
  3. Remove `allowInlineScripts` middleware in [`server.js`](file:///d:/Project%20AI/VAIDYAGRAMA%20agent.%20For%20booking/server.js#L437) so the entire site runs under strict, uncompromised Content Security Policy headers.

### 7.2. Multi-Language Support for Patient Forms
- **Requirement:** High volume of guests from Germany, France, Japan, and Spanish-speaking countries.
- [ ] Add i18n localization dictionary to [`public/book.html`](file:///d:/Project%20AI/VAIDYAGRAMA%20agent.%20For%20booking/public/book.html) (English, German, French, Spanish).
- [ ] Store patient language preference in `patients.preferred_language` so the AI engine automatically drafts responses in the patient's native tongue.

### 7.3. Healthcare Data Privacy & Security (NABH & DPDP Act)
- [ ] **Role-Based PHI Access Enforcement:** Ensure nursing and taxi coordinators do not see clinical consultation notes or diagnostic history.
- [ ] **Automated Backups:** Enhance [`scripts/backup.js`](file:///d:/Project%20AI/VAIDYAGRAMA%20agent.%20For%20booking/scripts/backup.js) to push nightly encrypted database dumps to offsite Cloud Storage (GCS or AWS S3).

---

## 8. Master Sprint Execution Checklist

Use this checklist during development sprints so that **no required feature is skipped**:

```markdown
### SPRINT 1: Infrastructure & Service Activation
- [ ] 1.1 Start local PostgreSQL and run `npm run migrate` (001 through 014)
- [ ] 1.2 Run `npm run seed-rooms` to verify all 108 rooms exist in DB
- [ ] 1.3 Uncomment WebSocket server in `server.js` and verify live connection
- [ ] 1.4 Mount `routes/dashboard.js` and verify all analytics endpoints
- [ ] 1.5 Configure OpenRouter / OpenAI embedding key for vector search

### SPRINT 2: Omnichannel Inbound Communications Hub
- [ ] 2.1 Build Telegram adapter `channels/telegram.js` (BotFather token, webhook listener)
- [ ] 2.2 Mount `POST /api/v1/webhook/telegram` in `server.js` and connect to `processIncomingMessage`
- [ ] 2.3 Add Telegram icon (`✈️`) and filter to `dashboard/src/main.ts`
- [ ] 2.4 Verify WhatsApp Cloud API webhook HMAC validation with live Meta tokens
- [ ] 2.5 Verify Instagram / Facebook Messenger webhook with live Meta Page token
- [ ] 2.6 Connect Google Workspace OAuth2 refresh token for email dispatch
- [ ] 2.7 Create migration `015_channel_identities.sql` (patient_channel_identities table)
- [ ] 2.8 Add "🔗 Link Patient" button on Case Details view to merge multi-channel accounts

### SPRINT 3: Document Generation & PDF/Excel Stubs
- [ ] 3.1 Install and configure `pdfkit` or `puppeteer-core`
- [ ] 3.2 Implement FRRO Foreigner C-Form PDF export (`/api/v1/forms/:id/pdf?type=c_form`)
- [ ] 3.3 Implement Reception Check-In Form PDF export with photo placeholder
- [ ] 3.4 Implement `exceljs` export for Occupancy Income Chart (`/api/v1/reports/export?report=occupancy`)
- [ ] 3.5 Implement `exceljs` export for Patient Conversion Tracker Sheet
- [ ] 3.6 Add camera snapshot & signature canvas to the check-in modal

### SPRINT 4: SOP Communication Loops & Scheduled Automations
- [ ] 4.1 Implement 3-Stage Unresponsive Reminder Sequence (Day 3, 6, 9) in `notifications.js`
- [ ] 4.2 Wire "Phone Call Alert" notification for PR team on Day 9 breach
- [ ] 4.3 Implement 6-week Vaidya clinical post-discharge check scheduler
- [ ] 4.4 Implement 6-month repeat patient recall scheduler
- [ ] 4.5 Auto-credit online consultation fee toward admission advance

### SPRINT 5: Payment Gateways & Financial Reconciliation
- [ ] 5.1 Configure Razorpay / UPI payment links and verify `/api/v1/webhook/razorpay`
- [ ] 5.2 Configure PayPal IPN / Webhooks for overseas transactions
- [ ] 5.3 Configure Wise & International Wire MT103 reference capture form
- [ ] 5.4 Auto-transition case status to `payment_received` upon verified advance

### SPRINT 6: Security Hardening, Refactoring & Pilot Deployment
- [ ] 6.1 Refactor `public/admin_rooms.html` to remove inline scripts and enforce strict CSP
- [ ] 6.2 Validate end-to-end flow with PR staff:
        Inquiry (WhatsApp/Telegram/IG/Web) ➔ AI Draft ➔ Staff 1-Click Approval ➔ Dispatched
- [ ] 6.3 Configure nightly cloud backup cron with Slack/Email alerts
- [ ] 6.4 Run full regression suite (`npm test` and `node tools/verify-console.mjs`)
- [ ] 6.5 Deploy to production hosting (GCP Cloud Run / Docker)
```

---

*Document generated for Vaidyagrama Ayurveda Hospital Admissions & Patient Relations Team.*
