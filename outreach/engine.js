/**
 * AyuIQ — Outreach engine
 *
 * The behaviour of the outreach agent, independent of where contacts are
 * stored or how a note is delivered. Storage (`repo`), delivery (`sender`),
 * the clock and randomness are passed in, so the same code runs against
 * PostgreSQL, against the in-memory demo, and under test.
 *
 * One daily round (`runCycle`):
 *   1. enrol patients discharged since the last round into after-care
 *   2. find everyone whose next note is due
 *   3. hold anyone it is the wrong time of day for, or who cannot be
 *      reached on any channel they agreed to
 *   4. cut the list to the day's limits, after-care first
 *   5. write each note in the house voice and either queue it for a
 *      person to approve (review mode) or send it (auto mode)
 *
 * When someone replies (`recordReply`), the sequence stops for them, the
 * reply is read, what they told us is kept, their likelihood is rescored,
 * and it is routed: to the doctors, to admissions as a case, or — for
 * "stop" — nowhere, ever again.
 */

'use strict';

const cadence = require('./cadence');
const pacing = require('./pacing');
const { composeMessage } = require('./compose');
const { analyseReply } = require('./reply_analysis');
const { scoreLikelihood } = require('./likelihood');
const { prepareContacts, identifierHashes, normaliseEmail, normalisePhone } = require('./contacts');

const SNOOZE_DAYS = 90;
const HOUSE_ZONE = 'Asia/Kolkata';

// Stages in which a reply means "the sequence has done its job".
const LISTENING = new Set(['queued', 'active', 'held', 'snoozed', 'completed', 'paused', 'skipped']);
// Stages in which a queued note may still go out.
const SENDABLE = new Set(['queued', 'active', 'held', 'snoozed']);

// How a reply is put in front of the doctors. After-care replies always go
// to them — it is their patient — but only a health concern jumps the queue.
const DOCTOR_ALERTS = {
  emergency:        { type: 'outreach_emergency', priority: 'URGENT', title: '🚨 Possible emergency', note: 'Doctors alerted as urgent.' },
  clinical_concern: { type: 'outreach_clinical',  priority: 'HIGH',   title: '🩺 Health concern',     note: 'Doctors alerted.' },
  medicine_request: { type: 'outreach_medicine',  priority: 'NORMAL', title: '💊 Medicines',          note: 'Sent to their vaidya.' },
  default:          { type: 'outreach_aftercare', priority: 'NORMAL', title: '💬 After-care reply',   note: 'Shared with the doctors.' },
};

/** Midnight today in the village's own time, as an instant. */
function startOfHouseDay(now) {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: HOUSE_ZONE }).format(now);
  return new Date(`${day}T00:00:00+05:30`);
}

