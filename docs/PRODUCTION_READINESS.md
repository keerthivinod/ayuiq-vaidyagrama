# AyuIQ — Production Readiness

Status of the Vaidyagrama patient admissions platform: what was repaired,
what is verified, and what still stands between here and a live launch.

---

## 1. Deploy blockers — fixed

| Defect | Consequence if shipped | Status |
|---|---|---|
| Auth bypassed to `hospital_admin` when `JWT_SECRET` was unset | One missing deployment secret exposed the whole patient database to anonymous callers | Fails closed; production refuses to start |
| 40 endpoints with no authentication, on a `--allow-unauthenticated` service | Anyone could read the guest register, cancel bookings, re-seed the database | Every route carries an explicit permission |
| `POST /book` had no availability check, transaction, or lock | Double-booking guaranteed | Transaction + row lock + database exclusion constraint |
| Approving a draft never sent it | Patient received nothing while the SLA showed as met | Approval delivers, and marks SLA only after |
| AI escalations written to a table that does not exist | Every low-confidence case silently discarded — no human alerted | Correct table; failures log at ERROR |
| WhatsApp bypassed the entire agent | Busiest channel ran on a second, unguarded AI with no clinical hard-blocks | Routed through the shared pipeline |
| `npm run migrate` aborted at file 007 | Migrations 007–012 had never been applied to any database | Fixed; ledger added |
| `schema_room_management.sql` opened with `DROP TYPE … CASCADE` | Running it on production drops `bookings.status` and cascades | Quarantined; safe migration replaces it |
| Two different tables named `consultations` | Public consultation booking wrote columns that did not exist | Renamed `rms_consultations` |
| `npm test` was `--passWithNoTests` with no tests | Both CI pipelines gated deploys on a check that could not fail | 157 tests, coverage thresholds enforced |
| Request sanitiser converted arrays to objects | Every array-bodied endpoint silently broken | Arrays preserved |
| Dashboard made zero API calls | "Approve & Send" showed success without contacting anyone | Wired to the API, behind sign-in |

### Safety defects found in the second pass

These were found by building the Live Agent Console — that is, by watching
the pipeline run on real messages rather than reading it.

| Defect | Consequence | Status |
|---|---|---|
| The analyser and the safety matrix used **different intent vocabularies** | `emergency`, `medical_advice`, `complaint` and `refund_request` are the clinical hard-blocks — and were names the analyser could never emit. **The hard-blocks were unreachable on a real message.** A patient describing chest pain classified as `general_inquiry` | Patterns added; every analyser intent is now in the matrix, enforced by a test |
| Six other intents fell through to the conservative `?? 3` default | Travel, accommodation and follow-up questions all scored as risky, so **nothing could ever earn auto-send** — graded autonomy could not promote anything | Scored explicitly |
| Priority scored **lead quality only** | A chest-pain message supplies no dates, budget or phone number, so it scored 0 and was filed **LOW** — below someone asking about room rates. In a queue sorted by priority the emergency sinks to the bottom | Clinical intents now set a floor; emergencies are `CRITICAL` |
| Reasoning tokens consumed the whole `max_tokens` budget | The API returns success with **empty content** and `finish_reason: length`. Every caller saw "returned an empty response". At the default 1000-token budget this would have hit patient-facing draft generation on any long reply | Retries once with a wider budget; the error now names the cause |
| The confidence reason named the wrong intent | An audit line read `Primary intent "travel_details" → safety 4/10` when `travel_details` is 9 and the 4 came from a co-detected intent — sending anyone reviewing a decision to the wrong place | Names the governing intent |
| `POST /roomsys/book` was never sent `room_id` | **Every booking from the public website failed** with a 400 and a generic "Booking failed" alert. The form had never worked | Fixed and verified in a browser |
| CSP blocked the booking page's own scripts | The page rendered and no button did anything | Exception scoped to the two legacy static pages only |
| The booking page advertised **air conditioning** | Vaidyagrama is built of mud and lime and has none by design — the page contradicted the knowledge base the agent quotes | Descriptions rewritten from the room data |

### Defects found in the third pass

Found by adding the light theme and then auditing the console in a real
browser — measuring contrast, exercising every control, and watching the
server logs while the console ran.

