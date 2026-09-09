/**
 * AyuIQ — Cross-Channel Patient Identity Resolution
 *
 * Solves the problem: a patient messages on WhatsApp Monday,
 * emails Tuesday, and fills a web form Wednesday — are these
 * the same person? This module answers that.
 *
 * Strategy:
 *   1. Exact match — same phone or email already linked to a patient_id
 *   2. Fuzzy match — same name + country in a recent case (confidence 0.6)
 *   3. Create new — if no match, create a new patient record
 *
 * All channel identifiers are stored in `patient_identity_links`.
 * Once linked, all sessions use the same patient_id regardless of
 * which channel the patient contacts from.
 *
 * Public API:
 *   resolvePatientIdentity(db, tenantId, identifiers)  → { patient_id, is_new, confidence }
 *   linkIdentifier(db, tenantId, patientId, channel, identifier)
 *   getPatientByIdentifier(db, tenantId, identifier)   → patient | null
 */

const { logger } = require('../utils/logger');

// ─────────────────────────────────────────────────────────────
// RESOLVE PATIENT IDENTITY
// Main entry point. Takes an object of known identifiers and
// returns the canonical patient_id.
//
// identifiers = {
//   phone:    '+91-9876543210',   (WhatsApp / SMS)
//   email:    'patient@email.com',
//   name:     'Ramesh Kumar',     (helps with fuzzy match)
//   country:  'India',
//   channel:  'whatsapp'
// }
// ─────────────────────────────────────────────────────────────

async function resolvePatientIdentity(db, tenantId, identifiers = {}) {
  if (!db) return { patient_id: null, is_new: false, confidence: 0 };

  const { phone, email, name, country, channel = 'unknown' } = identifiers;

  // ── Step 1: Exact match on phone ────────────────────────────
  if (phone) {
    const match = await getPatientByIdentifier(db, tenantId, normalisePhone(phone));
    if (match) {
      logger.debug('Patient resolved by phone', { patient_id: match.id, channel });
      // Ensure email is also linked if we now know it
      if (email) await linkIdentifier(db, tenantId, match.id, 'email', email, channel, 0.9);
      return { patient_id: match.id, is_new: false, confidence: 1.0 };
    }
  }

  // ── Step 2: Exact match on email ────────────────────────────
  if (email) {
    const match = await getPatientByIdentifier(db, tenantId, email.toLowerCase().trim());
    if (match) {
      logger.debug('Patient resolved by email', { patient_id: match.id, channel });
      if (phone) await linkIdentifier(db, tenantId, match.id, channel, normalisePhone(phone), channel, 1.0);
      return { patient_id: match.id, is_new: false, confidence: 1.0 };
    }
  }

  // ── Step 3: Check patients table directly (email column) ─────
  if (email) {
    try {
      const r = await db.query(
        'SELECT id FROM patients WHERE email = $1 AND tenant_id = $2 LIMIT 1',
        [email.toLowerCase().trim(), tenantId]
      );
      if (r.rows.length > 0) {
        const patientId = r.rows[0].id;
        // Back-fill the identity link
        await linkIdentifier(db, tenantId, patientId, 'email', email.toLowerCase().trim(), channel, 1.0);
        if (phone) await linkIdentifier(db, tenantId, patientId, channel, normalisePhone(phone), channel, 1.0);
        return { patient_id: patientId, is_new: false, confidence: 1.0 };
      }
    } catch (err) {
      logger.warn('Patient email lookup error', { error: err.message });
    }
  }

  // ── Step 4: Fuzzy match on name + country ────────────────────
  if (name) {
    const fuzzyMatch = await fuzzyMatchByName(db, tenantId, name, country);
    if (fuzzyMatch) {
      logger.info('Patient resolved by fuzzy name match', {
        patient_id: fuzzyMatch.id,
        confidence: 0.6,
        channel,
      });
      // Store this link with lower confidence
      const identifier = phone ? normalisePhone(phone) : (email || name);
      await linkIdentifier(db, tenantId, fuzzyMatch.id, channel, identifier, channel, 0.6);
      return { patient_id: fuzzyMatch.id, is_new: false, confidence: 0.6 };
    }
  }

  // ── Step 5: Create new patient ────────────────────────────────
  const newPatientId = await createNewPatient(db, tenantId, identifiers);
  if (!newPatientId) {
    return { patient_id: null, is_new: false, confidence: 0 };
  }

  // Link the identifiers we have
  if (phone) {
    await linkIdentifier(db, tenantId, newPatientId, channel, normalisePhone(phone), channel, 1.0);
  }
  if (email) {
    await linkIdentifier(db, tenantId, newPatientId, 'email', email.toLowerCase().trim(), channel, 1.0);
  }

  logger.info('New patient created', { patient_id: newPatientId, channel, tenant_id: tenantId });
  return { patient_id: newPatientId, is_new: true, confidence: 1.0 };
}

// ─────────────────────────────────────────────────────────────
// GET PATIENT BY IDENTIFIER
// Looks up a patient_id from the identity links table.
// Returns the patient row or null.
// ─────────────────────────────────────────────────────────────

