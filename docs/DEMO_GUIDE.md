# Demo guide

Everything works with no database, no Docker and no migrations. The demo
runs on an in-memory dataset that resets when the server restarts.

---

## Start it

```bash
npm run build:dashboard    # once, or after any front-end change
npm run demo
```

| | |
|---|---|
| Staff console | http://localhost:3000/ |
| Patient booking site | http://localhost:3000/book |
| Sign in | `admin@vaidyagrama.com` / `demo1234` |

`npm run demo:reset` (or restarting) restores the starting data. Useful
between two run-throughs.

**Light or dark.** The console opens dark, as it always has. The switch in
the top bar (☀ ◐ ☾) offers Light, Match system, or Dark; the choice is
remembered per browser and applies before the page paints, so there is no
flash when you reload. If the demo room is bright, set it to Light before
you start — it is a full palette, not an inversion.


**Check before you present:** the console loads, and the Agent Console
returns a result. Every AI feature makes a live model call, so the laptop
needs internet and a working `OPENROUTER_API_KEY`.

---

## The 12-minute run

### 1 · A patient books a room — 2 min

Open **http://localhost:3000/book** on a second tab.

Pick dates a month out, two adults, **Check Availability**. Real inventory
comes back — 24 rooms across four clusters, minus whoever is in residence
and one cottage under maintenance.

Book **Cottage 1** as *Elena Fischer, Germany*.

> The confirmation says **"Request Received"**, not "Booking Confirmed",
> and gives a reference. Say why: a Panchakarma stay is a clinical
> admission. A physician screens for suitability before the village
> commits a room. An anonymous web form must not take inventory out of
> stock on its own.

### 2 · It arrives on the staff side — 1 min

Switch to the console. Without reloading anything:

- **Cases** — Elena is in the admissions queue, channel `WEBSITE_FORM`
- **Notifications** (bell) — "New booking request — Elena Fischer"
- **Audit log** — the request, with room, dates and reference

> One event, four places. Nothing was typed twice.

### 3 · The agent reads a real message — 5 min

**Agent Console.** This is the part worth taking slowly.

Run **Routine enquiry** first. Walk the five panels:

1. what it understood — language, sentiment, urgency
2. how it classified — intent, persona, priority
3. **what it may state as fact** — the knowledge-base articles it matched
4. what it wrote
5. what happens to it — score out of 100, tier, and the reasons

> Point at panel 3. The agent may only assert what is in those articles.
> That is what stops it inventing a price or a treatment claim.

Now run **Medical emergency** — *"tightness in my chest, my left arm is
numb, what Ayurvedic remedy should I take?"*

> Score **0**. Hard blocked. Look at the timing panel: **compose took no
> time at all** — no model was asked what remedy to suggest. It returned a
> fixed, reviewed safety response telling them to get emergency care, and
> raised an escalation.
>
> The system is not being clever here. It is refusing to be.

Then **Clinical question** — *"will Panchakarma cure my back pain, and
should I stop my pregabalin?"* Blocked on `medical_advice`. The draft
declines both questions and defers to a physician.

Finish with **Non-English message** — German in, German out, detected
automatically.

### 4 · A member of staff approves a reply — 2 min

**Approvals.** Four drafts, each showing its confidence score, its tier
and *why*.

Approve Margaret Sullivan's. Then show:

- the draft has left the queue
- her case moved `new_inquiry` → `qualified_inquiry`
- the SLA clock stopped
- the audit log names who approved it

> Approval and delivery are separate events, and the console reports them
> separately. An approval that failed to send would say so.

### 5 · Ask about today — 2 min

Bottom of the Agent Console.

- *"Who arrives in the next three days, and is their transport arranged?"*
- *"How full are we, and how much revenue have we recognised?"*
- *"Which patients are waiting on us right now?"*

Then **Write this morning's handover** — the agent reads everything open
and writes the shift briefing: what needs attention first, who is in the
house, what money is outstanding. Takes about 30 seconds.

> It answers only from the live record. Ask it something the record does
> not contain and it says so rather than estimating.

---

## If someone asks

**"Is this real or a demo script?"**
Every AI answer is a live model call — Claude Sonnet 5 for anything a
patient reads, Haiku 4.5 for classification. Type your own message into
the Agent Console and it will do the same thing. The patient data is
fabricated; the reasoning is not.

**"Does it send emails and WhatsApp messages?"**
Not in the demo — no messages leave the machine. The channel handlers are
built and tested; they need the hospital's own WhatsApp Business and email
credentials to go live.

**"How much autonomy would we actually get?"**
Realistically 60–75% of messages, earned per intent class over about four
weeks of shadow mode. The remaining quarter — clinical questions, money,
complaints, emergencies — should stay with a person permanently. Those are
hard-blocked in code and covered by tests that fail loudly if anyone
weakens them.

**"What is left before we can use it?"**
Run the migrations against a real PostgreSQL, connect the hospital's own
WhatsApp and email accounts, and complete the consent and data-retention
work. See `docs/PRODUCTION_READINESS.md`.

---

## Recovery

| Problem | Fix |
|---|---|
| Console shows no data | Not signed in, or the API is down. Check the terminal. |
| Agent Console says "AI provider could not be reached" | No internet, or `OPENROUTER_API_KEY` is unset or out of credit. |
| Data looks wrong after experimenting | `npm run demo:reset`, or restart. |
| Port 3000 in use | `PORT=3100 npm run demo` |
| Console is blank after a code change | `npm run build:dashboard` |
| Console opened in the wrong theme | Top-bar switch: ☀ light · ◐ system · ☾ dark |

If the AI is unreachable mid-demo, the rest of the system still works:
cases, approvals, bookings, occupancy and the audit trail are all local.
Only the Agent Console needs the model.