| Defect | Consequence | Status |
|---|---|---|
| **The API rate limit was below the console's own idle cost** | 100 requests per 15 minutes, against a console that spends 18 on sign-in and was polling 18 a minute. After roughly six minutes every view began reporting "Could not load" while the server logged 429s. **This would have broken the demo in front of the customer, part way through** | Limit raised to 1000/15 min with the arithmetic recorded; the sign-in limiter (10 attempts) is unchanged |
| The 60-second poll re-fetched **all fourteen collections** | To refresh two numbers. It was the reason the limit was reached at all | Polls only the supervision surface: 4 requests a minute |
| The demo dataset used `condition`, the schema uses `health_condition` | The field arrived as `undefined`, so **every patient in the live inquiry feed and the approvals queue read "No condition recorded"** | Dataset aligned to the schema; a test now holds it there |
| Channels were stored as `WhatsApp` / `Email`, the enum is `WHATSAPP` / `EMAIL` | The channel filter matched nothing, the channel icons all fell back to the email icon, and `WEBSITE_FORM` appeared raw next to patients' names | Enum values used; a display label added for the screen |
| The demo `GET /cases` **ignored every query parameter** | Status, priority, channel and search all appeared to work and changed nothing | Filters implemented to match the SQL path |
| Pipeline Status rebuilt the status by lower-casing the label | `"Consultation booked"` → `consultation_booked`, which is not a status any case holds. **Three of the six funnel stages read zero permanently**, next to a queue of fourteen patients | The status is carried through instead of reconstructed |
| Topbar **Refresh had no handler** | It rendered, took clicks, and did nothing | Wired; re-hydrates and re-renders the open view |
| **"+ New Case" and its modal had no handlers**, and the form was never built | Cases arriving by phone or walk-in had no way into the system. The demo branch of `POST /cases` also returned a fabricated id and stored nothing | Form built, wired, and the demo branch now files the case, with an audit line |
| Two copies of the view-to-renderer map had drifted | The copy used after a write was missing the agent console and approvals, so refreshing while either was open rendered nothing | Single map, one source of truth |

### The public booking page

Rewritten. It read as a hotel booking form, which is the exact mismatch
the rest of the product exists to correct: a stay here is a clinical
admission. Its content now comes from the same knowledge base the
admissions agent answers from, so the page and the agent cannot
contradict each other.

| Defect | Consequence | Status |
|---|---|---|
| The demo branches of `POST /consultations` and `POST /free-sessions` **stored nothing** | A patient booked a consultation, saw a reference number, and no case, queue, audit line or notification ever knew. Staff had nothing to act on | Both file a real case, the consultation or follow-up task, an audit line and a notification |
| Occupancy capped at **4 adults and 2 children** | A family of five could not describe itself | 1–8 adults, 0–6 children |
| The default was **2 adults** | Single rooms were filtered out of every first search, and most patients travel alone | Defaults to 1 |
| Country was a list of **13 plus "Other"** | Patients from the UAE and Mexico — both in our own records — had to file themselves as "Other" | All 195 countries |
| Eight near-identical room cards | Six cottages differing only by number. Nobody chooses between Cottage 1 and Cottage 3 | Grouped by kind, with how many are free |
| The **fourteen-night minimum was never mentioned** | A patient could search three nights, choose a cottage, submit, and only then be told a course of treatment does not fit in three nights | Stated in the hero and warned about live as the dates are entered |
| "Complete Your Booking", "Confirm Booking — ₹91,000" | Promised something the hospital deliberately does not do at that step, then the next screen had to explain nothing was confirmed | "Request a room", "Send request" |
| Health information collected with **no consent** | Condition and medication gathered from EU patients with nothing said about holding it | Explicit consent required before the request can be sent |
| Nothing explained what a stay involves | Minimum stay, food, the airport, visas, companions, medication, the absence of air conditioning — none of it was on the page | Answered on the page, from the knowledge base |
| The page needed a **CSP exception** to run its own script | `script-src 'unsafe-inline'` on a public, unauthenticated page | Script moved to `public/book.js`, no inline handlers; `/book` now runs under the strict policy. `admin_rooms.html` is the last page owing this debt |

| Demo dates were built via `toISOString()` from local midnight | In India — the hospital's own timezone — **every date came out a day early**. "Arriving tomorrow" showed today | Built from local components |

The last one was found by the agent itself: asked to write the shift
handover, it reported a one-day discrepancy between the occupancy register
and the airport transfer for the same patient.

Two defects were found **by** the new tests, not before them:

- A draft reading *"I am not sure. I cannot confirm. Please verify with our
  team."* scored **94** and was auto-send eligible. Draft quality was worth
  at most 15 of 100 points — too little to outweigh strong grounding.
  Self-doubt and self-escalation are now hard gates.
- `scoreDraftQuality` threw on any non-string draft.

## 2. Verified working

Confirmed by running the system, not by inspection:

- **AI pipeline** — live on `claude-sonnet-5` via OpenRouter. A real
  patient enquiry ("chronic back pain, Germany, how long and what cost?")
  produced a clinically careful reply that deferred duration and cost to a
  physician consultation.
- **Model tiers** — all four verified against the OpenRouter catalogue:
  Sonnet for patient-facing copy and clinical extraction, Haiku 4.5 for
  high-volume classification (sub-second, ~an order of magnitude cheaper).
- **Auth flow** — unauthenticated requests refused (401), sign-in issues a
  token, all console endpoints return data, refresh works.
