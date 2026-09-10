/**
 * AyuIQ — Demo-mode write handlers
 *
 * The behaviour behind every button when no database is attached.
 *
 * These are deliberately not stubs. A demo where "Approve & Send" returns
 * `{ success: true }` and leaves the draft in the queue teaches the viewer
 * that nothing works. Each handler here does what the PostgreSQL path
 * does — changes the record, advances the case, writes an audit line and
 * raises a notification — so the consequences show up on the other screens.
 *
 * Route handlers call these from their `if (!db)` branch; the SQL path is
 * untouched.
 */

'use strict';

const store = require('./store');

const nowIso = () => new Date().toISOString();

/** Case status progression once a reply actually goes out. */
const STATUS_AFTER_REPLY = {
  new_inquiry: 'qualified_inquiry',
  qualified_inquiry: 'qualified_inquiry',
};

// ── Cases ───────────────────────────────────────────────────

/** Avatar colours, matched to the ones the console already assigns. */
const CASE_COLOURS = ['#8957e5', '#1f6feb', '#238636', '#d29922', '#da3633', '#0f766e'];

/**
 * Files a case somebody entered by hand — a phone call, a walk-in, a
 * referral that arrived outside any channel the agent watches.
 *
 * The demo branch of POST /cases used to return { success: true,
 * id: 'mock-id' } and store nothing, so the new case never appeared in
 * the queue it had supposedly been added to.
 */
function createCase(body, { actor = 'Demo User' } = {}) {
  const name = String(body.name || '').trim();
  if (!name) return { status: 400, body: { error: 'A patient name is required.' } };

  const initials = name.split(/\s+/).slice(0, 2)
    .map((word) => word[0] || '').join('').toUpperCase();

  const kase = store.insert('CASES', {
    id: store.nextId('C9'),
    patient_id: store.nextId('P9'),
    name,
    country: body.country || '—',
    city: body.city || null,
    gender: body.gender || null,
    age: body.age ? parseInt(body.age, 10) : null,
    email: body.email || null,
    phone: body.phone || null,
    health_condition: body.health_condition || 'Not yet recorded',
    status: 'new_inquiry',
    priority: body.priority || 'MEDIUM',
    persona: body.persona || 'INFORMATION SEEKER',
    channel: body.channel || 'EMAIL',
    referral_source: body.referral_source || 'DIRECT',
    initials: initials || '?',
    color: CASE_COLOURS[store.list('CASES').length % CASE_COLOURS.length],
    room_number: null,
    rate_per_day: null,
    sla_breached: false,
    first_response_at: null,
    created_at: nowIso(),
    last_message_at: nowIso(),
    arrival_request_date: body.arrival_request_date || null,
    stay_nights: body.stay_nights ? parseInt(body.stay_nights, 10) : null,
  });

  store.audit({
    action_type: 'case_created',
    actor,
    actor_type: 'STAFF',
    case_id: kase.id,
    patient: name,
    details: `Case opened by hand · ${kase.channel} · ${kase.health_condition}`,
    icon: '📝',
  });

  return { status: 200, body: { success: true, id: kase.id, patient_id: kase.patient_id } };
}

// ── Requests arriving from the public website ───────────────
//
// A consultation booked on the patient site, and the free 15-minute
// screening chat. Both used to return `{ success: true }` from demo mode
// and store nothing: the patient saw a reference number, and the request
// reached no queue, no case and no audit line. Staff had nothing to act
// on, which is precisely the failure the product exists to prevent.

/** Initials for the avatar the console shows beside a name. */
function initialsOf(name) {
  return String(name || '?')
    .split(/\s+/).slice(0, 2)
    .map((word) => word[0] || '')
    .join('')
    .toUpperCase() || '?';
}

/**
 * Files an admissions case for someone who has approached the village but
 * has no case yet. Reuses an open case when the same person writes again,
 * so a patient who books a chat and then a consultation is one patient.
 */
