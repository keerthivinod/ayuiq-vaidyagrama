/**
 * AyuIQ — Demo seed for outreach & after-care
 *
 * One person in every state the outreach screen can show, so a demo can
 * walk through all of it without first waiting a month:
 *
 *   notes waiting for approval, a lead talking about dates, someone who
 *   asked for a vaidya, a "not this year", a "please stop", a contact the
 *   agent cannot reach without consent, a sequence that ran out quietly,
 *   and patients at home — one doing well, one whose reply needs a doctor.
 *
 * Keiko Yamamoto (case C011, discharged a week ago) is deliberately NOT
 * here: pressing "Run today's round" enrols her into after-care live,
 * which is the clearest way to show the discharge hand-over working.
 *
 * Every note body is produced by outreach/compose.js, so the demo shows
 * exactly the words a real patient would receive.
 */

'use strict';

const { composeMessage } = require('../outreach/compose');
const { scoreLikelihood } = require('../outreach/likelihood');
const { analyseReply } = require('../outreach/reply_analysis');
const { identifierHashes } = require('../outreach/contacts');
const { stepsFor } = require('../outreach/cadence');
const { DEFAULT_SETTINGS } = require('../outreach/pacing');

const DAY = 86400000;

function buildOutreachSeed(nowMs = Date.now()) {
  const at = (days) => new Date(nowMs + days * DAY).toISOString();
  const contacts = [];
  const messages = [];
  let messageSeq = 0;

  function sent(contact, stepIndex, daysAgo) {
    const step = stepsFor(contact.track)[stepIndex];
    const note = composeMessage(contact, step.key);
    messageSeq += 1;
    messages.push({
      id: `OM${String(messageSeq).padStart(3, '0')}`, contact_id: contact.id, direction: 'out',
      channel: contact.seed_channel, step_key: step.key, step_label: step.label,
      is_first_touch: contact.track === 'prospect' && stepIndex === 0,
      subject: note.subject, body: note.body, status: 'sent', analysis: null, error: null,
      reviewed_by: 'Priya Nair', created_at: at(-daysAgo), sent_at: at(-daysAgo),
    });
  }

  function pending(contact, stepIndex, hoursAgo) {
    const step = stepsFor(contact.track)[stepIndex];
    const note = composeMessage(contact, step.key);
    messageSeq += 1;
    messages.push({
      id: `OM${String(messageSeq).padStart(3, '0')}`, contact_id: contact.id, direction: 'out',
      channel: contact.seed_channel, step_key: step.key, step_label: step.label,
      is_first_touch: contact.track === 'prospect' && stepIndex === 0,
      subject: note.subject, body: note.body, status: 'pending_review', analysis: null, error: null,
      reviewed_by: null, created_at: new Date(nowMs - hoursAgo * 3600000).toISOString(), sent_at: null,
    });
  }

  function replied(contact, text, daysAgo) {
    const analysis = analyseReply(text, { track: contact.track });
    messageSeq += 1;
    messages.push({
      id: `OM${String(messageSeq).padStart(3, '0')}`, contact_id: contact.id, direction: 'in',
      channel: contact.seed_channel, step_key: null, step_label: null, is_first_touch: false,
      subject: null, body: text, status: 'received', error: null, reviewed_by: null,
      analysis: {
        category: analysis.category, label: analysis.label, needs_doctor: analysis.needs_doctor,
        urgency: analysis.urgency, signals: analysis.signals, details: analysis.details,
      },
      created_at: at(-daysAgo), sent_at: at(-daysAgo),
    });
    Object.assign(contact, {
      last_reply_at: at(-daysAgo), last_reply_category: analysis.category, last_reply_label: analysis.label,
      details: { ...contact.details, ...analysis.details },
    });
    return analysis;
  }

  function person(fields) {
    const contact = {
      tenant_id: 'default', track: 'prospect', city: null, timezone: null, condition_hint: null,
      source: null, whatsapp_opt_in: false, preferred_channel: null, notes: null,
      patient_id: null, case_id: null, reply_case_id: null, vaidya_name: null, discharged_on: null,
      stage: 'active', step_index: 0, touches: 0, anchor_at: null, next_due_at: null,
      last_contacted_at: null, last_reply_at: null, last_reply_category: null, last_reply_label: null,
      hold_reason: null, details: {}, opted_out_at: null, created_at: at(-30), updated_at: at(-1),
      seed_channel: 'email', ...fields,
    };
    contact.identifier_hashes = identifierHashes({ email: contact.email, phone: contact.phone });
    contacts.push(contact);
    return contact;
  }

  function finish(contact, latest = null) {
    const l = scoreLikelihood(contact, latest);
    Object.assign(contact, {
      likelihood: l.score, likelihood_band: l.band, likelihood_label: l.label, likelihood_reasons: l.reasons,
    });
    delete contact.seed_channel;
  }

  // ── Notes waiting for approval ─────────────────────────────
  const sophie = person({
    id: 'OC001', name: 'Sophie Laurent', email: 'sophie.laurent@example.fr', phone: '+33612345678',
    country: 'France', city: 'Lyon', source_kind: 'past_enquiry', source: 'Website enquiry, 2024',
    condition_hint: 'Migraine', anchor_at: at(-5), touches: 1, step_index: 1, last_contacted_at: at(-5),
  });
  sent(sophie, 0, 5);
  pending(sophie, 1, 2);
  finish(sophie);

  const daniel = person({
    id: 'OC002', name: 'Daniel Okafor', email: 'd.okafor@example.co.uk', country: 'United Kingdom',
    city: 'London', source_kind: 'event', source: 'the Ayurveda evening in London', stage: 'queued',
    next_due_at: at(0),
  });
  pending(daniel, 0, 1);
  finish(daniel);

  const hannah = person({
    id: 'OC004', name: 'Hannah Becker', email: 'hannah.becker@example.de', country: 'Germany',
    city: 'Munich', source_kind: 'referral', source: 'Dr. Weber', condition_hint: 'Rheumatoid arthritis',
    anchor_at: at(-11), touches: 2, step_index: 2, last_contacted_at: at(-7),
  });
  sent(hannah, 0, 11);
  sent(hannah, 1, 7);
  pending(hannah, 2, 3);
  finish(hannah);

  // ── Replies that went to the team ──────────────────────────
  const priya = person({
    id: 'OC003', name: 'Priya Raman', email: 'priya.raman@example.in', phone: '+919845012345',
    country: 'India', city: 'Bengaluru', source_kind: 'past_patient', source: 'Stayed with us, 2023',
    whatsapp_opt_in: true, seed_channel: 'whatsapp', stage: 'handed_off', anchor_at: at(-6), touches: 1,
    last_contacted_at: at(-6),
  });
  sent(priya, 0, 6);
  finish(priya, replied(priya, 'Namaskar! We are planning to come in January for 3 weeks with my mother. Could I speak with a vaidya first about her knee pain?', 4));

  const sarah = person({
    id: 'OC011', name: 'Sarah Johnson', email: 'sarah.j@example.au', country: 'Australia', city: 'Perth',
    source_kind: 'past_enquiry', source: 'Website enquiry, 2025', condition_hint: 'Burnout',
    stage: 'handed_off', anchor_at: at(-12), touches: 2, last_contacted_at: at(-8),
  });
  sent(sarah, 0, 12);
  sent(sarah, 1, 8);
  finish(sarah, replied(sarah, 'Thank you for writing again. We would like to come in February for 21 days. Which dates are available, and how much is the advance?', 1));

  const michael = person({
    id: 'OC005', name: 'Michael Chen', email: 'michael.chen@example.sg', country: 'Singapore',
    source_kind: 'past_enquiry', source: 'Website enquiry, 2024', stage: 'snoozed',
    anchor_at: at(-20), touches: 2, step_index: 1, last_contacted_at: at(-16), next_due_at: at(80),
  });
  sent(michael, 0, 20);
  sent(michael, 1, 16);
  finish(michael, replied(michael, 'Thanks — not this year, I am afraid. Maybe next year, after the monsoon.', 15));

  const laura = person({
    id: 'OC006', name: 'Laura Bianchi', email: 'laura.bianchi@example.it', country: 'Italy',
    source_kind: 'past_enquiry', stage: 'opted_out', anchor_at: at(-9), touches: 1,
    last_contacted_at: at(-9), opted_out_at: at(-8),
  });
  sent(laura, 0, 9);
  finish(laura, replied(laura, 'Please remove me from your list.', 8));

  // ── Waiting on something only staff can fix ────────────────
  const arjun = person({
    id: 'OC007', name: 'Arjun Mehta', phone: '+919900112233', email: null, country: 'India',
    source_kind: 'event', source: 'Coimbatore health fair', stage: 'held', next_due_at: at(-1),
    hold_reason: 'No email address, and they have not agreed to hear from us on WhatsApp.',
  });
  finish(arjun);

  const emily = person({
    id: 'OC008', name: 'Emily Carter', email: 'emily.carter@example.com', country: 'United States',
    source_kind: 'past_enquiry', stage: 'completed', anchor_at: at(-40), touches: 4, step_index: 3,
    last_contacted_at: at(-15),
  });
  [40, 36, 29, 15].forEach((daysAgo, i) => sent(emily, i, daysAgo));
  finish(emily);

  // ── Due now — the next round picks these up ────────────────
  [
    { id: 'OC009', name: 'Yuki Tanaka', email: 'yuki.tanaka@example.jp', country: 'Japan', source_kind: 'event', source: 'the Kyoto wellness fair' },
    { id: 'OC010', name: 'Rahul Nair', email: 'rahul.nair@example.ae', country: 'UAE', source_kind: 'past_enquiry', condition_hint: 'Back pain' },
    { id: 'OC013', name: 'Ana Costa', email: 'ana.costa@example.br', country: 'Brazil', source_kind: 'referral', source: 'A former guest' },
    { id: 'OC015', name: 'Thomas Muller', email: 't.muller@example.ch', country: 'Switzerland', source_kind: 'past_enquiry', condition_hint: 'Psoriasis' },
  ].forEach((fields) => finish(person({ ...fields, stage: 'queued', next_due_at: at(-0.1) })));

  // ── After-care ─────────────────────────────────────────────
  const maria = person({
    id: 'OC012', track: 'post_discharge', name: 'Maria Torres', email: 'm.torres@example.es',
    phone: '+34655501234', country: 'Spain', city: 'Madrid', source_kind: 'past_patient',
    source: 'Discharged from vaidyagrama', patient_id: 'P012', case_id: 'C012',
    vaidya_name: 'Vaidya Kiran Das', discharged_on: at(-33).slice(0, 10), anchor_at: at(-33),
    whatsapp_opt_in: true, seed_channel: 'whatsapp', stage: 'handed_off', touches: 2, step_index: 1,
    last_contacted_at: at(-19), condition_hint: 'Rasayana / rejuvenation',
  });
  sent(maria, 0, 30);
  sent(maria, 1, 19);
  finish(maria, replied(maria, 'Thank you for asking. I am sleeping much better. One question — the medicines will run out next week, can I get more?', 18));

  const anil = person({
    id: 'OC014', track: 'post_discharge', name: 'Anil Kumar', phone: '+919876501234',
    email: 'anil.kumar@example.in', country: 'India', city: 'Chennai', source_kind: 'past_patient',
    source: 'Discharged from vaidyagrama', vaidya_name: 'Vaidya Ravi Pillai',
    discharged_on: at(-6).slice(0, 10), anchor_at: at(-6), whatsapp_opt_in: true,
    seed_channel: 'whatsapp', stage: 'handed_off', touches: 1, last_contacted_at: at(-3),
    condition_hint: 'Lumbar spondylosis',
  });
  sent(anil, 0, 3);
  finish(anil, replied(anil, 'Namaskaram. The back pain has come back since yesterday and I am feeling weak.', 0.2));

  return {
    OUTREACH_CONTACTS: contacts,
    OUTREACH_MESSAGES: messages,
    OUTREACH_SUPPRESSIONS: laura.identifier_hashes.map((identifier_hash) => ({ identifier_hash, reason: 'opt_out', created_at: at(-8) })),
    OUTREACH_SETTINGS: { ...DEFAULT_SETTINGS },
  };
}

module.exports = { buildOutreachSeed };
