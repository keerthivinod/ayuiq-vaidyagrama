/**
 * AyuIQ — Outreach storage, demo mode
 *
 * The in-memory twin of repo_sql.js, over the demo store. Same interface,
 * same consequences: a reply that needs a doctor raises a notification on
 * the bell, a hand-off files a case that appears in Cases, an opt-out
 * writes a suppression the next import respects.
 */

'use strict';

const store = require('../demo/store');

const CLOSED_CASE = new Set(['closed', 'discharged', 'post_discharge_followup', 'cancelled']);
const OUT_COUNTED = new Set(['pending_review', 'sending', 'sent', 'simulated']);
const CASE_COLOURS = ['#8957e5', '#1f6feb', '#238636', '#d29922', '#da3633', '#0f766e'];

const nowIso = () => new Date().toISOString();
const digits = (v) => String(v || '').replace(/\D/g, '');
const col = (name) => store.collections[name];

function contacts() { return col('OUTREACH_CONTACTS'); }
function messages() { return col('OUTREACH_MESSAGES'); }

function matchesSearch(c, q) {
  if (!q) return true;
  const needle = q.toLowerCase();
  const phone = digits(q);
  return [c.name, c.email, c.country, c.city, c.source, c.condition_hint]
    .some((v) => String(v || '').toLowerCase().includes(needle))
    || (phone.length >= 4 && digits(c.phone).includes(phone));
}

function initials(name) {
  return String(name || '?').split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase() || '?';
}

let cycleRunning = false;

