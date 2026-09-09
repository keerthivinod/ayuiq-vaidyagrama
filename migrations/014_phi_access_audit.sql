-- ─────────────────────────────────────────────────────────────
-- AyuIQ — Migration 014: Patient Data Access Audit
--
-- The system audited CHANGES — logins, draft approvals, payment
-- verifications — in 6 of 18 route modules. It audited no READS at all.
--
-- For a hospital handling international patients' medical records, read
-- auditing is the specific control regulators ask about:
--
--   * India's DPDP Act 2023 requires a Data Fiduciary to demonstrate what
--     was done with personal data, not only what was altered.
--   * GDPR Article 15 gives the hospital's UK and EU patients a right to
--     know who accessed their records — unanswerable from change logs.
--   * Insider misuse (browsing a patient's file with no clinical reason)
--     leaves no trace at all without it, and is the most common
--     real-world breach in a clinical setting.
--
-- Idempotent: safe to run repeatedly.
-- ─────────────────────────────────────────────────────────────

BEGIN;

CREATE TABLE IF NOT EXISTS phi_access_log (
    id             BIGSERIAL PRIMARY KEY,
    tenant_id      TEXT        NOT NULL DEFAULT 'default',

    -- Who
    actor_id       UUID,
    actor_role     TEXT,

    -- What
    resource_type  TEXT        NOT NULL,   -- 'case' | 'patient' | 'message' | 'medical_report' | 'booking'
    resource_id    TEXT,
    action         TEXT        NOT NULL DEFAULT 'read',

    -- Context
    request_id     TEXT,
    ip_address     TEXT,
    query_context  TEXT,

    accessed_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE phi_access_log IS
    'Every successful read of patient-identifiable data. Deliberately '
    'records identifiers and context only, never record contents — an '
    'audit table full of copied medical history would be a second copy '
    'of the data to protect.';

COMMENT ON COLUMN phi_access_log.query_context IS
    'Query parameters on the request. A search term is itself evidence '
    'when reviewing whether an access was clinically justified.';

-- ── Indexes for the questions this table exists to answer ────

-- "Who accessed this patient's record?" (GDPR Art. 15 subject request)
CREATE INDEX IF NOT EXISTS idx_phi_access_resource
    ON phi_access_log (resource_type, resource_id, accessed_at DESC);

-- "What did this staff member look at?" (insider misuse review)
CREATE INDEX IF NOT EXISTS idx_phi_access_actor
    ON phi_access_log (actor_id, accessed_at DESC);

-- "What happened during this window?" (incident investigation)
CREATE INDEX IF NOT EXISTS idx_phi_access_time
    ON phi_access_log (accessed_at DESC);

CREATE INDEX IF NOT EXISTS idx_phi_access_tenant
    ON phi_access_log (tenant_id, accessed_at DESC);

-- ─────────────────────────────────────────────────────────────
-- SUBJECT ACCESS REPORT
--
-- Answers "who has looked at my records?" directly. Without this, that
-- request requires a developer and an ad-hoc query.
-- ─────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW v_patient_access_report AS
SELECT
    l.resource_type,
    l.resource_id,
    l.accessed_at,
    l.action,
    COALESCE(s.name, l.actor_id::TEXT, 'system') AS accessed_by,
    s.role                                       AS accessed_by_role,
    s.department                                 AS accessed_by_department,
    l.tenant_id
FROM phi_access_log l
LEFT JOIN staff_users s ON s.id = l.actor_id
ORDER BY l.accessed_at DESC;

COMMENT ON VIEW v_patient_access_report IS
    'Human-readable access history. Filter by resource_id to answer a '
    'patient''s subject access request about who viewed their record.';

-- ─────────────────────────────────────────────────────────────
-- UNUSUAL ACCESS MONITOR
--
-- A staff member reading an unusually large number of distinct patient
-- records in one day is the signature of bulk export or browsing. This
-- surfaces it; it is a prompt to ask, not proof of wrongdoing.
-- ─────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW v_unusual_phi_access AS
SELECT
    l.actor_id,
    COALESCE(s.name, l.actor_id::TEXT)      AS staff_name,
    s.role,
    DATE(l.accessed_at)                      AS access_date,
    COUNT(DISTINCT l.resource_id)            AS distinct_records,
    COUNT(*)                                 AS total_accesses
FROM phi_access_log l
LEFT JOIN staff_users s ON s.id = l.actor_id
WHERE l.accessed_at > NOW() - INTERVAL '30 days'
GROUP BY l.actor_id, s.name, s.role, DATE(l.accessed_at)
HAVING COUNT(DISTINCT l.resource_id) > 50
ORDER BY distinct_records DESC;

COMMENT ON VIEW v_unusual_phi_access IS
    'Staff who opened more than 50 distinct patient records in one day. '
    'Tune the threshold to the hospital''s real caseload before relying '
    'on it — an admissions coordinator during a busy intake week may '
    'legitimately exceed it.';

-- ─────────────────────────────────────────────────────────────
-- RETENTION
--
-- Access logs are themselves personal data and cannot be kept forever.
-- Seven years matches common medical-record retention in India; confirm
-- against the hospital's own policy and local counsel before relying on
-- this figure.
-- ─────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION prune_phi_access_log(retain_years INTEGER DEFAULT 7)
RETURNS INTEGER
LANGUAGE plpgsql
AS $$
DECLARE
    removed INTEGER;
BEGIN
    DELETE FROM phi_access_log
    WHERE accessed_at < NOW() - (retain_years || ' years')::INTERVAL;
    GET DIAGNOSTICS removed = ROW_COUNT;
    RAISE NOTICE 'Pruned % phi_access_log rows older than % years', removed, retain_years;
    RETURN removed;
END $$;

COMMENT ON FUNCTION prune_phi_access_log IS
    'Deletes access-log rows past the retention period. Schedule annually. '
    'Verify the retention figure against hospital policy and local counsel.';

COMMIT;
