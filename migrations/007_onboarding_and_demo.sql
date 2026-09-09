-- ─────────────────────────────────────────────────────────────
-- AyuIQ Migration 007 — Onboarding Wizard & Demo Support
-- ─────────────────────────────────────────────────────────────

-- ── Extend tenants table for onboarding wizard ───────────────

ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS onboarding_token        TEXT UNIQUE,
  ADD COLUMN IF NOT EXISTS whatsapp_phone_number_id TEXT,
  ADD COLUMN IF NOT EXISTS whatsapp_access_token    TEXT,
  ADD COLUMN IF NOT EXISTS whatsapp_verify_token    TEXT,
  ADD COLUMN IF NOT EXISTS is_active                BOOLEAN NOT NULL DEFAULT TRUE;

CREATE INDEX IF NOT EXISTS idx_tenants_onboarding_token
  ON tenants (onboarding_token) WHERE onboarding_token IS NOT NULL;

-- ── Extend onboarding_steps with metadata JSONB ──────────────

ALTER TABLE onboarding_steps
  ADD COLUMN IF NOT EXISTS metadata JSONB;

-- ── Ensure users have is_active flag ─────────────────────────

-- The staff table is `staff_users`; a table called `users` has never
-- existed in this schema. "ALTER TABLE users" raised
-- 'relation "users" does not exist' and aborted the migration run here,
-- so nothing from 007 onward had ever reached a database.
--
-- staff_users.is_active is already defined in 001, so this is a no-op
-- retained only to keep the file's intent explicit.
ALTER TABLE staff_users
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

-- ── Trial plan in subscription_plans ─────────────────────────

INSERT INTO subscription_plans (name, display_name, price_usd_monthly, max_cases_per_month,
  max_ai_drafts_per_month, max_channels, max_staff_users,
  features, is_active)
VALUES (
  'trial', 'Free Trial', 0, 50, 100, 2, 3,
  '{"whatsapp":true,"email":false,"instagram":false,"voice":false,
    "ai_drafts":true,"auto_send":false,"learning":false,
    "multi_language":true,"reports":"basic","white_label":false}',
  TRUE
)
ON CONFLICT (name) DO NOTHING;

-- ── Deep health check: record table access times ─────────────
-- This view makes it easy for health.js to confirm tables exist

CREATE OR REPLACE VIEW v_health_table_check AS
SELECT
  (SELECT COUNT(*) FROM tenants)      AS tenants_count,
  -- The staff table is `staff_users`; `users` has never existed, and
  -- this view aborted the whole migration run at file 007.
  (SELECT COUNT(*) FROM staff_users)  AS users_count,
  (SELECT COUNT(*) FROM cases)        AS cases_count,
  (SELECT COUNT(*) FROM messages)     AS messages_count,
  (SELECT COUNT(*) FROM draft_replies) AS drafts_count;

-- ── Index for dashboard queries ──────────────────────────────

CREATE INDEX IF NOT EXISTS idx_draft_replies_tenant_created
  ON draft_replies (tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_messages_tenant_created
  ON messages (tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_cases_tenant_status
  ON cases (tenant_id, status);

CREATE INDEX IF NOT EXISTS idx_payments_case_status
  ON payments (case_id, status);

CREATE INDEX IF NOT EXISTS idx_audit_logs_tenant_created
  ON audit_logs (tenant_id, created_at DESC)
  WHERE created_at > NOW() - INTERVAL '90 days';