function createEngine({
  repo,
  sender,
  now = () => new Date(),
  random = Math.random,
  whatsappTemplateReady = () => false,
}) {
  // ── Import ────────────────────────────────────────────────

  async function importContacts(rows, { source_kind, source, actor = 'Staff' } = {}) {
    const { contacts, invalid } = prepareContacts(rows, { source_kind, source });
    const summary = { created: 0, already_known: 0, opted_out_before: 0, in_conversation: 0, invalid };
    const at = now();

    for (const candidate of contacts) {
      if (await repo.isSuppressed(candidate.identifier_hashes)) { summary.opted_out_before += 1; continue; }
      if (await repo.findContactByHashes(candidate.identifier_hashes)) { summary.already_known += 1; continue; }

      const inConversation = await repo.hasOpenConversation(candidate);
      await repo.insertContact({
        ...candidate,
        track: 'prospect',
        stage: inConversation ? 'skipped' : 'queued',
        hold_reason: inConversation ? 'Already in conversation with the team' : null,
        step_index: 0,
        touches: 0,
        next_due_at: inConversation ? null : at.toISOString(),
        ...likelihoodFields(scoreLikelihood({ ...candidate, track: 'prospect' })),
        details: {},
      });
      summary[inConversation ? 'in_conversation' : 'created'] += 1;
    }

    await repo.audit({
      action_type: 'outreach_import', actor, actor_type: 'STAFF',
      details: `${summary.created} added, ${summary.already_known} already known, ${summary.opted_out_before} previously opted out, ${invalid.length} unusable`,
    });
    return summary;
  }

  // ── After-care enrolment ──────────────────────────────────

  async function enrolDischarged() {
    const patients = await repo.listDischargedToEnrol();
    let enrolled = 0;
    for (const p of patients) {
      const email = normaliseEmail(p.email);
      const phone = normalisePhone(p.phone);
      const hashes = identifierHashes({ email, phone });
      if (!hashes.length || await repo.isSuppressed(hashes)) continue;

      const dischargedOn = p.discharged_on || now().toISOString().slice(0, 10);
      const entry = cadence.afterCareEntry(dischargedOn, now());
      if (!entry) continue;
      const contact = {
        track: 'post_discharge', source_kind: 'past_patient', source: 'Discharged from vaidyagrama',
        name: p.name, email, phone, country: p.country || null, city: p.city || null,
        // A patient who stayed with us has a relationship with the house;
        // WhatsApp is how most of them stay in touch during the stay.
        whatsapp_opt_in: Boolean(phone && p.whatsapp_opt_in !== false),
        patient_id: p.patient_id, case_id: p.case_id, vaidya_name: p.vaidya_name || null,
        discharged_on: dischargedOn, anchor_at: new Date(dischargedOn).toISOString(),
        condition_hint: p.condition || null,
        stage: 'queued', step_index: entry.index, touches: 0,
        next_due_at: entry.due.toISOString(),
        identifier_hashes: hashes, details: {},
      };
      await repo.insertContact({ ...contact, ...likelihoodFields(scoreLikelihood(contact)) });
      enrolled += 1;
    }
    return enrolled;
  }

  // ── The daily round ───────────────────────────────────────

  /**
   * One round. Serialised: two server instances, or two quick clicks on
   * "Run today's round", must not each queue the same person's note.
   */
  async function runCycle(options = {}) {
    const result = await repo.withCycleLock(() => runCycleUnlocked(options));
    return result || { busy: true };
  }

  async function runCycleUnlocked({ actor = 'Outreach agent' } = {}) {
    const at = now();
    const enrolled = await enrolDischarged();
    const settings = await repo.getSettings();
    const summary = { enrolled, queued_for_review: 0, sent: 0, failed: 0, held: 0, waiting_for_daytime: 0, deferred: {}, paused: !settings.enabled };
    if (!settings.enabled) return summary;

    const { candidates, held, outsideWindow } = await triage(await repo.listDueContacts(at), settings, at);
    summary.held = held;
    summary.waiting_for_daytime = outsideWindow;

    const used = await repo.countUsedToday(startOfHouseDay(at).toISOString());
    const { selected, deferred } = pacing.selectBatch(candidates, used, settings);
    deferred.forEach((d) => { summary.deferred[d.reason] = (summary.deferred[d.reason] || 0) + 1; });

    for (const { contact, channel, step, isFirstTouch } of selected) {
      const note = composeMessage(contact, step.key);
      const message = await repo.insertMessage({
        contact_id: contact.id, direction: 'out', channel, step_key: step.key, step_label: step.label,
        is_first_touch: isFirstTouch, subject: note.subject, body: note.body,
        status: settings.mode === 'review' ? 'pending_review' : 'sending',
        created_at: at.toISOString(),
      });
      if (settings.mode === 'review') { summary.queued_for_review += 1; continue; }
      const outcome = await deliver(message, contact, { actor });
      summary[outcome.ok ? 'sent' : 'failed'] += 1;
    }

    if (selected.length || enrolled) {
      await repo.audit({
        action_type: 'outreach_round', actor, actor_type: 'AI',
        details: `${summary.queued_for_review} waiting for review, ${summary.sent} sent, ${enrolled} newly in after-care`,
      });
    }
    return summary;
  }

  /** Splits due contacts into sendable candidates and those that must wait. */
  async function triage(due, settings, at) {
    const candidates = [];
    let held = 0;
    let outsideWindow = 0;

    for (const contact of due) {
      const step = cadence.currentStep(contact);
      if (!step) {
        await repo.updateContact(contact.id, { stage: 'completed', next_due_at: null });
        continue;
      }
      if (contact.track === 'prospect' && contact.touches === 0 && await repo.hasOpenConversation(contact)) {
        await repo.updateContact(contact.id, { stage: 'skipped', next_due_at: null, hold_reason: 'Already in conversation with the team' });
        continue;
      }
      if (!cadence.isWithinWindow(at, contact, settings)) { outsideWindow += 1; continue; }

      const route = pacing.chooseChannel(contact, { whatsappTemplateReady: whatsappTemplateReady(), now: at });
      if (!route.channel) {
        // Held, not dropped: held contacts are looked at again every round,
        // so adding a WhatsApp template or an email releases them. A
        // snoozed contact keeps its stage so its check-back is not lost.
        await repo.updateContact(contact.id, {
          stage: contact.stage === 'snoozed' ? 'snoozed' : 'held', hold_reason: route.reason,
        });
        held += 1;
        continue;
      }
      const isFirstTouch = contact.track === 'prospect' && (contact.touches || 0) === 0;
      candidates.push({ contact, channel: route.channel, step, isFirstTouch });
    }
    return { candidates, held, outsideWindow };
  }

  // ── Delivery and its consequences ─────────────────────────

  async function deliver(message, contact, { actor }) {
    const result = await sender.send({
      channel: message.channel, contact, subject: message.subject, body: message.body,
    });
    const at = now();

    if (result.status === 'failed') {
      await repo.updateMessage(message.id, { status: 'failed', error: result.error || 'Delivery failed' });
      // Try again tomorrow rather than hammering a broken address.
      await repo.updateContact(contact.id, {
        hold_reason: `Last attempt failed: ${result.error || 'unknown error'}`,
        next_due_at: new Date(at.getTime() + cadence.DAY_MS).toISOString(),
      });
      return { ok: false, error: result.error };
    }

    await repo.updateMessage(message.id, {
      status: result.status, sent_at: at.toISOString(),
      provider_message_id: result.provider_message_id || null, reviewed_by: actor,
    });
    await advance(contact, at, { touched: true });
    return { ok: true, status: result.status };
  }

  /** Moves a contact past the step just sent (or skipped). */
  async function advance(contact, at, { touched }) {
    const settings = await repo.getSettings();
    const patch = { hold_reason: null };
    if (touched) {
      patch.touches = (contact.touches || 0) + 1;
      patch.last_contacted_at = at.toISOString();
    }
    const anchored = { ...contact, anchor_at: contact.anchor_at || at.toISOString() };
    patch.anchor_at = anchored.anchor_at;

    if (contact.stage === 'snoozed' || cadence.isLastStep(contact)) {
      Object.assign(patch, { stage: 'completed', next_due_at: null });
    } else {
      const next = cadence.scheduleNext(anchored, settings, at, random);
      Object.assign(patch, {
        stage: 'active',
        step_index: (contact.step_index || 0) + 1,
        next_due_at: next ? next.toISOString() : null,
      });
    }
    const updated = { ...contact, ...patch };
    return repo.updateContact(contact.id, { ...patch, ...likelihoodFields(scoreLikelihood(updated)) });
  }

  async function approveMessage(id, { body, actor = 'Staff' } = {}) {
    // Claimed atomically: two coordinators pressing Send on the same note,
    // or one double-click, must send it once.
    const message = await repo.claimMessage(id, 'sending');
    if (!message) return { error: 'This note is no longer waiting for review.', status: 409 };
    const contact = await repo.getContact(message.contact_id);
    if (!contact || !SENDABLE.has(contact.stage)) {
      await repo.updateMessage(id, { status: 'skipped', error: 'Contact is no longer in the sequence' });
      return { error: 'This person is no longer in the sequence — the note was withdrawn.', status: 409 };
    }

    const finalBody = typeof body === 'string' && body.trim() ? body.trim() : message.body;
    if (finalBody !== message.body) await repo.updateMessage(id, { body: finalBody });

    const outcome = await deliver({ ...message, body: finalBody }, contact, { actor });
    await repo.audit({
      action_type: 'outreach_note_sent', actor, actor_type: 'STAFF', case_id: contact.case_id || null,
      patient: contact.name, details: `${message.step_label} by ${message.channel}${finalBody !== message.body ? ' (edited)' : ''}${outcome.ok ? '' : ' — failed'}`,
    });
    // The provider's own error text stays in the log and on the contact's
    // record; it can name accounts and numbers, so it is not echoed back.
    return outcome.ok
      ? { ok: true, status: outcome.status }
      : { error: 'The note could not be delivered. It will be tried again tomorrow — the reason is on their record.', status: 502 };
  }

  async function skipMessage(id, { actor = 'Staff' } = {}) {
    const message = await repo.claimMessage(id, 'skipped');
    if (!message) return { error: 'This note is no longer waiting for review.', status: 409 };
    await repo.updateMessage(id, { reviewed_by: actor });
    const contact = await repo.getContact(message.contact_id);
    if (contact) await advance(contact, now(), { touched: false });
    return { ok: true };
  }

  // ── Replies ───────────────────────────────────────────────

  async function recordReply(contactId, text, { channel = null, case_id = null, actor = 'Staff' } = {}) {
    const contact = await repo.getContact(contactId);
    if (!contact) return { error: 'Contact not found', status: 404 };
    const body = String(text || '').trim();
    if (!body) return { error: 'The reply is empty.', status: 400 };

    const at = now();
    const analysis = analyseReply(body, { track: contact.track });
    await repo.insertMessage({
      contact_id: contact.id, direction: 'in', channel, body: body.slice(0, 5000),
      status: 'received', analysis: summariseAnalysis(analysis), sent_at: at.toISOString(), created_at: at.toISOString(),
    });
    // A note queued before they wrote must not go out after it.
    const withdrawn = await repo.withdrawPending(contact.id, 'They replied before this was sent');

    const details = { ...(contact.details || {}), ...analysis.details };
    const base = {
      last_reply_at: at.toISOString(), last_reply_category: analysis.category,
      last_reply_label: analysis.label, details, hold_reason: null,
    };
    const routed = await route(contact, analysis, body, { case_id, at });
    const patch = { ...base, ...routed.patch };
    let updated = await repo.updateContact(contact.id, {
      ...patch, ...likelihoodFields(scoreLikelihood({ ...contact, ...patch }, analysis)),
    });
    // A routine after-care reply answered the note that was waiting, so
    // the patient moves on to their next check-in rather than stalling.
    if (routed.continues && withdrawn > 0) updated = await advance(updated, at, { touched: false });

    await repo.audit({
      action_type: 'outreach_reply', actor, actor_type: actor === 'Outreach agent' ? 'AI' : 'STAFF',
      case_id: routed.case_id || contact.case_id || null, patient: contact.name,
      details: `${analysis.label}. ${routed.notes.join(' ')}`.trim(),
    });
    return { contact: updated, analysis, routed: routed.notes, case_id: routed.case_id || null };
  }

  /** Where a reply goes. Returns the contact patch and what was done. */
  async function route(contact, analysis, text, { case_id, at }) {
    const notes = [];
    const excerpt = text.length > 220 ? `${text.slice(0, 220)}…` : text;

    if (analysis.stop_contact) {
      await repo.suppress(contact.identifier_hashes || [], analysis.category);
      notes.push('Will never be written to again.');
      return { patch: { stage: 'opted_out', opted_out_at: at.toISOString(), next_due_at: null }, notes };
    }

    const isAfterCare = contact.track === 'post_discharge';

    // "Doing well, thank you" from a patient at home is for their doctor
    // to read, not for admissions to answer — and it is no reason to stop
    // the check-ins that come later.
    if (isAfterCare && analysis.category === 'positive') {
      await repo.notify({
        recipient_role: 'medical', ...doctorAlert(DOCTOR_ALERTS.default, contact, analysis, excerpt),
        case_id: contact.case_id || null,
      });
      notes.push(DOCTOR_ALERTS.default.note, 'Their after-care check-ins continue as planned.');
      return { patch: {}, notes, continues: true };
    }

    const handOff = await repo.handOff(contact, {
      text, analysis, case_id,
      priority: ['emergency', 'clinical_concern', 'wants_consultation', 'ready_to_book'].includes(analysis.category) ? 'HIGH' : 'MEDIUM',
    });
    notes.push('Filed as a case for the team to answer.');

    if (analysis.needs_doctor || isAfterCare) {
      const alert = DOCTOR_ALERTS[analysis.category] || DOCTOR_ALERTS.default;
      await repo.notify({
        recipient_role: 'medical', ...doctorAlert(alert, contact, analysis, excerpt), case_id: handOff.case_id,
      });
      notes.push(alert.note);
    }

    if (['wants_consultation', 'ready_to_book', 'question', 'emergency'].includes(analysis.category)) {
      await repo.notify({
        recipient_role: 'admissions',
        notification_type: 'outreach_lead',
        priority: analysis.category === 'question' ? 'NORMAL' : 'HIGH',
        title: `${analysis.category === 'wants_consultation' ? '🩺 Wants an online consultation' : analysis.category === 'ready_to_book' ? '🌿 Planning to come' : '💬 Has questions'} — ${contact.name || 'contact'}`,
        body: `Replied to outreach. "${excerpt}"`,
        case_id: handOff.case_id,
      });
      notes.push('Admissions notified.');
    }

    // The reply's case is kept apart from `case_id`: for an after-care
    // patient that is the discharged stay, which enrolment checks to know
    // they are already enrolled. Overwriting it re-enrolled them.
    const caseLink = { reply_case_id: handOff.case_id, ...(isAfterCare ? {} : { case_id: handOff.case_id }) };

    if (analysis.category === 'not_now' && !isAfterCare) {
      const wake = cadence.nextOpenSlot(new Date(at.getTime() + SNOOZE_DAYS * cadence.DAY_MS), contact, await repo.getSettings(), random);
      notes.push(`Will check back around ${wake ? wake.toISOString().slice(0, 10) : 'later'}.`);
      return { patch: { stage: 'snoozed', next_due_at: wake ? wake.toISOString() : null, ...caseLink }, notes, case_id: handOff.case_id };
    }
    return { patch: { stage: 'handed_off', next_due_at: null, ...caseLink }, notes, case_id: handOff.case_id };
  }

  function doctorAlert(alert, contact, analysis, excerpt) {
    return {
      notification_type: alert.type,
      priority: alert.priority,
      title: `${alert.title} — ${contact.name || 'patient'}`,
      body: `${contact.vaidya_name ? `For ${contact.vaidya_name}. ` : ''}${analysis.label}. In their words: "${excerpt}"`,
    };
  }

  /**
   * Called for every inbound message on a live channel. Returns null when
   * the sender is not an outreach contact. `suppress_reply` tells the
   * channel not to draft an answer to a "stop".
   */
  async function onInbound({ email, phone, text, channel, case_id }) {
    const hashes = identifierHashes({ email: normaliseEmail(email), phone: normalisePhone(phone) });
    if (!hashes.length) return null;
    const contact = await repo.findContactByHashes(hashes);
    if (!contact || contact.stage === 'opted_out') return null;

    if (LISTENING.has(contact.stage)) {
      const result = await recordReply(contact.id, text, { channel, case_id, actor: 'Outreach agent' });
      return { contact_id: contact.id, suppress_reply: Boolean(result.analysis?.stop_contact), analysis: result.analysis };
    }

    // Already in conversation: only an explicit "stop" concerns us here.
    const analysis = analyseReply(text, { track: contact.track });
    if (analysis.category === 'opt_out') {
      await optOut(contact.id, { reason: 'opt_out', actor: 'Outreach agent' });
      return { contact_id: contact.id, suppress_reply: true, analysis };
    }
    return { contact_id: contact.id, suppress_reply: false, analysis: null };
  }

  // ── Staff controls ────────────────────────────────────────

  async function optOut(contactId, { reason = 'staff', actor = 'Staff' } = {}) {
    const contact = await repo.getContact(contactId);
    if (!contact) return { error: 'Contact not found', status: 404 };
    await repo.suppress(contact.identifier_hashes || [], reason);
    await repo.withdrawPending(contact.id, 'Opted out');
    await repo.updateContact(contact.id, {
      stage: 'opted_out', opted_out_at: now().toISOString(), next_due_at: null,
      likelihood: 0, likelihood_band: 'unlikely', likelihood_label: 'Unlikely for now', likelihood_reasons: ['Asked us not to write'],
    });
    await repo.audit({ action_type: 'outreach_opt_out', actor, actor_type: actor === 'Staff' ? 'STAFF' : 'SYSTEM', patient: contact.name, details: reason });
    return { ok: true };
  }

  async function pause(contactId) {
    const contact = await repo.getContact(contactId);
    if (!contact) return { error: 'Contact not found', status: 404 };
    if (contact.stage === 'opted_out') return { error: 'This person opted out.', status: 409 };
    await repo.withdrawPending(contact.id, 'Paused by staff');
    await repo.updateContact(contact.id, { stage: 'paused', hold_reason: 'Paused by staff' });
    return { ok: true };
  }

  async function resume(contactId) {
    const contact = await repo.getContact(contactId);
    if (!contact) return { error: 'Contact not found', status: 404 };
    if (!['paused', 'held', 'skipped'].includes(contact.stage)) return { error: 'Only paused or held contacts can be resumed.', status: 409 };
    if (await repo.isSuppressed(contact.identifier_hashes || [])) return { error: 'This person opted out.', status: 409 };
    await repo.updateContact(contact.id, {
      stage: (contact.touches || 0) > 0 ? 'active' : 'queued', hold_reason: null, next_due_at: now().toISOString(),
    });
    return { ok: true };
  }

  async function overview() {
    const at = now();
    const settings = await repo.getSettings();
    const used = await repo.countUsedToday(startOfHouseDay(at).toISOString());
    const counts = await repo.countByStage();
    return {
      settings,
      today: { ...used, limits: {
        total: settings.daily_total_limit, first_touch: settings.daily_new_limit, whatsapp: settings.whatsapp_daily_limit,
      } },
      counts,
      channels: { email: sender.ready('email'), whatsapp: sender.ready('whatsapp'), whatsapp_template: whatsappTemplateReady() },
    };
  }

  return {
    importContacts, enrolDischarged, runCycle, approveMessage, skipMessage,
    recordReply, onInbound, optOut, pause, resume, overview,
  };
}

function likelihoodFields(l) {
  return { likelihood: l.score, likelihood_band: l.band, likelihood_label: l.label, likelihood_reasons: l.reasons };
}

function summariseAnalysis(a) {
  return { category: a.category, label: a.label, needs_doctor: a.needs_doctor, urgency: a.urgency, signals: a.signals, details: a.details };
}

module.exports = { createEngine, startOfHouseDay };