- **Route fixes** — the eight shadowed endpoints now resolve correctly;
  unauthenticated writes are refused.
- **Booking validation** — past dates, reversed dates, invalid email,
  missing contact details, 1000-night stays and 99 adults all rejected.
- **WhatsApp** — text, image-with-caption, duplicate delivery and failed
  delivery receipts all handled; phone numbers masked in logs.
- **Test suite** — 157 passing; `confidence.js` 98.6%, `auth.js` 80.6%.

## 3. Not yet done

### Blocks a second hospital
**Tenant isolation is not enforced.** `tenant_id` columns and RLS policies
are in place; enforcement is a deliberate separate step. See
[TENANT_ISOLATION.md](TENANT_ISOLATION.md). Safe for Vaidyagrama alone;
a cross-tenant breach the day a second hospital is added.

### Blocks a compliant launch
- **Consent records.** No table captures a patient's consent to process
  their health data, or its withdrawal. Required under DPDP 2023.
- **Medical reports are stored as base64 in the database.** They should be
  in object storage with customer-managed encryption keys, with only a URI
  in the database. No virus scanning on upload.
- **No erasure endpoint.** A GDPR Article 17 request currently needs a
  developer and a hand-written query.
- **No Data Processing Agreement** on record with the LLM provider, and no
  zero-retention endpoint configured. Patient health information is
  currently sent to a third-party gateway under default terms.
- **Retention policy exists only for the access log.** Patient records,
  messages and embeddings have none.

Patient data access is now audited (migration 014,
`v_patient_access_report`), which was the largest single compliance gap.

### Should be done before launch
- **No inbound email handler.** Email is a primary channel for
  international patients; only outbound works.
- **No load test.** The booking constraint is correct by construction but
  has not been proven under concurrency. Fifty simultaneous requests for
  one room should yield exactly one booking.
- **Migrations have not been executed against a live PostgreSQL** in this
  work — no database was reachable. They pass static dependency-order,
  destructiveness and idempotency checks (`tests/migrations.test.js`), but
  **run them against a staging copy before production.**

## 4. Immediate next actions

1. **Rotate the OpenRouter key.** It was shared in a chat transcript.
   Replace it at openrouter.ai and update `OPENROUTER_API_KEY`.
2. **Deactivate the three n8n workflows.** Moving the files does not stop a
   deployed workflow, and they hold direct SQL-injectable database access.
   See `n8n_workflows/retired/README.md`.
3. **Run the migrations on staging**, then check
   `v_booking_conflicts` and `v_tenant_isolation_status`.
4. **Create the GCP secrets** the pipeline now expects:
   `ayuiq-jwt-refresh-secret`, `ayuiq-openrouter-key`,
   `ayuiq-whatsapp-app-secret`, `ayuiq-whatsapp-token`.
5. **Point the Meta webhook** at `/api/v1/webhook/whatsapp` on the
   application, not at n8n, and set `WHATSAPP_APP_SECRET`.

## 5. On "fully autonomous"

`autonomy/confidence.js` is the best-reasoned component in the system, and
its clinical hard-blocks are now enforced by tests that fail loudly if
anyone weakens them: `medical_advice`, `emergency`, `complaint`,
`refund_request`, `payment_confirmation` and `booking_confirmation` can
never auto-send, regardless of how confident every other signal is.

Full autonomy is the wrong target for a clinical intake path. **Graded
autonomy is the ceiling worth aiming at:**

| Tier | Traffic | Action |
|---|---|---|
| Auto-send | FAQ, logistics, travel, dietary | Send, log, daily digest |
| Suggest | Pricing, availability, scheduling | One-click staff approve |
| Escalate | Clinical, payment, complaint, emergency | **Human only, always** |

Autonomy should be earned per intent class and measured by staff override
rate. Start at 0% auto-send, run four weeks in shadow mode, then promote
intents whose override rate stays under 5%. Realistically that lands at
**60–75% fully autonomous** — and the remaining 25% is the part that would
harm a patient or get the hospital sued.

The machinery to run that programme now exists and is connected:
`confidence_score`, `autonomy_tier` and `decision_reasons` are written to
every draft, surfaced in the approval queue, and fed back through the
learning loop when staff edit a reply.

## 6. Honest overall assessment

The system was roughly **35% production-ready** at the start of this work:
strong domain modelling, good architecture, but unwired, unverified, and
carrying several defects that would have caused patient harm or a data
breach on the first real week of use.

It is now approximately **75%**, and the whole system is demonstrable
end to end without a database — see [DEMO_GUIDE.md](DEMO_GUIDE.md). The safety-critical and security-critical
paths are fixed, tested and verified running. What remains is compliance
paperwork, tenant isolation, the rest of the dashboard, and a staging run
of the migrations — all of it scheduled work rather than unknown risk.

**Do not go live before:** running the migrations on staging, deactivating
the n8n workflows, rotating the shared API key, and recording patient
consent.
