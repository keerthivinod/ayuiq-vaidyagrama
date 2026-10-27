# Outreach & After-care

An agent that writes to people the team would otherwise have to chase by hand, at the pace a person on the team would keep. It runs two tracks:

| Track | Who | Notes |
|---|---|---|
| **Prospect** | Contacts you import: past enquirers, event contacts, referrals, former patients | Day 0 first note → day 4 gentle follow-up → day 11 something useful → day 25 last note, door left open. Then silence. |
| **After-care** | Patients discharged from vaidyagrama (enrolled automatically) | Day 3 welfare check → day 14 routine & medicines → day 45 how are you now → day 180 planning a return stay. |

**The moment anyone replies, their sequence stops.** The reply is read and routed:

| Reply | What happens |
|---|---|
| "stop", "not interested", "remove me", unsubscribe link | Never written to again — including if the same email/phone is imported later |
| Possible emergency (chest pain, can't breathe, …) | **Urgent** notification to the medical team, plus admissions |
| Health concern (pain is back, rash, fever, stopped medicines, …) | **High-priority** notification to the medical team, naming the patient's vaidya |
| Asking for more medicines | Notification to the medical team for the vaidya |
| Any other after-care reply ("doing well, thank you") | Shared with the medical team (normal priority) — it is their patient |
| Wants to speak with a vaidya / online consultation | Case filed for admissions (high priority), admissions notified |
| Talking about dates, booking, visa, advance | Case filed for admissions (high priority), admissions notified |
| Questions | Case filed for admissions, admissions notified |
| "Not now / next year" | Case filed; checked back on once, about 90 days later |

The case is filed in **Cases**. A reply that arrives on WhatsApp also goes through the agent's normal drafting path, with its grounding, clinical hard-blocks and approval queue. A "stop" never gets a drafted answer. A reply staff paste in by hand, from a phone call or a personal inbox, is filed in the case for the team to answer.

Email replies are recorded by hand for now, because the system has no inbound mailbox connected yet. Every detail the person mentioned is kept on their record: health condition, timing, duration, who is coming with them. Each prospect gets a **likelihood to come** score, with the reasons that produced it.

## How it stays out of the spam folder

- **Hard daily limits:** 25 notes a day in all, 10 first notes to new people, 10 WhatsApp. Anyone over the limit waits for tomorrow.
- **Their daytime, not ours:** 10:00–18:00 in the recipient's own timezone, Monday–Saturday, with a few minutes of jitter so notes do not all leave on the hour.
- **Never two notes to one person within 3 days.**
- **Review mode by default:** every note waits in *Waiting for you* until a person presses **Send**. Switch to automatic under *Pace & limits* once the team trusts it.
- **Every email** carries a one-click unsubscribe link and `List-Unsubscribe` headers (required by Gmail and Yahoo for bulk senders).
- **WhatsApp only to people who agreed to it**, and only through an approved template for a first message (Meta's rule — see below).

All limits and hours are adjustable under **Outreach → Pace & limits**. Only hospital admins can change them.

## Turning it on in production

1. **Run the migration:** `npm run migrate` applies `migrations/015_outreach.sql`.
2. **Email** uses the hospital's existing mail settings (`SMTP_*` or Gmail OAuth). Nothing new to configure.
3. **Set `OUTREACH_IDENTIFIER_KEY` once, before the first import, and never change it.**
   - Opt-outs are stored as keyed hashes of the email and phone, so the suppression list cannot be reversed into a contact list.
   - A new key would silently release everyone who asked us to stop.
   - Generate one with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` and keep it with your other secrets.
4. **Unsubscribe links** are signed with `JWT_SECRET`. To rotate them independently, set `OUTREACH_UNSUBSCRIBE_SECRET`. If you change either, older links stop working.
   - Opening the link only shows a "Stop these notes?" button. Mail scanners open every link in an email, and would otherwise unsubscribe real patients.
   - The button, and the mail provider's own one-click unsubscribe, perform the opt-out.
5. **`APP_URL`** must be the public address of the server, since the unsubscribe link in every email points at it.
6. **WhatsApp:** get a template approved in Meta Business Manager, then set:
   ```
   WHATSAPP_OUTREACH_TEMPLATE=vaidyagrama_checkin     # the template's name
   WHATSAPP_OUTREACH_TEMPLATE_LANG=en                 # optional, default en
   ```
   The template takes one parameter, the person's first name. A suggested text to submit (category: *Utility* for after-care; *Marketing* for prospects):
   > Dear {{1}} ji, Namaskar! This is vaidyagrama, writing to ask how you are keeping. Reply to this message whenever you wish & we shall be happy to help. Reply STOP if you would rather we did not write.

   Without a template, WhatsApp is used only within 24 hours of the person writing to us. Everyone else is written to by email, or held with a reason shown on screen.

The round runs every 30 minutes with the existing scheduler. The limits and each person's sending window decide whether anything actually goes out.

## Importing a list

**Outreach → Add contacts.** Paste from a spreadsheet or choose a CSV. The first line names the columns; order and capitalisation do not matter.

```
name,email,phone,country,condition,source,whatsapp_opt_in
Margaret Ellis,margaret@example.co.uk,+44 7700 900123,United Kingdom,Psoriasis,,no
Lakshmi Iyer,,98450 12345,India,Back pain,Chennai talk,yes
```

- Every row needs an **email or phone**. A bare 10-digit number is treated as Indian.
- `whatsapp_opt_in` must be `yes` for that person to be messaged on WhatsApp. Anyone else gets email only.
- You choose how the list knows us — enquired before, stayed with us, event, referral. This is recorded per person as the reason we may write to them, and it shapes the first note.
- You must tick the confirmation that everyone on the list has been in touch with vaidyagrama or agreed to hear from us. **Do not import purchased or scraped lists.** That is unlawful under GDPR and India's DPDP Act, and it is the fastest way to get the hospital's email domain and WhatsApp number blocked.

People already on the list, already talking to the team, or who opted out before are skipped. Rows that cannot be used are listed with the reason.

## What the notes say

The wording is in `outreach/compose.js`, written in the house voice from `house/voice.js`. It is fixed text, not generated, because these go to strangers and to patients recovering at home. **Please have the medical director read the after-care notes once before switching on.** They contain no prices, outcomes or clinical claims, and a test enforces that (`tests/outreach_rules.test.js`).

## Where the code is

| | |
|---|---|
| `outreach/cadence.js` | The two tracks, sending windows, scheduling |
| `outreach/pacing.js` | Daily limits, channel & consent choice, settings |
| `outreach/compose.js` | The notes |
| `outreach/reply_analysis.js` | Reading replies — opt-out, emergency, clinical, leads |
| `outreach/likelihood.js` | Likelihood-to-come score and its reasons |
| `outreach/engine.js` | The round, approvals, replies and routing |
| `outreach/repo_sql.js` / `repo_demo.js` | PostgreSQL and demo storage |
| `routes/outreach.js` | API, including the public unsubscribe link |
| `dashboard/src/outreach*.ts` | The console screen |

The old seven-day discharge job in `notifications.js` only reminded admissions that a welfare email "should be sent". After-care replaces it.
