/**
 * AyuIQ — Outreach storage, PostgreSQL
 *
 * The interface the engine depends on, over the tables in migration 015.
 * Every query is parameterised; column names in updates come from a fixed
 * allow-list, never from the request.
 */

'use strict';

const { DEFAULT_SETTINGS } = require('./pacing');
const { logger } = require('../utils/logger');

// Arbitrary but fixed: the advisory-lock key for the daily round.
const CYCLE_LOCK_KEY = 41715;

const CONTACT_COLUMNS = [
  'track', 'name', 'email', 'phone', 'country', 'city', 'timezone', 'condition_hint', 'source',
  'source_kind', 'whatsapp_opt_in', 'preferred_channel', 'notes', 'patient_id', 'case_id',
  'vaidya_name', 'discharged_on', 'reply_case_id', 'stage', 'step_index', 'touches', 'anchor_at', 'next_due_at',
  'last_contacted_at', 'last_reply_at', 'last_reply_category', 'last_reply_label', 'hold_reason',
  'likelihood', 'likelihood_band', 'likelihood_label', 'likelihood_reasons', 'details',
  'identifier_hashes', 'opted_out_at',
];
const MESSAGE_COLUMNS = [
  'contact_id', 'direction', 'channel', 'step_key', 'step_label', 'is_first_touch', 'subject', 'body',
  'status', 'analysis', 'provider_message_id', 'error', 'reviewed_by', 'sent_at', 'created_at',
];
const JSON_COLUMNS = new Set(['likelihood_reasons', 'details', 'analysis']);
const SETTINGS_COLUMNS = Object.keys(DEFAULT_SETTINGS);

function value(column, v) {
  return JSON_COLUMNS.has(column) && v !== null && v !== undefined ? JSON.stringify(v) : v;
}

function pick(row, columns) {
  return columns.filter((c) => row[c] !== undefined);
}