function caseForEnquirer(body, { condition, channel, priority = 'MEDIUM' }) {
  const email = (body.guest_email || '').toLowerCase();
  const existing = email
    ? store.list('CASES').find(
        (c) => (c.email || '').toLowerCase() === email && c.status !== 'closed'
      )
    : null;
  if (existing) return existing;

  return store.insert('CASES', {
    id: store.nextId('C9'),
    patient_id: store.nextId('P9'),
    name: body.guest_name,
    country: body.guest_country || '—',
    city: null,
    gender: null,
    age: null,
    email: body.guest_email || null,
    phone: body.guest_phone || null,
    health_condition: condition,
    status: 'new_inquiry',
    priority,
    persona: 'CONSULTATION FIRST',
    channel,
    referral_source: 'WEBSITE',
    initials: initialsOf(body.guest_name),
    color: CASE_COLOURS[store.list('CASES').length % CASE_COLOURS.length],
    room_number: null,
    rate_per_day: null,
    sla_breached: false,
    first_response_at: null,
    created_at: nowIso(),
    last_message_at: nowIso(),
    arrival_request_date: null,
    stay_nights: null,
  });
}

/**
 * A consultation requested from the public site.
 *
 * Lands as SCHEDULED against a real vaidya and a real case, so it appears
 * in the Consultations view, advances the case, and raises a notification
 * for the medical team — the same consequences as the staff-side path.
 */
function requestConsultation(body, reference) {
  const vaidya = store.find('VAIDYAS', body.doctor_id) ||
    store.list('VAIDYAS').find((v) => v.name === body.doctor_name) ||
    store.list('VAIDYAS')[0];

  const kase = caseForEnquirer(body, {
    condition: body.chief_complaint || 'Consultation requested via website',
    channel: 'WEBSITE_FORM',
    priority: 'HIGH',
  });

  const startTime = /^\d{2}:\d{2}/.test(String(body.start_time || ''))
    ? body.start_time.slice(0, 5)
    : '09:00';
  const scheduledAt = new Date(`${body.consultation_date}T${startTime}:00`);

  const consultation = store.insert('CONSULTATIONS', {
    id: store.nextId('CON9'),
    case_id: kase.id,
    patient_id: kase.patient_id,
    name: kase.name,
    country: kase.country,
    vaidya_id: vaidya ? vaidya.id : null,
    vaidya_name: vaidya ? vaidya.name : 'Unassigned',
    scheduled_at: Number.isNaN(scheduledAt.getTime()) ? nowIso() : scheduledAt.toISOString(),
    duration_minutes: body.consultation_type_id === 'FOLLOWUP' ? 20 : 45,
    mode: body.platform === 'WhatsApp' ? 'WHATSAPP' : 'ZOOM',
    status: 'SCHEDULED',
    // The fee comes from the catalogue, never from the request body. A
    // client-supplied fee would let a caller book at any price - the same
    // rule the SQL path enforces.
    fee: body.consultation_type_id === 'FOLLOWUP' ? 500 : 1000,
    fee_collected: false,
    meeting_link: null,
    notes: body.chief_complaint || null,
    booking_reference: reference,
  });

  store.update('CASES', kase.id, { status: 'consultation_scheduled', last_message_at: nowIso() });

  store.audit({
    action_type: 'consultation_scheduled',
    actor: 'Website',
    actor_type: 'SYSTEM',
    case_id: kase.id,
    patient: kase.name,
    details: `${consultation.vaidya_name} · ${body.consultation_date} ${startTime} · ref ${reference}`,
    icon: '🩺',
  });

  store.notify({
    recipient_role: 'medical',
    notification_type: 'consultation_scheduled',
    priority: 'HIGH',
    title: `🩺 Consultation requested — ${kase.name}`,
    body: `${consultation.vaidya_name} on ${body.consultation_date} at ${startTime}. Needs a meeting link.`,
    case_id: kase.id,
  });

  return {
    status: 200,
    body: {
      success: true,
      reference,
      status: 'requested',
      case_id: kase.id,
      vaidya: consultation.vaidya_name,
    },
  };
}

/**
 * The free 15-minute screening chat.
 *
 * Deliberately not a consultation: no diagnosis, no prescription, no fee.
 * It is filed as an admissions enquiry with a follow-up task, because the
 * thing that must not happen is a request for help going unanswered.
 */