const repo = {
  async withCycleLock(fn) {
    if (cycleRunning) return null;
    cycleRunning = true;
    try { return await fn(); } finally { cycleRunning = false; }
  },

  async getSettings() { return { ...col('OUTREACH_SETTINGS') }; },
  async saveSettings(settings) { store.collections.OUTREACH_SETTINGS = { ...settings }; return { ...settings }; },

  async isSuppressed(hashes) {
    const set = new Set(hashes || []);
    return col('OUTREACH_SUPPRESSIONS').some((s) => set.has(s.identifier_hash));
  },
  async suppress(hashes, reason) {
    for (const identifier_hash of hashes || []) {
      if (!col('OUTREACH_SUPPRESSIONS').some((s) => s.identifier_hash === identifier_hash)) {
        col('OUTREACH_SUPPRESSIONS').push({ identifier_hash, reason, created_at: nowIso() });
      }
    }
  },

  async findContactByHashes(hashes) {
    const set = new Set(hashes || []);
    return contacts().find((c) => (c.identifier_hashes || []).some((h) => set.has(h))) || null;
  },

  async hasOpenConversation({ email, phone }) {
    const e = String(email || '').toLowerCase();
    const p = digits(phone);
    return store.list('CASES').some((c) => !CLOSED_CASE.has(c.status) && (
      (e && String(c.email || '').toLowerCase() === e) || (p.length >= 8 && digits(c.phone).endsWith(p.slice(-10)))
    ));
  },

  async insertContact(row) {
    return store.insert('OUTREACH_CONTACTS', {
      tenant_id: 'default', details: {}, likelihood_reasons: [], ...row,
      id: store.nextId('OC9'), created_at: nowIso(), updated_at: nowIso(),
    });
  },
  async updateContact(id, patch) {
    return store.update('OUTREACH_CONTACTS', id, { ...patch, updated_at: nowIso() });
  },
  async getContact(id) { return store.find('OUTREACH_CONTACTS', id); },

  async listContacts({ stage, track, search } = {}) {
    return contacts()
      .filter((c) => (!stage || c.stage === stage) && (!track || c.track === track) && matchesSearch(c, search))
      .map((c) => ({ ...c }));
  },

  async listDueContacts(at) {
    const pendingFor = new Set(messages().filter((m) => m.status === 'pending_review').map((m) => m.contact_id));
    return contacts().filter((c) =>
      ['queued', 'active', 'snoozed', 'held'].includes(c.stage)
      && c.next_due_at && new Date(c.next_due_at) <= at
      && !pendingFor.has(c.id));
  },

  async countUsedToday(sinceIso) {
    const since = new Date(sinceIso);
    const used = { total: 0, first_touch: 0, whatsapp: 0 };
    for (const m of messages()) {
      if (m.direction !== 'out' || !OUT_COUNTED.has(m.status) || new Date(m.created_at) < since) continue;
      used.total += 1;
      if (m.is_first_touch) used.first_touch += 1;
      if (m.channel === 'whatsapp') used.whatsapp += 1;
    }
    return used;
  },

  async countByStage() {
    const counts = { pending_review: messages().filter((m) => m.status === 'pending_review').length };
    for (const c of contacts()) counts[c.stage] = (counts[c.stage] || 0) + 1;
    counts.total = contacts().length;
    counts.after_care = contacts().filter((c) => c.track === 'post_discharge').length;
    return counts;
  },

  async insertMessage(row) {
    return store.insert('OUTREACH_MESSAGES', {
      analysis: null, error: null, reviewed_by: null, sent_at: null, subject: null, step_key: null,
      step_label: null, is_first_touch: false, created_at: nowIso(), ...row, id: store.nextId('OM9'),
    });
  },
  async updateMessage(id, patch) { return store.update('OUTREACH_MESSAGES', id, patch); },
  async getMessage(id) { return store.find('OUTREACH_MESSAGES', id); },
  /** Moves a note out of review exactly once; null if someone got there first. */
  async claimMessage(id, status) {
    const message = store.find('OUTREACH_MESSAGES', id);
    if (!message || message.status !== 'pending_review') return null;
    message.status = status;
    return { ...message, status: 'pending_review' };
  },

  async listMessages(contactId) {
    return messages().filter((m) => m.contact_id === contactId)
      .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  },
  async withdrawPending(contactId, reason) {
    const pending = messages().filter((m) => m.contact_id === contactId && m.status === 'pending_review');
    pending.forEach((m) => Object.assign(m, { status: 'skipped', error: reason }));
    return pending.length;
  },

  async listPendingReview() {
    return messages().filter((m) => m.status === 'pending_review')
      .map((m) => ({ ...m, contact: store.find('OUTREACH_CONTACTS', m.contact_id) }))
      .filter((m) => m.contact);
  },
  async listRecentReplies(limit = 50) {
    return messages().filter((m) => m.direction === 'in')
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
      .slice(0, limit)
      .map((m) => ({ ...m, contact: store.find('OUTREACH_CONTACTS', m.contact_id) }))
      .filter((m) => m.contact);
  },

  async listDischargedToEnrol() {
    const enrolled = new Set(contacts().filter((c) => c.track === 'post_discharge').map((c) => c.case_id));
    return store.list('CASES')
      .filter((c) => ['discharged', 'post_discharge_followup'].includes(c.status) && !enrolled.has(c.id))
      .map((c) => {
        const consult = store.list('CONSULTATIONS').find((k) => k.case_id === c.id);
        const discharged = c.arrival_request_date && c.stay_nights
          ? new Date(new Date(c.arrival_request_date).getTime() + c.stay_nights * 86400000).toISOString().slice(0, 10)
          : null;
        return {
          patient_id: c.patient_id, case_id: c.id, name: c.name, email: c.email, phone: c.phone,
          country: String(c.country || '').replace(/[\u{1F1E6}-\u{1F1FF}]/gu, '').trim(), city: c.city,
          condition: c.health_condition, discharged_on: discharged,
          vaidya_name: consult ? consult.vaidya_name : null,
        };
      });
  },

  /** Files (or reuses) the case a reply is answered from. */
  async handOff(contact, { text, analysis, case_id, priority }) {
    // An open case only: a discharged stay is not where a new reply is answered.
    const open = (id) => { const c = id && store.find('CASES', id); return c && !CLOSED_CASE.has(c.status) ? c : null; };
    const existing = open(case_id) || open(contact.reply_case_id) || open(contact.case_id)
      || store.list('CASES').find((c) => !CLOSED_CASE.has(c.status) && contact.email
        && String(c.email || '').toLowerCase() === contact.email);

    if (existing) {
      store.update('CASES', existing.id, {
        last_message_at: nowIso(),
        priority: priority === 'HIGH' ? 'HIGH' : existing.priority,
      });
      return { case_id: existing.id };
    }

    const kase = store.insert('CASES', {
      id: store.nextId('C9'), patient_id: store.nextId('P9'), name: contact.name || 'Unknown',
      country: contact.country || '—', city: contact.city || null, gender: null, age: null,
      email: contact.email, phone: contact.phone,
      health_condition: analysis.details.condition || contact.condition_hint || 'Not yet recorded',
      status: 'new_inquiry', priority, persona: analysis.category === 'wants_consultation' ? 'CONSULTATION FIRST' : 'INFORMATION SEEKER',
      channel: contact.phone && !contact.email ? 'WHATSAPP' : 'EMAIL', referral_source: 'OUTREACH',
      initials: initials(contact.name), color: CASE_COLOURS[store.list('CASES').length % CASE_COLOURS.length],
      room_number: null, rate_per_day: null, sla_breached: false, first_response_at: null,
      created_at: nowIso(), last_message_at: nowIso(),
      arrival_request_date: null, stay_nights: analysis.details.duration_days || null,
      outreach_reply: text.slice(0, 1000),
    });
    return { case_id: kase.id };
  },

  async notify(n) { return store.notify(n); },
  async audit(entry) { return store.audit({ icon: '📣', ...entry }); },
};

module.exports = repo;
