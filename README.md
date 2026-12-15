# AyuIQ

**An AI admissions agent and staff console for an Ayurveda hospital.**

AyuIQ handles a patient's journey from first enquiry to after-care. It reads
messages from every channel, drafts replies in the hospital's own voice and
scores how safe each draft is to send. It also runs rooms, consultations,
transfers and payments, and follows up after discharge. A person stays in
the loop for anything clinical.

It was built for Vaidyagrama, an Ayurveda healing village in India. Names,
voice and branding are set per hospital (see `branding.js` and `.env.example`).

---

## What it does

- **One inbound pipeline.** WhatsApp, Instagram, SMS, voice and the website
  form all go through the same five steps: understand, classify, ground,
  draft, score.
- **Graded autonomy with hard blocks.** Every draft gets a 0–100 confidence
  score and a tier: auto-send, suggest or escalate. Emergencies, medical
  advice, complaints, refunds and payment or booking confirmations are never
  sent automatically. Auto-send is **off** by default.
- **Grounded answers.** The agent may state as fact only what is in the
  knowledge base (`knowledge_base.json`). Settled answers are reproduced word
  for word (`house/`).
- **Learns from staff edits.** It keeps lessons per patient, and proposes
  house-wide lessons, with evidence, for a person to approve.
- **Central Brain.** Staff ask questions in plain English ("who arrives in
  the next three days?") and get answers from live data through a fixed set
  of safe query tools.
- **Live Agent Console.** It shows each message moving desk to desk through
  an illustrated AI team.
- **Hospital operations.** Rooms and bookings (with a database guarantee
  against double-booking), check-in and check-out, housekeeping,
  consultations, airport transfers, payments and reports.
- **Outreach and after-care.** Paced follow-up for prospects and discharged
  patients, with daily limits, sending windows in the recipient's timezone
  and one-click unsubscribe. See [docs/OUTREACH.md](docs/OUTREACH.md).
- **Public admissions page** (`/book`). It is written as a clinical
  admission request, not a hotel booking: a physician screens every request
  before a room is committed.

## Quick start: the demo

The demo runs on an in-memory dataset. It needs no database, no Docker and
no migrations, and it resets when the server restarts.

Requirements: **Node.js 20 or newer**.

```bash
npm install
npm run build:dashboard   # once, and after any change in dashboard/
npm run demo
```

| | |
|---|---|
| Staff console | http://localhost:4817/ |
| Patient admissions page | http://localhost:4817/book |
| Sign in | `admin@vaidyagrama.com` / `demo1234` |

The demo sign-in can be changed with `MOCK_ADMIN_EMAIL` and
`MOCK_ADMIN_PASSWORD`. `npm run demo:reset` restores the starting data
without a restart.

**Live AI.** Copy `.env.example` to `.env` and set `OPENROUTER_API_KEY`.
Without a key the console still runs, but the AI features answer with fixed
fallback text. The startup banner says which mode you are in.

**On Windows**, double-click `Start AyuIQ.bat`. It installs, builds,
starts the demo and opens the browser.

A 12-minute walk-through for presenting it is in
[docs/DEMO_GUIDE.md](docs/DEMO_GUIDE.md).

## Running it for real

Production needs PostgreSQL. `pgvector` and Redis are optional.

```bash
cp .env.example .env        # then fill in the values marked REPLACE_WITH_
npm run generate-secrets    # JWT secrets
npm run migrate             # apply migrations/ in order
npm run create-admin        # first staff account
npm run validate            # check every credential
npm start
```

`npm run setup` runs the whole wizard. Configuration fails closed in
production: a missing secret, demo mode, an open CORS policy or a database
without SSL stops the server rather than starting it insecurely.

**Docker / Cloud Run.** The `Dockerfile` builds a non-root image that
listens on port 8080. Deployment pipelines are in
`.github/workflows/deploy.yml` and `cloudbuild.ayuiq.yaml`.

The health check is at `GET /api/v1/health`, with a deeper check at
`/api/v1/health/deep`.

Before going live, read
[docs/PRODUCTION_READINESS.md](docs/PRODUCTION_READINESS.md). It lists what
is verified, what is not yet done and what to do next.

## Tests

```bash
npm test                    # Jest: 15 suites, 472 tests
npm run verify:console      # drives the built console in a real browser
```

The test suite never reads your local `.env`. `verify:console` needs a
running demo server and Playwright's Chromium:

```bash
npx playwright install chromium
```

## Project layout

| Path | What it is |
|---|---|
| `server.js` | Entry point: routes, webhooks, scheduler, static hosting |
| `config/` | All configuration, with validation that fails closed |
| `routes/` | REST API under `/api/v1` |
| `ai_engine.js`, `classifier.js`, `message_analyzer.js`, `ai/` | Drafting, classification, language and sentiment |
| `autonomy/` | Confidence scoring, tiers and hard blocks |
| `brain/` | The Central Brain: tool loop over live data |
| `memory/`, `learning/` | Patient memory, RAG, and learning from staff edits |
| `house/` | The hospital's voice, standing answers and tariff |
| `channels/` | WhatsApp, Instagram, SMS and voice |
| `outreach/`, `agent_team/` | Outreach and after-care; the illustrated AI team |
| `demo/` | The in-memory demo dataset and handlers |
| `dashboard/` | Staff console (Vite + TypeScript), served from `dashboard/dist` |
| `public/` | The public admissions page |
| `migrations/` | PostgreSQL schema, applied in order |
| `tests/`, `tools/` | Jest suites and browser checks |

## Documentation

- [COMPLETE_SOFTWARE_DOCUMENTATION.md](COMPLETE_SOFTWARE_DOCUMENTATION.md): the full reference
- [docs/DEMO_GUIDE.md](docs/DEMO_GUIDE.md): presenting the demo
- [docs/OUTREACH.md](docs/OUTREACH.md): the outreach and after-care agent
- [docs/PRODUCTION_READINESS.md](docs/PRODUCTION_READINESS.md): what is ready, what is not
- [docs/TENANT_ISOLATION.md](docs/TENANT_ISOLATION.md): multi-hospital isolation (scaffolded, not yet enforced)
- [WHATSAPP_AI_AGENT.md](WHATSAPP_AI_AGENT.md): the WhatsApp agent design

## About the data

The patients, staff, doctors, referral partners, bank details and
conversations in this repository are invented. Any resemblance to real
people is coincidental. Only the hospital's own public contact details are
real. Real patient data never belongs in this repository.

## Licence

Copyright © 2026 AyuIQ. All rights reserved. You may read this code, but you
may not copy, modify or distribute it without written permission. See
[LICENSE](LICENSE).
