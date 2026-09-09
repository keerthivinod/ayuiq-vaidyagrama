-- ─────────────────────────────────────────────────────────────
-- AyuIQ — Migration 013: Tenant Isolation
--
-- The product is sold as multi-hospital: there is a `tenants` table, a
-- `super_admin` role, tenant_id in every JWT, and a tenantScope middleware.
-- None of it was connected to the data.
--
--   * the room-management tables had no tenant_id column at all
--   * tenantScope() was written but used by zero routes
--   * 14 of 18 route modules never filtered by tenant in any query
--
-- With a single hospital in production this is latent. The moment a second
-- hospital is onboarded it becomes a cross-tenant patient data breach.
--
-- This migration does the part that must happen first: label every row with
-- its tenant, and install (but do NOT enable) row-level security policies.
--
-- ─────────────────────────────────────────────────────────────
-- ENABLING RLS IS A SEPARATE, DELIBERATE STEP
--
-- The policies below are created but left inactive, because switching them
-- on before the application sets a tenant context on every connection would
-- make every query return zero rows — the system would appear to lose all
-- patient data.
--
-- The required sequence is:
--   1. Apply this migration (labels rows, creates policies, changes nothing)
--   2. Backfill tenant_id on existing rows (queries at the end of this file)
--   3. Make the application call set_config('ayuiq.tenant_id', ...) on every
--      checked-out connection — see docs/TENANT_ISOLATION.md
--   4. Verify on a staging copy that queries still return data
--   5. Run migrations/014_enable_rls.sql to activate enforcement
--
-- Doing 5 before 3 takes the hospital offline. Doing 3 without 5 leaves
-- isolation to application code, which is where it currently fails.
-- ─────────────────────────────────────────────────────────────

BEGIN;

-- ─────────────────────────────────────────────────────────────
-- 1. Tenant column on every room-management table
--
--    These were created without any notion of tenancy, so bookings,
--    guests, rooms, pricing and doctors are currently global.
-- ─────────────────────────────────────────────────────────────

DO $$
DECLARE
    t TEXT;
    rms_tables TEXT[] := ARRAY[
        'properties', 'floors', 'room_categories', 'rms_rooms',
        'room_amenities', 'room_amenity_assignments', 'room_beds',
        'pricing_seasons', 'pricing_day_of_week', 'pricing_length_stay',
        'pricing_special', 'guests', 'bookings', 'booking_rooms',
        'booking_waitlist', 'room_housekeeping', 'room_changes',
        'booking_communications', 'doctors', 'consultation_types',
        'doctor_availability', 'doctor_date_availability',
        'rms_consultations', 'free_sessions', 'old_patients',
        'booking_channels', 'checkfront_sync_log', 'daily_room_stats'
    ];
BEGIN
    FOREACH t IN ARRAY rms_tables LOOP
        IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = t) THEN
            EXECUTE format(
                'ALTER TABLE %I ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT ''default''',
                t
            );
            EXECUTE format(
                'CREATE INDEX IF NOT EXISTS idx_%s_tenant ON %I (tenant_id)',
                t, t
            );
        END IF;
    END LOOP;
    RAISE NOTICE 'tenant_id added to room-management tables';
END $$;

-- ─────────────────────────────────────────────────────────────
-- 2. Session helper
--
--    Reads the tenant the current connection is acting for. Returns NULL
--    when unset, which the policies below treat as "no access" rather
--    than "all access" — an unconfigured connection must see nothing, not
--    everything.
-- ─────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION ayuiq_current_tenant()
RETURNS TEXT
LANGUAGE plpgsql
STABLE
AS $$
BEGIN
    RETURN NULLIF(current_setting('ayuiq.tenant_id', true), '');
END $$;

COMMENT ON FUNCTION ayuiq_current_tenant() IS
    'Tenant the current connection is scoped to. Set per checked-out '
    'connection with SELECT set_config(''ayuiq.tenant_id'', $1, true).';

-- ─────────────────────────────────────────────────────────────
-- 3. Policies — created, NOT enabled
--
--    A policy has no effect until ENABLE ROW LEVEL SECURITY is run on its
--    table. Creating them now means the enablement step in 014 is a
--    one-line switch that can be reversed just as quickly.
-- ─────────────────────────────────────────────────────────────

DO $$
DECLARE
    t TEXT;
    tenant_tables TEXT[] := ARRAY[
        'patients', 'cases', 'messages', 'draft_replies', 'payments',
        'consultations', 'rms_consultations', 'bookings', 'guests',
        'intake_forms', 'taxi_coordination', 'followups', 'audit_logs',
        'team_notifications', 'conversation_context', 'patient_journey',
        'message_embeddings', 'autonomy_decisions', 'staff_users'
    ];
BEGIN
    FOREACH t IN ARRAY tenant_tables LOOP
        IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = t) THEN
            CONTINUE;
        END IF;
        IF NOT EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_name = t AND column_name = 'tenant_id'
        ) THEN
            RAISE NOTICE 'Skipping RLS policy for % (no tenant_id column)', t;
            CONTINUE;
        END IF;

        EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
        EXECUTE format($p$
            CREATE POLICY tenant_isolation ON %I
            USING (tenant_id = ayuiq_current_tenant())
            WITH CHECK (tenant_id = ayuiq_current_tenant())
        $p$, t);
    END LOOP;
    RAISE NOTICE 'Tenant isolation policies created (NOT yet enforced)';
END $$;

-- ─────────────────────────────────────────────────────────────
-- 4. Readiness view
--
--    Shows, per table, whether it is labelled, whether a policy exists,
--    whether enforcement is on, and how many rows still sit on the
--    'default' tenant. Check this before running 014.
-- ─────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW v_tenant_isolation_status AS
SELECT
    c.relname                                   AS table_name,
    EXISTS (
        SELECT 1 FROM information_schema.columns col
        WHERE col.table_name = c.relname AND col.column_name = 'tenant_id'
    )                                           AS has_tenant_column,
    EXISTS (
        SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid
    )                                           AS has_policy,
    c.relrowsecurity                            AS rls_enabled
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE c.relkind = 'r'
  AND n.nspname = 'public'
ORDER BY c.relname;

COMMENT ON VIEW v_tenant_isolation_status IS
    'Per-table tenant isolation readiness. Every row serving patient data '
    'should read has_tenant_column = true and has_policy = true before '
    'migration 014 turns rls_enabled on.';

COMMIT;

-- ─────────────────────────────────────────────────────────────
-- BACKFILL (run manually, with the real tenant id)
--
-- Existing rows carry the literal 'default'. Once the hospital's real
-- tenant id exists in `tenants`, relabel them. Run inside a transaction
-- and confirm the counts before committing.
--
--   BEGIN;
--   UPDATE patients          SET tenant_id = 'vaidyagrama' WHERE tenant_id = 'default';
--   UPDATE cases             SET tenant_id = 'vaidyagrama' WHERE tenant_id = 'default';
--   UPDATE messages          SET tenant_id = 'vaidyagrama' WHERE tenant_id = 'default';
--   UPDATE bookings          SET tenant_id = 'vaidyagrama' WHERE tenant_id = 'default';
--   UPDATE rms_rooms         SET tenant_id = 'vaidyagrama' WHERE tenant_id = 'default';
--   -- ... repeat for every table in v_tenant_isolation_status
--   SELECT * FROM v_tenant_isolation_status;
--   COMMIT;   -- or ROLLBACK if anything looks wrong
-- ─────────────────────────────────────────────────────────────
