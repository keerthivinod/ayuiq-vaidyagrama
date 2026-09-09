/**
 * AyuIQ — Patient Data Access Audit
 *
 * Records WHO looked at WHICH patient's information, and WHEN.
 *
 * The system already audited changes — logins, draft approvals, payment
 * verifications — in 6 of 18 route modules. It audited no reads at all.
 *
 * That gap matters specifically:
 *
 *   - India's DPDP Act 2023 requires a Data Fiduciary to demonstrate what
 *     was done with personal data, not only what was altered.
 *   - GDPR Article 15 gives the hospital's UK and EU patients a right to
 *     know who accessed their records. That question cannot be answered
 *     from change logs.
 *   - Insider misuse — a staff member browsing a patient's file with no
 *     clinical reason — leaves no trace whatsoever without read auditing,
 *     and is the most common real-world breach in a clinical setting.
 *
 * Design notes:
 *
 *   - Never blocks the request. An audit failure is logged loudly but must
 *     not prevent a clinician from seeing a patient's record.
 *   - Writes after the response, so it adds no latency to the request.
 *   - Records identifiers and the access context, never record contents:
 *     an audit table full of copied medical history is a second copy of
 *     the data to protect.
 *   - Only records successful reads. A 404 or 403 reveals nothing.
 *
 * Usage:
 *   router.get('/:id', authenticate, authorise('cases:read'),
 *              auditPatientAccess('case'), handler)
 */

const { logger } = require('../utils/logger');

// Set by server.js once the pool is available, so route modules do not
// each have to thread a db handle into the middleware.
let pool = null;

function setAuditPool(dbPool) {
  pool = dbPool;
}

/**
 * @param {string} resourceType  what is being read: 'case', 'patient',
 *                               'message', 'medical_report', 'booking'
 * @param {object} [options]
 * @param {string} [options.idParam='id']  route param holding the record id
 */
function auditPatientAccess(resourceType, options = {}) {
  const idParam = options.idParam || 'id';

  return function auditMiddleware(req, res, next) {
    res.on('finish', () => {
      // Only successful reads are recorded. A refused or missing record
      // discloses nothing, so logging it adds noise without adding safety.
      if (res.statusCode < 200 || res.statusCode >= 300) return;
      if (!pool || !req.user) return;

      const record = {
        tenant_id:     req.user.tenant_id || 'default',
        actor_id:      req.user.id || null,
        actor_role:    req.user.role || null,
        resource_type: resourceType,
        resource_id:   req.params?.[idParam] || null,
        action:        req.method === 'GET' ? 'read' : req.method.toLowerCase(),
        request_id:    req.id || null,
        ip_address:    req.ip || null,
        // Query string can carry a search term, which is itself a signal
        // when reviewing whether a search was clinically justified.
        query_context: Object.keys(req.query || {}).length
          ? JSON.stringify(req.query).slice(0, 500)
          : null,
      };

      pool.query(`
        INSERT INTO phi_access_log
          (tenant_id, actor_id, actor_role, resource_type, resource_id,
           action, request_id, ip_address, query_context)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
      `, [
        record.tenant_id, record.actor_id, record.actor_role,
        record.resource_type, record.resource_id, record.action,
        record.request_id, record.ip_address, record.query_context,
      ]).catch((err) => {
        // Loud, because an unrecorded access is a compliance gap. Still
        // non-blocking: a failing audit table must not stop a clinician
        // from opening a patient's file.
        logger.error('PHI access NOT audited — compliance gap', {
          error: err.message,
          resource_type: resourceType,
          actor_id: record.actor_id,
          request_id: record.request_id,
        });
      });
    });

    next();
  };
}

module.exports = { auditPatientAccess, setAuditPool };