function createSqlRepo(db, tenantId = 'default') {
  async function one(sql, params) { return (await db.query(sql, params)).rows[0] || null; }
  async function all(sql, params) { return (await db.query(sql, params)).rows; }

  async function insert(table, columns, row) {
    const cols = pick(row, columns);
    const params = [tenantId, ...cols.map((c) => value(c, row[c]))];
    const placeholders = cols.map((_, i) => `$${i + 2}`);
    return one(
      `INSERT INTO ${table} (tenant_id, ${cols.join(', ')}) VALUES ($1, ${placeholders.join(', ')}) RETURNING *`,
      params
    );
  }

  async function update(table, columns, id, patch, touch = false) {
    const cols = pick(patch, columns);
    if (!cols.length) return one(`SELECT * FROM ${table} WHERE id = $1 AND tenant_id = $2`, [id, tenantId]);
    const sets = cols.map((c, i) => `${c} = $${i + 3}`);
    if (touch) sets.push('updated_at = NOW()');
    return one(
      `UPDATE ${table} SET ${sets.join(', ')} WHERE id = $1 AND tenant_id = $2 RETURNING *`,
      [id, tenantId, ...cols.map((c) => value(c, patch[c]))]
    );
  }

  return {
    async withCycleLock(fn) {
      const client = await db.connect();
      try {
        const { rows } = await client.query('SELECT pg_try_advisory_lock($1) AS ok', [CYCLE_LOCK_KEY]);
        if (!rows[0].ok) return null;
        try { return await fn(); } finally { await client.query('SELECT pg_advisory_unlock($1)', [CYCLE_LOCK_KEY]); }
      } finally {
        client.release();
      }
    },

    async getSettings() {
      const row = await one('SELECT * FROM outreach_settings WHERE tenant_id = $1', [tenantId]);
      const settings = { ...DEFAULT_SETTINGS };
      if (row) SETTINGS_COLUMNS.forEach((k) => { if (row[k] !== null && row[k] !== undefined) settings[k] = row[k]; });
      return settings;
    },
    async saveSettings(settings) {
      const cols = SETTINGS_COLUMNS;
      await db.query(
        `INSERT INTO outreach_settings (tenant_id, ${cols.join(', ')}, updated_at)
         VALUES ($1, ${cols.map((_, i) => `$${i + 2}`).join(', ')}, NOW())
         ON CONFLICT (tenant_id) DO UPDATE SET ${cols.map((c) => `${c} = EXCLUDED.${c}`).join(', ')}, updated_at = NOW()`,
        [tenantId, ...cols.map((c) => settings[c])]
      );
      return settings;
    },

    async isSuppressed(hashes) {
      if (!hashes?.length) return false;
      return Boolean(await one(
        'SELECT 1 FROM outreach_suppressions WHERE tenant_id = $1 AND identifier_hash = ANY($2) LIMIT 1',
        [tenantId, hashes]
      ));
    },
    async suppress(hashes, reason) {
      for (const hash of hashes || []) {
        await db.query(
          `INSERT INTO outreach_suppressions (tenant_id, identifier_hash, reason) VALUES ($1, $2, $3)
           ON CONFLICT (tenant_id, identifier_hash) DO NOTHING`,
          [tenantId, hash, reason]
        );
      }
    },

    async findContactByHashes(hashes) {
      if (!hashes?.length) return null;
      return one(
        `SELECT * FROM outreach_contacts WHERE tenant_id = $1 AND identifier_hashes && $2::text[]
         ORDER BY updated_at DESC LIMIT 1`,
        [tenantId, hashes]
      );
    },

    async hasOpenConversation({ email, phone }) {
      const lastTen = String(phone || '').replace(/\D/g, '').slice(-10);
      return Boolean(await one(
        `SELECT 1 FROM cases c JOIN patients p ON p.id = c.patient_id
         WHERE c.tenant_id = $1
           AND c.status NOT IN ('closed', 'discharged', 'post_discharge_followup')
           AND ((p.email IS NOT NULL AND lower(p.email) = $2)
             OR ($3 <> '' AND right(regexp_replace(COALESCE(p.phone, ''), '\\D', '', 'g'), 10) = $3))
         LIMIT 1`,
        [tenantId, String(email || '').toLowerCase(), lastTen]
      ));
    },

    insertContact: (row) => insert('outreach_contacts', CONTACT_COLUMNS, row),
    updateContact: (id, patch) => update('outreach_contacts', CONTACT_COLUMNS, id, patch, true),
    getContact: (id) => one('SELECT * FROM outreach_contacts WHERE id = $1 AND tenant_id = $2', [id, tenantId]),

    async listContacts({ stage, track, search } = {}) {
      const params = [tenantId];
      const where = ['tenant_id = $1'];
      if (stage) { params.push(stage); where.push(`stage = $${params.length}`); }
      if (track) { params.push(track); where.push(`track = $${params.length}`); }
      if (search) {
        params.push(`%${search}%`);
        const p = `$${params.length}`;
        where.push(`(name ILIKE ${p} OR email ILIKE ${p} OR phone ILIKE ${p} OR country ILIKE ${p} OR source ILIKE ${p})`);
      }
      return all(
        `SELECT * FROM outreach_contacts WHERE ${where.join(' AND ')}
         ORDER BY COALESCE(last_reply_at, updated_at) DESC LIMIT 500`,
        params
      );
    },

    listDueContacts: (at) => all(
      `SELECT * FROM outreach_contacts c
       WHERE c.tenant_id = $1 AND c.stage IN ('queued', 'active', 'snoozed', 'held') AND c.next_due_at <= $2
         AND NOT EXISTS (SELECT 1 FROM outreach_messages m WHERE m.contact_id = c.id AND m.status = 'pending_review')
       ORDER BY c.next_due_at LIMIT 500`,
      [tenantId, at]
    ),

    async countUsedToday(sinceIso) {
      const row = await one(
        `SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE is_first_touch)::int AS first_touch,
                COUNT(*) FILTER (WHERE channel = 'whatsapp')::int AS whatsapp
         FROM outreach_messages
         WHERE tenant_id = $1 AND direction = 'out' AND created_at >= $2
           AND status IN ('pending_review', 'sending', 'sent', 'simulated')`,
        [tenantId, sinceIso]
      );
      return row || { total: 0, first_touch: 0, whatsapp: 0 };
    },

    async countByStage() {
      const counts = {};
      for (const r of await all('SELECT stage, COUNT(*)::int AS n FROM outreach_contacts WHERE tenant_id = $1 GROUP BY stage', [tenantId])) {
        counts[r.stage] = r.n;
      }
      const extra = await one(
        `SELECT (SELECT COUNT(*)::int FROM outreach_messages WHERE tenant_id = $1 AND status = 'pending_review') AS pending_review,
                (SELECT COUNT(*)::int FROM outreach_contacts WHERE tenant_id = $1) AS total,
                (SELECT COUNT(*)::int FROM outreach_contacts WHERE tenant_id = $1 AND track = 'post_discharge') AS after_care`,
        [tenantId]
      );
      return { ...counts, ...extra };
    },

    insertMessage: (row) => insert('outreach_messages', MESSAGE_COLUMNS, row),
    updateMessage: (id, patch) => update('outreach_messages', MESSAGE_COLUMNS, id, patch),
    getMessage: (id) => one('SELECT * FROM outreach_messages WHERE id = $1 AND tenant_id = $2', [id, tenantId]),
    /** Moves a note out of review exactly once; null if someone got there first. */
    claimMessage: (id, status) => one(
      `UPDATE outreach_messages SET status = $3
       WHERE id = $1 AND tenant_id = $2 AND status = 'pending_review' RETURNING *`,
      [id, tenantId, status]
    ),
    listMessages: (contactId) => all(
      'SELECT * FROM outreach_messages WHERE contact_id = $1 AND tenant_id = $2 ORDER BY created_at',
      [contactId, tenantId]
    ),
    async withdrawPending(contactId, reason) {
      const r = await db.query(
        `UPDATE outreach_messages SET status = 'skipped', error = $3
         WHERE contact_id = $1 AND tenant_id = $2 AND status = 'pending_review'`,
        [contactId, tenantId, reason]
      );
      return r.rowCount;
    },

    async listPendingReview() {
      return withContacts(await all(
        `SELECT * FROM outreach_messages WHERE tenant_id = $1 AND status = 'pending_review' ORDER BY created_at LIMIT 200`,
        [tenantId]
      ));
    },
    async listRecentReplies(limit = 50) {
      return withContacts(await all(
        `SELECT * FROM outreach_messages WHERE tenant_id = $1 AND direction = 'in' ORDER BY created_at DESC LIMIT $2`,
        [tenantId, limit]
      ));
    },

    listDischargedToEnrol: () => all(
      `SELECT c.id AS case_id, c.patient_id, p.name, p.email, p.phone, p.country, p.city,
              c.health_condition AS condition,
              to_char(COALESCE(o.check_out, c.expected_discharge_date, c.updated_at::date), 'YYYY-MM-DD') AS discharged_on,
              (SELECT k.vaidya_name FROM consultations k
                WHERE k.case_id = c.id AND k.vaidya_name IS NOT NULL
                ORDER BY k.scheduled_at DESC LIMIT 1) AS vaidya_name
       FROM cases c
       JOIN patients p ON p.id = c.patient_id
       LEFT JOIN LATERAL (
         SELECT r.check_out FROM occupancy_records r WHERE r.case_id = c.id
         ORDER BY r.check_out DESC NULLS LAST LIMIT 1
       ) o ON TRUE
       WHERE c.tenant_id = $1
         AND c.status IN ('discharged', 'post_discharge_followup')
         AND c.updated_at > NOW() - INTERVAL '200 days'
         AND NOT EXISTS (
           SELECT 1 FROM outreach_contacts oc WHERE oc.case_id = c.id AND oc.track = 'post_discharge'
         )
       LIMIT 200`,
      [tenantId]
    ),

    /** Files the reply where the team answers patients: a case and a message. */
    async handOff(contact, { text, analysis, case_id, priority }) {
      let caseId = case_id || null;
      let patientId = contact.patient_id || null;

      if (!patientId) {
        const { resolvePatientIdentity } = require('../memory');
        const resolved = await resolvePatientIdentity(db, tenantId, {
          email: contact.email, phone: contact.phone, name: contact.name, country: contact.country, channel: 'outreach',
        });
        patientId = resolved.patient_id;
      }

      if (!caseId && patientId) {
        const open = await one(
          `SELECT id FROM cases WHERE patient_id = $1 AND tenant_id = $2
             AND status NOT IN ('closed', 'discharged', 'post_discharge_followup')
           ORDER BY created_at DESC LIMIT 1`,
          [patientId, tenantId]
        );
        caseId = open?.id || null;
      }

      const channel = contact.phone && !contact.email ? 'WHATSAPP' : 'EMAIL';
      if (!caseId) {
        const created = await one(
          `INSERT INTO cases (patient_id, tenant_id, status, channel, priority, health_condition, stay_duration_days, case_summary)
           VALUES ($1, $2, 'new_inquiry', $3, $4, $5, $6, $7) RETURNING id`,
          [patientId, tenantId, channel, priority, analysis.details.condition || contact.condition_hint || null,
           analysis.details.duration_days || null, `Replied to outreach: ${analysis.label}`]
        );
        caseId = created.id;
      } else if (priority === 'HIGH') {
        await db.query(`UPDATE cases SET priority = 'HIGH', updated_at = NOW() WHERE id = $1`, [caseId]);
      }

      // The live channel path has already stored the inbound message.
      if (!case_id) {
        await db.query(
          `INSERT INTO messages (case_id, sender_type, channel, content, metadata) VALUES ($1, 'PATIENT', $2, $3, $4)`,
          [caseId, channel, text, JSON.stringify({ source: 'outreach', category: analysis.category })]
        );
      }
      return { case_id: caseId };
    },

    async notify({ recipient_role, notification_type, title, body, case_id = null, priority = 'NORMAL' }) {
      await db.query(
        `INSERT INTO team_notifications (tenant_id, recipient_role, notification_type, title, body, case_id, priority)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [tenantId, recipient_role, notification_type, title, body, case_id, priority]
      );
    },

    async audit({ action_type, actor, actor_type = 'SYSTEM', case_id = null, patient = null, details = '' }) {
      try {
        await db.query(
          `INSERT INTO audit_logs (tenant_id, action_type, actor, actor_type, case_id, details) VALUES ($1, $2, $3, $4, $5, $6)`,
          [tenantId, action_type, actor, actor_type, case_id, JSON.stringify({ details, patient })]
        );
      } catch (err) {
        // The action itself succeeded; a missing audit line must not undo it.
        logger.warn('Outreach audit write failed', { action_type, error: err.message });
      }
    },
  };

  async function withContacts(messages) {
    if (!messages.length) return [];
    const ids = [...new Set(messages.map((m) => m.contact_id))];
    const contacts = await all('SELECT * FROM outreach_contacts WHERE id = ANY($1::uuid[]) AND tenant_id = $2', [ids, tenantId]);
    const byId = new Map(contacts.map((c) => [c.id, c]));
    return messages.map((m) => ({ ...m, contact: byId.get(m.contact_id) })).filter((m) => m.contact);
  }
}

module.exports = { createSqlRepo };
