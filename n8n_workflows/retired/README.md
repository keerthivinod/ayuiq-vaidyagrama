# Retired n8n Workflows

> **ACTION REQUIRED:** these three workflows must be **deactivated in the running
> n8n instance**. Moving the JSON files here does not stop a workflow that is
> already deployed and listening.

## Why they were retired

All three wrote to the production patient database by interpolating values
directly into SQL strings. For example, from `02_approval_send.json`:

```sql
UPDATE draft_replies
SET status = 'SENT', approved_by = '{{ $json.body.staff_id || 'staff' }}'
WHERE id = '{{ $json.body.draft_id }}'
```

`staff_id` and `draft_id` come straight from the webhook request body. Anyone
who could reach that webhook could execute arbitrary SQL against the patient
database — read every record, alter clinical notes, or drop tables. Nine such
nodes existed across the three workflows.

Beyond the injection risk, each workflow duplicated logic that now lives in
the API, and the two copies had already diverged.

## What replaced each one

### `01_inbound_agent.json` → `channels/whatsapp.js`

Ran a *second* OpenAI agent with its own Postgres chat memory, entirely
separate from the application's AI engine. Every WhatsApp conversation
therefore bypassed:

- RAG grounding against the hospital knowledge base
- patient identity resolution and long-term memory
- sentiment and language detection
- the confidence scorer and its clinical hard-blocks
  (`medical_advice`, `emergency`, `payment_confirmation` never auto-send)
- autonomy tiering — auto_send / suggest / escalate
- the learning loop that improves drafts from staff edits

WhatsApp now enters through `channels/whatsapp.js` → `channels/index.js`, the
same path as SMS, Instagram and voice. One inbound path, one set of guardrails.

### `02_approval_send.json` → `POST /api/v1/drafts/:id/approve`

A parallel approval endpoint. The API endpoint of the same name updated the
draft record but never actually sent anything, so which of the two the
dashboard called determined whether the patient received a reply at all.

The API endpoint now performs delivery itself, through the same path as
autonomous sends, and marks the SLA satisfied only once the message has
actually left.

### `03_scheduled_ops.json` → `startScheduledTasks()` in `server.js`

Duplicated the scheduler that already runs every 30 minutes:

| Workflow node | Replacement |
|---|---|
| Find SLA Breaches / Mark SLA Breached / Create SLA Notifications | `notifications.checkSLABreaches()` |
| Find Tomorrow's Arrivals / Notify Reception & Medical | `notifications.checkUpcomingArrivals()` |
| Find Post-Discharge Follow-ups / Schedule Welfare Check | `notifications.schedulePostDischargeFollowups()` |
| Find Silent Patients / Notify Admissions | `notifications.checkSilentPatients()` — **ported from this workflow** |

The silent-patient check existed only in n8n. It has been reimplemented with
bound parameters and a 7-day suppression window so a patient who is simply
thinking things over is not chased daily.

## How to deactivate them in n8n

1. Open the n8n editor.
2. For each of **01 — AyuIQ Inbound Agent**, **02 — AyuIQ Approval Bridge**
   and **03 — AyuIQ Scheduled Ops**, toggle **Active** off.
3. Delete the Postgres credential these workflows used, or restrict it to a
   read-only role. Until that credential is revoked, any restored copy of
   these workflows regains write access to patient data.
4. In Meta's WhatsApp configuration, confirm the webhook URL points at
   `https://<your-host>/api/v1/webhook/whatsapp` and **not** at the n8n
   webhook.
5. Set `WHATSAPP_APP_SECRET` so inbound webhook signatures are verified.
   In production the server now refuses to start without it when WhatsApp
   is enabled.

## Is n8n still needed?

Not for anything above. If you keep using it for other automations, it should
talk to the **authenticated REST API** rather than connecting to PostgreSQL
directly, so that validation, permission checks, tenant scoping and audit
logging all still apply.

These files are kept for reference only. Do not redeploy them.
