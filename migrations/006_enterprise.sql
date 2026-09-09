-- ============================================================
-- AyuIQ Migration 006 — Multi-Tenant Enterprise
-- Phase 6: Billing, usage tracking, white-label, subscriptions
-- ============================================================

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM schema_migrations WHERE version = '006') THEN
    RAISE NOTICE 'Migration 006 already applied — skipping'; RETURN;
  END IF;
END $$;

-- ============================================================
-- EXTEND TENANTS TABLE
-- ============================================================

ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS plan               TEXT    DEFAULT 'starter',  -- 'starter'|'professional'|'enterprise'
  ADD COLUMN IF NOT EXISTS plan_started_at    TIMESTAMPTZ DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS plan_expires_at    TIMESTAMPTZ DEFAULT NOW() + INTERVAL '30 days',
  ADD COLUMN IF NOT EXISTS is_trial           BOOLEAN DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS billing_email      TEXT    DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS billing_name       TEXT    DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS -- White-label branding overrides
                           white_label_name   TEXT    DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS white_label_logo   TEXT    DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS white_label_color  TEXT    DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS custom_domain      TEXT    DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS onboarding_done    BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS created_by         TEXT    DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS suspended          BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS suspension_reason  TEXT    DEFAULT NULL;

-- ============================================================
-- SUBSCRIPTION PLANS
-- What each plan includes. Referenced by billing.
-- ============================================================

CREATE TABLE IF NOT EXISTS subscription_plans (
    id                  TEXT PRIMARY KEY,              -- 'starter'|'professional'|'enterprise'
    name                TEXT NOT NULL,
    price_usd_monthly   FLOAT NOT NULL,
    price_usd_yearly    FLOAT NOT NULL,
    max_cases_per_month INTEGER DEFAULT 100,
    max_staff_users     INTEGER DEFAULT 3,
    max_channels        INTEGER DEFAULT 2,             -- number of channels (WhatsApp, email, etc.)
    auto_send_enabled   BOOLEAN DEFAULT FALSE,
    memory_enabled      BOOLEAN DEFAULT TRUE,
    learning_enabled    BOOLEAN DEFAULT FALSE,
    api_access          BOOLEAN DEFAULT FALSE,
    white_label         BOOLEAN DEFAULT FALSE,
    support_level       TEXT    DEFAULT 'email',       -- 'email'|'priority'|'dedicated'
    created_at          TIMESTAMPTZ DEFAULT NOW()
);

INSERT INTO subscription_plans VALUES
  ('starter',      'Starter',      49,   490,  100,  3,  2, FALSE, TRUE,  FALSE, FALSE, FALSE, 'email',     NOW()),
  ('professional', 'Professional', 149,  1490, 500,  10, 5, TRUE,  TRUE,  TRUE,  FALSE, FALSE, 'priority',  NOW()),
  ('enterprise',   'Enterprise',   499,  4990, 9999, 50, 8, TRUE,  TRUE,  TRUE,  TRUE,  TRUE,  'dedicated', NOW())
ON CONFLICT (id) DO NOTHING;

-- ============================================================
-- USAGE TRACKING
-- Records monthly API/AI usage per tenant for billing.
-- ============================================================

CREATE TABLE IF NOT EXISTS usage_records (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       TEXT REFERENCES tenants(id),
    period_month    TEXT NOT NULL,          -- 'YYYY-MM'
    cases_processed INTEGER DEFAULT 0,
    messages_in     INTEGER DEFAULT 0,
    messages_out    INTEGER DEFAULT 0,
    ai_calls        INTEGER DEFAULT 0,
    ai_tokens_used  INTEGER DEFAULT 0,
    auto_sends      INTEGER DEFAULT 0,
    embeddings_gen  INTEGER DEFAULT 0,
    cost_usd        FLOAT   DEFAULT 0.0,    -- estimated AI cost for this period
    updated_at      TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (tenant_id, period_month)
);

CREATE INDEX IF NOT EXISTS idx_usage_tenant ON usage_records(tenant_id);

-- Helper function: increment usage counter
CREATE OR REPLACE FUNCTION increment_usage(
  p_tenant_id TEXT,
  p_field     TEXT,
  p_amount    INTEGER DEFAULT 1
) RETURNS VOID AS $$
DECLARE
  p_month TEXT := TO_CHAR(NOW(), 'YYYY-MM');
BEGIN
  INSERT INTO usage_records (tenant_id, period_month)
  VALUES (p_tenant_id, p_month)
  ON CONFLICT (tenant_id, period_month) DO NOTHING;

  EXECUTE format(
    'UPDATE usage_records SET %I = %I + $1, updated_at = NOW() WHERE tenant_id = $2 AND period_month = $3',
    p_field, p_field
  ) USING p_amount, p_tenant_id, p_month;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- TENANT INVITATIONS
-- Staff invite system — admin invites staff by email.
-- ============================================================

CREATE TABLE IF NOT EXISTS tenant_invitations (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   TEXT REFERENCES tenants(id),
    email       TEXT NOT NULL,
    role        TEXT NOT NULL DEFAULT 'reception',
    token       TEXT NOT NULL UNIQUE,
    invited_by  UUID REFERENCES staff_users(id),
    expires_at  TIMESTAMPTZ DEFAULT NOW() + INTERVAL '7 days',
    accepted_at TIMESTAMPTZ DEFAULT NULL,
    created_at  TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- ONBOARDING CHECKLIST
-- Tracks each tenant's setup progress.
-- ============================================================

CREATE TABLE IF NOT EXISTS onboarding_steps (
    tenant_id   TEXT REFERENCES tenants(id),
    step        TEXT NOT NULL,              -- 'kb_uploaded'|'whatsapp_connected'|'staff_invited'|'test_sent'|'auto_send_reviewed'
    completed   BOOLEAN DEFAULT FALSE,
    completed_at TIMESTAMPTZ DEFAULT NULL,
    PRIMARY KEY (tenant_id, step)
);

INSERT INTO schema_migrations (version, description)
VALUES ('006', 'Phase 6 Enterprise — plans, usage tracking, white-label, onboarding steps')
ON CONFLICT (version) DO NOTHING;