async function getPatientByIdentifier(db, tenantId, identifier) {
  if (!db || !identifier) return null;

  try {
    const r = await db.query(`
      SELECT p.*
      FROM patient_identity_links pil
      JOIN patients p ON p.id = pil.patient_id
      WHERE pil.tenant_id = $1
        AND pil.identifier = $2
      LIMIT 1
    `, [tenantId, identifier]);

    return r.rows.length > 0 ? r.rows[0] : null;
  } catch (err) {
    logger.warn('getPatientByIdentifier error', { error: err.message });
    return null;
  }
}

// ─────────────────────────────────────────────────────────────
// LINK IDENTIFIER
// Adds or updates an identity link for a patient.
// Safe to call multiple times — uses ON CONFLICT DO UPDATE.
// ─────────────────────────────────────────────────────────────

async function linkIdentifier(db, tenantId, patientId, channel, identifier, sourceChannel, confidence = 1.0) {
  if (!db || !patientId || !identifier) return;

  try {
    await db.query(`
      INSERT INTO patient_identity_links
        (patient_id, channel, identifier, confidence, verified, tenant_id)
      VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT (tenant_id, channel, identifier) DO UPDATE SET
        confidence = GREATEST(patient_identity_links.confidence, $4),
        verified   = CASE WHEN $4 >= 1.0 THEN true ELSE patient_identity_links.verified END
    `, [
      patientId,
      channel,
      identifier,
      confidence,
      confidence >= 1.0,
      tenantId,
    ]);
  } catch (err) {
    logger.warn('linkIdentifier error', { error: err.message, patient_id: patientId });
  }
}

// ─────────────────────────────────────────────────────────────
// FUZZY MATCH BY NAME
// Last resort: look for a patient with the same name (case-insensitive)
// who has a recent case (within 2 years). Uses country as a
// tiebreaker but not a hard filter.
// ─────────────────────────────────────────────────────────────

async function fuzzyMatchByName(db, tenantId, name, country) {
  if (!name || name.trim().length < 3) return null;

  const nameCleaned = name.trim().toLowerCase();

  try {
    let r;
    if (country) {
      // Try exact name + country first
      r = await db.query(`
        SELECT p.id, p.name, p.country
        FROM patients p
        WHERE p.tenant_id = $1
          AND LOWER(p.name) = $2
          AND LOWER(COALESCE(p.country, '')) = LOWER($3)
          AND p.created_at > NOW() - INTERVAL '2 years'
        LIMIT 1
      `, [tenantId, nameCleaned, country]);
    }

    if (!r || r.rows.length === 0) {
      // Try name only
      r = await db.query(`
        SELECT p.id, p.name, p.country
        FROM patients p
        WHERE p.tenant_id = $1
          AND LOWER(p.name) = $2
          AND p.created_at > NOW() - INTERVAL '2 years'
        LIMIT 1
      `, [tenantId, nameCleaned]);
    }

    return r && r.rows.length > 0 ? r.rows[0] : null;
  } catch (err) {
    logger.warn('fuzzyMatchByName error', { error: err.message });
    return null;
  }
}

// ─────────────────────────────────────────────────────────────
// CREATE NEW PATIENT
// Creates a bare-minimum patient record. Full details are
// filled in later by the fact extractor (longterm.js).
// ─────────────────────────────────────────────────────────────

async function createNewPatient(db, tenantId, identifiers) {
  const { name, email, phone, country, channel } = identifiers;

  try {
    // Derive a display name if not provided
    const displayName = name || deriveNameFromContact(phone, email);

    const r = await db.query(`
      INSERT INTO patients
        (name, email, phone, country, source_channel, tenant_id, status)
      VALUES ($1, $2, $3, $4, $5, $6, 'inquiry')
      ON CONFLICT (email) WHERE email IS NOT NULL DO UPDATE SET
        name    = COALESCE(patients.name, $1),
        phone   = COALESCE(patients.phone, $3),
        country = COALESCE(patients.country, $4)
      RETURNING id
    `, [
      displayName,
      email ? email.toLowerCase().trim() : null,
      phone ? normalisePhone(phone) : null,
      country || null,
      channel || 'unknown',
      tenantId,
    ]);

    return r.rows.length > 0 ? r.rows[0].id : null;
  } catch (err) {
    logger.error('createNewPatient error', { error: err.message });
    return null;
  }
}

// ─────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────

function normalisePhone(phone) {
  if (!phone) return null;
  // Strip all non-digit characters except leading +
  return phone.replace(/[^\d+]/g, '').trim();
}

function deriveNameFromContact(phone, email) {
  if (email) {
    // Turn "john.doe@example.com" → "John Doe"
    const local = email.split('@')[0];
    return local
      .replace(/[._-]+/g, ' ')
      .split(' ')
      .map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join(' ')
      .trim() || 'Guest Patient';
  }
  if (phone) return `Patient (${phone.slice(-4)})`; // Last 4 digits
  return 'Unknown Patient';
}

module.exports = {
  resolvePatientIdentity,
  linkIdentifier,
  getPatientByIdentifier,
};