function requestFreeSession(body) {
  const summary = body.health_issue_summary || body.summary || 'No summary given';

  const kase = caseForEnquirer(body, {
    condition: summary,
    channel: 'WEBSITE_FORM',
    priority: 'HIGH',
  });

  store.insert('FOLLOWUPS', {
    id: store.nextId('FU9'),
    case_id: kase.id,
    patient_id: kase.patient_id,
    name: kase.name,
    country: kase.country,
    email: kase.email,
    followup_type: 'FREE_CHAT_REQUEST',
    scheduled_date: new Date().toISOString().slice(0, 10),
    status: 'PENDING',
    content: `Free 15-minute chat requested. In their words: ${summary}`,
    forwarded_to: 'admissions',
  });

  store.audit({
    action_type: 'free_session_requested',
    actor: 'Website',
    actor_type: 'SYSTEM',
    case_id: kase.id,
    patient: kase.name,
    details: 'Free 15-minute screening chat requested',
    icon: '💬',
  });

  store.notify({
    recipient_role: 'admissions',
    notification_type: 'free_session_request',
    priority: 'HIGH',
    title: `💬 Free chat requested — ${kase.name}`,
    body: summary.slice(0, 160),
    case_id: kase.id,
  });

  return {
    status: 200,
    body: { success: true, case_id: kase.id, message: 'Request received' },
  };
}

// ── Learning from what staff change ─────────────────────────
//
// A coordinator who edits a draft before approving it is telling us
// something. This turns that edit into a *proposed* lesson and puts it in
// front of a person; nothing reaches a patient on the strength of one
// edit and no human sign-off.
//
// The scope decision is in learning/lessons.js, along with the boundary
// that stops a clinical claim ever being learned. This file only stores
// what that module allows.

const { proposeLessons } = require('../learning/lessons');

/**
 * Records the lessons an edit suggests.
 *
 * Refusals are written to the audit log rather than dropped: a coordinator
 * repeatedly writing things the agent may not say is itself worth knowing.
 */
function recordLessonsFromEdit(draft, before, after, actor) {
  const kase = store.find('CASES', draft.case_id);
  const { proposed, refused } = proposeLessons(before, after, {
    patient_id: kase ? kase.patient_id : null,
    patient_name: draft.name,
    case_id: draft.case_id,
    draft_id: draft.id,
    actor,
  });

  const stored = proposed.map((lesson) => store.insert('LESSONS', {
    ...lesson,
    id: store.nextId('LS9'),
    status: 'proposed',
    reviewed_by: null,
    reviewed_at: null,
    applied_count: 0,
    created_at: nowIso(),
  }));

  if (stored.length) {
    store.notify({
      recipient_role: 'admissions',
      notification_type: 'lesson_proposed',
      title: `📘 ${stored.length === 1 ? 'A lesson' : stored.length + ' lessons'} to review`,
      body: stored.map((l) => l.instruction).join(' · '),
      case_id: draft.case_id,
    });
  }

  for (const bad of refused) {
    store.audit({
      action_type: 'lesson_refused',
      actor,
      actor_type: 'SYSTEM',
      case_id: draft.case_id,
      patient: draft.name,
      details: bad.refused_because,
      icon: '🛑',
    });
  }

  return stored;
}

/** Lessons currently in force for a patient: theirs, plus house style. */
function activeLessons(patientId) {
  return store.list('LESSONS').filter((l) =>
    l.status === 'active' && (l.scope === 'global' || l.patient_id === patientId));
}

/**
 * The block injected into a draft prompt.
 *
 * Empty string when nothing has been learned, so the prompt is unchanged
 * rather than carrying an empty heading.
 */
function lessonsPromptBlock(patientId) {
  const lessons = activeLessons(patientId);
  if (!lessons.length) return '';

  const personal = lessons.filter((l) => l.scope === 'patient');
  const house = lessons.filter((l) => l.scope === 'global');

  const lines = ['HOW THIS TEAM WRITES — learned from replies staff have approved:'];
  house.forEach((l) => lines.push(`- ${l.instruction}`));
  if (personal.length) {
    lines.push('');
    lines.push('ABOUT THIS PATIENT SPECIFICALLY:');
    personal.forEach((l) => lines.push(`- ${l.instruction}`));
  }
  lines.push('');
  lines.push('These govern wording only. They never override the rules above.');
  return lines.join('\n');
}

