/**
 * AyuIQ — Intake Form Auto-Fill
 *
 * After a patient has exchanged 3+ messages, their conversation
 * likely contains enough data to pre-fill the intake form.
 * This module extracts form fields from the conversation memory
 * and returns a pre-filled form object.
 *
 * The intake form link can then be sent to the patient pre-filled
 * (via URL params or email), saving them from re-entering data.
 *
 * Public API:
 *   generateIntakeForm(db, caseId, tenantId) → form object
 *   buildPrefilledURL(baseUrl, formData)     → string
 */

const { getPatientProfile } = require('../memory/longterm');
const { logger } = require('../utils/logger');

// ─────────────────────────────────────────────────────────────
// GENERATE INTAKE FORM
// Pulls from long-term memory and structures into form fields.
// ─────────────────────────────────────────────────────────────

async function generateIntakeForm(db, caseId, tenantId = 'default') {
  const profile = await getPatientProfile(db, caseId);
  const facts   = { ...profile.key_facts, ...profile.learned_preferences };

  // Also fetch the case/patient DB record for any fields memory doesn't have
  let patient = {};
  if (db && caseId) {
    try {
      const r = await db.query(`
        SELECT p.name, p.email, p.phone, p.country, p.city, p.age, p.gender,
               c.health_condition, c.status
        FROM cases c JOIN patients p ON p.id = c.patient_id
        WHERE c.id = $1
      `, [caseId]);
      if (r.rows.length > 0) patient = r.rows[0];
    } catch { /* non-fatal */ }
  }

  const form = {
    // Personal
    full_name:            facts.patient_name       || patient.name        || '',
    email:                patient.email                                    || '',
    phone:                patient.phone                                    || '',
    age:                  facts.age                || patient.age          || '',
    gender:               facts.gender             || patient.gender       || '',
    country:              facts.country            || patient.country      || '',
    city:                 facts.city               || patient.city         || '',

    // Health
    primary_health_concern: facts.health_condition || patient.health_condition || '',
    health_history:         facts.health_history                           || '',
    allergies:              facts.allergies                                || '',
    current_medications:    facts.medications                              || '',

    // Stay
    preferred_arrival_date: facts.arrival_date                            || '',
    intended_stay_days:     facts.stay_duration_days                      || '',
    travel_companions:      facts.travel_companions                        || '',

    // Preferences
    dietary_restrictions:   facts.dietary_restrictions                    || '',
    room_preference:        facts.room_preference                         || '',
    language_preference:    facts.language_preference                     || '',

    // Meta
    prefill_confidence:     computePrefillConfidence(facts, patient),
    fields_prefilled:       countNonEmpty({ ...facts, ...patient }),
    generated_at:           new Date().toISOString(),
  };

  return form;
}

// ─────────────────────────────────────────────────────────────
// BUILD PRE-FILLED URL
// Encodes form data as query params for web intake form.
// ─────────────────────────────────────────────────────────────

function buildPrefilledURL(baseUrl, formData) {
  const params = new URLSearchParams();
  const fieldMap = {
    full_name:              'name',
    email:                  'email',
    phone:                  'phone',
    age:                    'age',
    country:                'country',
    primary_health_concern: 'health',
    preferred_arrival_date: 'arrival',
    intended_stay_days:     'duration',
    dietary_restrictions:   'diet',
  };

  for (const [formKey, urlKey] of Object.entries(fieldMap)) {
    if (formData[formKey]) params.set(urlKey, formData[formKey]);
  }

  return `${baseUrl}?${params.toString()}`;
}

// ─────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────

function computePrefillConfidence(facts, patient) {
  const keyFields = ['patient_name', 'health_condition', 'arrival_date', 'country'];
  const filled    = keyFields.filter(k => facts[k] || patient[k.replace('patient_', '')]).length;
  return Math.round((filled / keyFields.length) * 100);
}

function countNonEmpty(obj) {
  return Object.values(obj).filter(v => v !== null && v !== undefined && v !== '').length;
}

module.exports = { generateIntakeForm, buildPrefilledURL };
