-- ============================================================
-- AyuIQ Migration 003 — Autonomous Operation Tables
-- Phase 3: Confidence scoring, decision audit, auto-send log
-- Run with: node scripts/setup.js --migrate
-- ============================================================

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM schema_migrations WHERE version = '003') THEN
    RAISE NOTICE 'Migration 003 already applied — skipping';
    RETURN;
  END IF;
END $$;

-- ============================================================
-- ADD AUTONOMY COLUMNS TO DRAFT_REPLIES
-- Tracks what the AI decided and why for every draft.
-- ============================================================

ALTER TABLE draft_replies
  ADD COLUMN IF NOT EXISTS confidence_score    FLOAT   DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS autonomy_tier       TEXT    DEFAULT 'suggest',
  ADD COLUMN IF NOT EXISTS auto_send_eligible  BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS sent_by             TEXT    DEFAULT NULL,   -- 'AI_AUTO' | 'STAFF' | NULL
  ADD COLUMN IF NOT EXISTS sent_at             TIMESTAMPTZ DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS decision_reasons    JSONB   DEFAULT '[]';   -- array of reason strings

-- Constraint: tier must be one of the three valid values
DO $$ BEGIN
  ALTER TABLE draft_replies
    ADD CONSTRAINT chk_autonomy_tier
    CHECK (autonomy_tier IN ('auto_send', 'suggest', 'escalate'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ============================================================
-- AUTONOMY DECISIONS
-- Full audit log of every AI autonomy decision.
-- "Why did the AI decide to auto-send / escalate this message?"
-- Invaluable for tuning thresholds and catching mistakes.
-- ============================================================

CREATE TABLE IF NOT EXISTS autonomy_decisions (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id          UUID REFERENCES cases(id) ON DELETE CASCADE,
    draft_reply_id   UUID REFERENCES draft_replies(id) ON DELETE CASCADE,
    tenant_id        TEXT REFERENCES tenants(id) DEFAULT 'default',

    -- Scores
    confidence_score FLOAT   NOT NULL,
    intent_score     FLOAT   DEFAULT NULL,   -- contribution from intent type
    kb_score         FLOAT   DEFAULT NULL,   -- contribution from KB match quality
    entity_score     FLOAT   DEFAULT NULL,   -- contribution from entity completeness
    complexity_score FLOAT   DEFAULT NULL,   -- contribution from message complexity

    -- Decision
    tier             TEXT    NOT NULL,       -- 'auto_send' | 'suggest' | 'escalate'
    hard_rule_fired  TEXT    DEFAULT NULL,   -- name of hard rule that fired (if any)
    reasons          JSONB   DEFAULT '[]',   -- human-readable explanation array
    was_overridden   BOOLEAN DEFAULT FALSE,  -- did staff override this decision?
    override_by      UUID    REFERENCES staff_users(id) DEFAULT NULL,

    -- Outcome tracking (for self-learning — Phase 4)
    staff_approved   BOOLEAN DEFAULT NULL,  -- NULL = pending, TRUE = approved, FALSE = edited/rejected
    staff_edit_ratio FLOAT   DEFAULT NULL,  -- 0.0 = sent as-is, 1.0 = completely rewritten

    created_at       TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_autonomy_case   ON autonomy_decisions(case_id);
CREATE INDEX IF NOT EXISTS idx_autonomy_tier   ON autonomy_decisions(tier);
CREATE INDEX IF NOT EXISTS idx_autonomy_tenant ON autonomy_decisions(tenant_id);

-- ============================================================
-- AUTO SEND LOG
-- Records every message the AI sent autonomously.
-- Separate from autonomy_decisions for easier querying.
-- ============================================================

CREATE TABLE IF NOT EXISTS auto_send_log (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id         UUID REFERENCES cases(id) ON DELETE CASCADE,
    draft_reply_id  UUID REFERENCES draft_replies(id),
    message_id      UUID REFERENCES messages(id),
    tenant_id       TEXT REFERENCES tenants(id) DEFAULT 'default',

    channel         TEXT NOT NULL,          -- 'whatsapp' | 'email'
    recipient       TEXT NOT NULL,          -- phone or email address
    content_preview TEXT,                   -- first 200 chars (for staff digest)
    confidence_score FLOAT,
    delivery_status TEXT DEFAULT 'pending', -- 'pending' | 'sent' | 'failed'
    delivery_error  TEXT DEFAULT NULL,
    staff_notified  BOOLEAN DEFAULT FALSE,

    sent_at         TIMESTAMPTZ DEFAULT NOW(),
    created_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_autosend_case    ON auto_send_log(case_id);
CREATE INDEX IF NOT EXISTS idx_autosend_tenant  ON auto_send_log(tenant_id);
CREATE INDEX IF NOT EXISTS idx_autosend_sent_at ON auto_send_log(sent_at DESC);

-- ============================================================
-- AUTONOMY CONFIGURATION (per-tenant overrides)
-- Hospitals can tune thresholds without a code deployment.
-- Defaults match the system-wide config.
-- ============================================================

CREATE TABLE IF NOT EXISTS autonomy_config (
    tenant_id                TEXT PRIMARY KEY REFERENCES tenants(id),

    -- Confidence thresholds (0–100)
    auto_send_threshold      FLOAT   DEFAULT 92.0,   -- ≥ this → auto_send
    suggest_threshold        FLOAT   DEFAULT 70.0,   -- ≥ this → suggest (staff pre-filled)
    -- Below suggest_threshold → escalate

    -- Feature flags
    auto_send_enabled        BOOLEAN DEFAULT FALSE,  -- master switch (off until hospital approves)
    auto_send_max_per_hour   INTEGER DEFAULT 10,     -- rate limit on auto-sends
    staff_digest_enabled     BOOLEAN DEFAULT TRUE,   -- daily digest of AI actions
    staff_digest_hour        INTEGER DEFAULT 8,      -- hour (0–23, hospital timezone)

    -- Intent overrides (always escalate these, regardless of score)
    always_escalate_intents  TEXT[]  DEFAULT ARRAY['booking_confirmation','payment_query','medical_advice','complaint','emergency'],
    -- Intent overrides (always auto-send these if score qualifies)
    always_suggest_intents   TEXT[]  DEFAULT ARRAY['faq','travel_info','general_info'],

    updated_at               TIMESTAMPTZ DEFAULT NOW()
);

-- Insert default config for the default tenant
INSERT INTO autonomy_config (tenant_id) VALUES ('default')
ON CONFLICT (tenant_id) DO NOTHING;

-- ============================================================
-- HELPER FUNCTION: get_autonomy_config
-- Returns effective config for a tenant (falls back to defaults).
-- ============================================================

CREATE OR REPLACE FUNCTION get_autonomy_config(p_tenant_id TEXT)
RETURNS autonomy_config AS $$
DECLARE
  cfg autonomy_config;
BEGIN
  SELECT * INTO cfg FROM autonomy_config WHERE tenant_id = p_tenant_id;
  IF NOT FOUND THEN
    SELECT * INTO cfg FROM autonomy_config WHERE tenant_id = 'default';
  END IF;
  RETURN cfg;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- Record migration
-- ============================================================

INSERT INTO schema_migrations (version, description)
VALUES ('003', 'Phase 3 Autonomous Operation — confidence scoring, decision audit, auto-send log, per-tenant config')
ON CONFLICT (version) DO NOTHING;