function reviewLesson(id, { approve, actor = 'Demo User' } = {}) {
  const lesson = store.find('LESSONS', id);
  if (!lesson) return { status: 404, body: { error: 'Lesson not found' } };
  if (lesson.status !== 'proposed') {
    return { status: 409, body: { error: 'That lesson has already been reviewed.' } };
  }

  // Re-checked at approval time, not only at proposal time. The rules can
  // tighten between a lesson being proposed and somebody approving it, and
  // the stricter rule has to win.
  if (approve) {
    const { assessLesson } = require('../learning/lessons');
    const verdict = assessLesson(lesson);
    if (!verdict.safe) {
      store.update('LESSONS', id, { status: 'refused', reviewed_by: actor, reviewed_at: nowIso() });
      return { status: 422, body: { error: verdict.reason } };
    }
  }

  // A newer lesson replaces the older one it contradicts.
  //
  // Without this the prompt accumulates: Margaret would be addressed as
  // "Mrs Sullivan" and as "Margaret ji" in the same instruction block, and
  // the model would pick one at random. Two lessons of the same kind at
  // the same scope for the same person cannot both be true.
  const superseded = [];
  if (approve) {
    store.list('LESSONS')
      .filter((other) =>
        other.id !== lesson.id &&
        other.status === 'active' &&
        other.kind === lesson.kind &&
        other.scope === lesson.scope &&
        (other.patient_id || null) === (lesson.patient_id || null))
      .forEach((other) => {
        store.update('LESSONS', other.id, {
          status: 'superseded',
          superseded_by: lesson.id,
          reviewed_at: nowIso(),
        });
        superseded.push(other);
      });
  }

  store.update('LESSONS', id, {
    status: approve ? 'active' : 'rejected',
    reviewed_by: actor,
    reviewed_at: nowIso(),
  });

  store.audit({
    action_type: approve ? 'lesson_approved' : 'lesson_rejected',
    actor,
    actor_type: 'STAFF',
    case_id: lesson.case_id,
    patient: lesson.patient_name,
    details: `${approve ? 'Now in force' : 'Declined'}: ${lesson.instruction}` +
      (superseded.length ? ` (replaces: ${superseded.map((l) => l.instruction).join('; ')})` : ''),
    icon: approve ? '📘' : '🚫',
  });

  return {
    status: 200,
    body: {
      success: true,
      status: approve ? 'active' : 'rejected',
      superseded: superseded.map((l) => ({ id: l.id, instruction: l.instruction })),
    },
  };
}

// ── Drafts ──────────────────────────────────────────────────

/**
 * Approves a draft and "delivers" it.
 *
 * Reports `delivered` separately from `success` for the same reason the
 * database path does: approval and delivery are different events, and the
 * bug this codebase shipped with was marking the SLA met on approval while
 * sending nothing.
 */
function approveDraft(id, { editedContent, actor = 'Demo User' } = {}) {
  const draft = store.find('DRAFTS', id);
  if (!draft) return { status: 404, body: { error: 'Draft not found' } };

  const wasEdited = !!(editedContent && editedContent !== draft.ai_generated_content);
  const finalContent = editedContent || draft.ai_generated_content;
  const kase = store.find('CASES', draft.case_id);

  store.update('DRAFTS', id, {
    status: 'SENT',
    final_content: finalContent,
    was_edited: wasEdited,
    approved_by: actor,
    approved_at: nowIso(),
    sent_at: nowIso(),
    sent_by: 'STAFF_APPROVED',
  });

  // Only an edited draft teaches anything. An approval with no changes
  // says the agent got it right, which is not a correction.
  const lessons = wasEdited
    ? recordLessonsFromEdit(draft, draft.ai_generated_content, finalContent, actor)
    : [];

  if (kase) {
    store.update('CASES', kase.id, {
      status: STATUS_AFTER_REPLY[kase.status] || kase.status,
      first_response_at: kase.first_response_at || nowIso(),
      sla_breached: false,
      last_message_at: nowIso(),
    });
  }

  store.audit({
    action_type: wasEdited ? 'draft_approved_edited' : 'draft_approved',
    actor,
    actor_type: 'STAFF',
    case_id: draft.case_id,
    patient: draft.name,
    details: wasEdited
      ? `Draft edited then sent via ${kase?.channel || 'email'}. Edit recorded for the learning loop.`
      : `Draft approved unchanged and sent via ${kase?.channel || 'email'}.`,
    icon: '✅',
  });

  return {
    status: 200,
    body: {
      success: true,
      delivered: true,
      was_edited: wasEdited,
      channel: kase?.channel || 'Email',
      recipient: kase?.email || null,
      case_status: kase ? store.find('CASES', kase.id).status : null,
      lessons_proposed: lessons.map((l) => ({
        id: l.id, scope: l.scope, kind: l.kind, instruction: l.instruction,
      })),
    },
  };
}

function rejectDraft(id, { reason = '', actor = 'Demo User' } = {}) {
  const draft = store.find('DRAFTS', id);
  if (!draft) return { status: 404, body: { error: 'Draft not found' } };

  store.update('DRAFTS', id, {
    status: 'REJECTED',
    rejected_by: actor,
    rejected_at: nowIso(),
    rejection_reason: reason,
  });

  store.audit({
    action_type: 'draft_rejected',
    actor,
    actor_type: 'STAFF',
    case_id: draft.case_id,
    patient: draft.name,
    details: reason ? `Draft rejected: ${reason}` : 'Draft rejected without a stated reason.',
    icon: '↩️',
  });

  // A rejection means nobody has replied yet. Somebody still has to.
  store.notify({
    recipient_role: 'admissions',
    notification_type: 'draft_rejected',
    priority: 'HIGH',
    title: `↩️ Draft rejected — ${draft.name}`,
    body: 'This patient is still waiting for a reply. Write one manually or regenerate.',
    case_id: draft.case_id,
  });

  return { status: 200, body: { success: true } };
}

// ── Payments ────────────────────────────────────────────────

function verifyPayment(id, { actor = 'Demo User' } = {}) {
  const payment = store.find('PAYMENTS', id);
  if (!payment) return { status: 404, body: { error: 'Payment not found' } };

  store.update('PAYMENTS', id, {
    status: 'VERIFIED',
    verified_by: actor,
    verified_at: nowIso(),
  });

  if (payment.case_id) {
    store.update('CASES', payment.case_id, { status: 'payment_received' });
  }

  store.audit({
    action_type: 'payment_verified',
    actor,
    actor_type: 'STAFF',
    case_id: payment.case_id,
    patient: payment.patient,
    details: `${payment.amount_display} verified · ${payment.ref}`,
    icon: '✅',
  });

  store.notify({
    recipient_role: 'admissions',
    notification_type: 'payment_verified',
    title: `✅ Payment confirmed — ${payment.patient}`,
    body: `${payment.amount_display} verified. The room may now be held.`,
    case_id: payment.case_id,
  });

  return { status: 200, body: { success: true, status: 'VERIFIED' } };
}

function recordPayment({ case_id, amount, currency = 'INR', transaction_ref, payment_method }) {
  const kase = store.find('CASES', case_id);
  const symbol = currency === 'INR' ? '₹' : currency === 'USD' ? '$' : '';

  const payment = store.insert('PAYMENTS', {
    id: store.nextId('PAY9'),
    case_id,
    patient: kase?.name || 'Unknown',
    country: kase?.country || '',
    amount: Number(amount),
    amount_display: `${symbol}${Number(amount).toLocaleString('en-IN')}`,
    currency,
    ref: transaction_ref || '—',
    method: payment_method || 'Manual entry',
    confidence: 1,
    detected_at: nowIso(),
    status: 'DETECTED',
    verified_by: null,
    verified_at: null,
    source: 'Recorded manually by staff',
  });

  store.audit({
    action_type: 'payment_recorded',
    actor: 'Demo User',
    actor_type: 'STAFF',
    case_id,
    patient: payment.patient,
    details: `${payment.amount_display} recorded manually`,
    icon: '💳',
  });

  return { status: 200, body: { success: true, id: payment.id } };
}

// ── Cases ───────────────────────────────────────────────────

function updateCaseStatus(id, status, { actor = 'Demo User' } = {}) {
  const kase = store.find('CASES', id);
  if (!kase) return { status: 404, body: { error: 'Case not found' } };

  const previous = kase.status;
  store.update('CASES', id, { status, updated_at: nowIso() });

  store.audit({
    action_type: 'status_change',
    actor,
    actor_type: 'STAFF',
    case_id: id,
    patient: kase.name,
    details: `Status ${previous} → ${status}`,
    icon: '🔄',
  });

  return { status: 200, body: { success: true, status } };
}

// ── Airport transfers ───────────────────────────────────────

function updateTaxi(id, patch, { actor = 'Demo User' } = {}) {
  const taxi = store.find('TAXI', id);
  if (!taxi) return { status: 404, body: { error: 'Taxi booking not found' } };

  const changes = {};
  if (patch.driver_name) changes.driver = patch.driver_name;
  if (patch.driver_phone) changes.driver_phone = patch.driver_phone;
  if (patch.status) changes.status = patch.status;
  if (patch.patient_confirmed !== undefined) changes.confirmed = !!patch.patient_confirmed;
  if (patch.dispatched !== undefined) changes.dispatched = !!patch.dispatched;

  // Assigning a driver is what turns a request into a booking. Leaving it
  // as "requested" with a named driver is the state reception complains about.
  if (changes.driver && !patch.status && taxi.status === 'requested') {
    changes.status = 'booked';
  }

  store.update('TAXI', id, changes);

  store.audit({
    action_type: changes.driver ? 'taxi_driver_assigned' : 'taxi_updated',
    actor,
    actor_type: 'STAFF',
    case_id: taxi.case_id,
    patient: taxi.patient,
    details: changes.driver
      ? `${changes.driver} assigned for ${taxi.pickup}`
      : `Transfer updated: ${JSON.stringify(changes)}`,
    icon: '🚕',
  });

  if (changes.driver) {
    store.notify({
      recipient_role: 'reception',
      notification_type: 'taxi_confirmed',
      title: `🚕 Driver assigned — ${taxi.patient}`,
      body: `${changes.driver} will meet flight ${taxi.flight} at ${taxi.pickup}.`,
      case_id: taxi.case_id,
    });
  }

  return { status: 200, body: { success: true, booking: store.find('TAXI', id) } };
}

// ── Consultations ───────────────────────────────────────────

function createConsultation(body, { actor = 'Demo User' } = {}) {
  const kase = store.find('CASES', body.case_id);
  const vaidya = store.find('VAIDYAS', body.vaidya_id) ||
    store.list('VAIDYAS').find((v) => v.name === body.vaidya_name);

  const consultation = store.insert('CONSULTATIONS', {
    id: store.nextId('CON9'),
    case_id: body.case_id,
    patient_id: kase?.patient_id || null,
    name: kase?.name || body.patient_name || 'Unknown',
    country: kase?.country || '',
    vaidya_id: vaidya?.id || null,
    vaidya_name: vaidya?.name || body.vaidya_name || 'Unassigned',
    scheduled_at: body.scheduled_at || nowIso(),
    duration_minutes: body.duration_minutes || 30,
    mode: body.mode || 'ZOOM',
    status: 'SCHEDULED',
    fee: body.fee ?? 0,
    fee_collected: false,
    meeting_link: body.meeting_link || null,
    notes: body.notes || null,
  });

  if (kase) store.update('CASES', kase.id, { status: 'consultation_scheduled' });

  store.audit({
    action_type: 'consultation_scheduled',
    actor,
    actor_type: 'STAFF',
    case_id: body.case_id,
    patient: consultation.name,
    details: `${consultation.mode} with ${consultation.vaidya_name}`,
    icon: '🩺',
  });

  store.notify({
    recipient_role: 'medical',
    notification_type: 'consultation_scheduled',
    title: `🩺 Consultation booked — ${consultation.name}`,
    body: `${consultation.vaidya_name}, ${consultation.mode}.`,
    case_id: body.case_id,
  });

  return { status: 200, body: { success: true, id: consultation.id, consultation } };
}

function updateConsultation(id, patch) {
  const row = store.find('CONSULTATIONS', id);
  if (!row) return { status: 404, body: { error: 'Consultation not found' } };
  store.update('CONSULTATIONS', id, patch);

  if (patch.status === 'COMPLETED') {
    store.audit({
      action_type: 'consultation_completed',
      actor: row.vaidya_name,
      actor_type: 'STAFF',
      case_id: row.case_id,
      patient: row.name,
      details: patch.notes || 'Consultation completed.',
      icon: '🩺',
    });
  }
  return { status: 200, body: { success: true } };
}

// ── Follow-ups ──────────────────────────────────────────────

function updateFollowup(id, patch, { actor = 'Demo User' } = {}) {
  const row = store.find('FOLLOWUPS', id);
  if (!row) return { status: 404, body: { error: 'Follow-up not found' } };

  store.update('FOLLOWUPS', id, {
    ...patch,
    completed_date: patch.status === 'SENT' ? new Date().toISOString().slice(0, 10) : row.completed_date,
  });

  store.audit({
    action_type: 'followup_' + String(patch.status || 'updated').toLowerCase(),
    actor,
    actor_type: 'STAFF',
    case_id: row.case_id,
    patient: row.name,
    details: `${row.followup_type} → ${patch.status || 'updated'}`,
    icon: '📬',
  });

  return { status: 200, body: { success: true } };
}

// ── Notifications ───────────────────────────────────────────

function markNotificationRead(id) {
  const row = store.update('NOTIFICATIONS', id, { is_read: true });
  return row
    ? { status: 200, body: { success: true } }
    : { status: 404, body: { error: 'Notification not found' } };
}

function markAllNotificationsRead() {
  let updated = 0;
  for (const n of store.list('NOTIFICATIONS')) {
    if (!n.is_read) { n.is_read = true; updated += 1; }
  }
  return { status: 200, body: { success: true, updated } };
}

// ── Admin surfaces ──────────────────────────────────────────

function updateSetting(key, value) {
  const row = store.list('SETTINGS').find((s) => s.key === key);
  if (!row) return { status: 404, body: { error: 'Setting not found' } };
  row.value = String(value);
  store.audit({
    action_type: 'setting_changed',
    actor: 'Demo User',
    actor_type: 'STAFF',
    details: `${key} set to ${value}`,
    icon: '⚙️',
  });
  return { status: 200, body: { success: true, key, value: row.value } };
}

function createStaff(body) {
  const row = store.insert('STAFF', {
    id: store.nextId('S9'),
    name: body.name,
    email: body.email,
    phone: body.phone || null,
    role: body.role || 'patient_relations',
    role_label: body.role_label || body.role || 'Patient Relations',
    department: body.department || 'admissions',
    is_active: true,
  });
  return { status: 200, body: { success: true, id: row.id } };
}

function updateStaff(id, patch) {
  const row = store.update('STAFF', id, patch);
  return row
    ? { status: 200, body: { success: true } }
    : { status: 404, body: { error: 'Staff member not found' } };
}

function createTemplate(body) {
  const row = store.insert('TEMPLATES', {
    id: store.nextId('TPL9'),
    name: body.name,
    category: body.category || 'inquiry',
    subject: body.subject || '',
    body: body.body || '',
    variables: body.variables || [],
    is_active: true,
    used_count: 0,
  });
  return { status: 200, body: { success: true, id: row.id } };
}

function updateTemplate(id, patch) {
  const row = store.update('TEMPLATES', id, patch);
  return row ? { status: 200, body: { success: true } } : { status: 404, body: { error: 'Template not found' } };
}

function deleteTemplate(id) {
  return store.remove('TEMPLATES', id)
    ? { status: 200, body: { success: true } }
    : { status: 404, body: { error: 'Template not found' } };
}

function updateAutomation(id, patch) {
  const row = store.update('AUTOMATIONS', id, patch);
  if (!row) return { status: 404, body: { error: 'Automation not found' } };
  store.audit({
    action_type: 'automation_toggled',
    actor: 'Demo User',
    actor_type: 'STAFF',
    details: `${row.name} ${row.is_active ? 'enabled' : 'disabled'}`,
    icon: '⚙️',
  });
  return { status: 200, body: { success: true, is_active: row.is_active } };
}

module.exports = {
  // The room booking lifecycle lives in its own module; re-exported here so
  // route handlers have a single `demo.*` surface to call.
  ...require('./booking'),

  approveDraft, rejectDraft,
  reviewLesson, activeLessons, lessonsPromptBlock,
  verifyPayment, recordPayment,
  createCase, updateCaseStatus,
  updateTaxi,
  createConsultation, updateConsultation,
  requestConsultation, requestFreeSession,
  updateFollowup,
  markNotificationRead, markAllNotificationsRead,
  updateSetting,
  createStaff, updateStaff,
  createTemplate, updateTemplate, deleteTemplate,
  updateAutomation,
};
