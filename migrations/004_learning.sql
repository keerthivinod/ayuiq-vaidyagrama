-- ============================================================
-- AyuIQ Migration 004 — Self-Learning Tables
-- Phase 4: Edit feedback capture, pattern analysis, prompt improvement
-- Run with: node scripts/setup.js --migrate
-- ============================================================

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM schema_migrations WHERE version = '004') THEN
    RAISE NOTICE 'Migration 004 already applied — skipping';
    RETURN;
  END IF;
END $$;

-- ============================================================
-- DRAFT EDIT FEEDBACK
-- Every time a staff member edits an AI draft before sending,
-- we record the original draft, the final sent content, and
-- how much was changed. This is the raw training signal.
-- ============================================================

CREATE TABLE IF NOT EXISTS draft_edit_feedback (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           TEXT REFERENCES tenants(id) DEFAULT 'default',
    case_id             UUID REFERENCES cases(id) ON DELETE CASCADE,
    draft_reply_id      UUID REFERENCES draft_replies(id) ON DELETE CASCADE,
    message_id          UUID REFERENCES messages(id) ON DELETE SET NULL,

    -- The original AI output
    ai_draft            TEXT NOT NULL,
    -- What staff actually sent
    final_content       TEXT NOT NULL,

    -- Quantitative change metrics
    edit_ratio          FLOAT NOT NULL DEFAULT 0.0,  -- 0.0 = sent as-is, 1.0 = fully rewritten
    char_diff           INTEGER DEFAULT 0,            -- absolute character difference
    words_added         INTEGER DEFAULT 0,
    words_removed       INTEGER DEFAULT 0,

    -- Outcome classification (computed by analyzer)
    edit_category       TEXT DEFAULT NULL,  -- 'none' | 'minor_tone' | 'info_added' | 'info_removed' | 'full_rewrite'
    correction_tags     TEXT[] DEFAULT '{}', -- e.g. ['wrong_pricing_format', 'missing_signature', 'too_formal']

    -- Context at time of edit
    intents             TEXT[] DEFAULT '{}',
    case_status         TEXT,
    patient_country     TEXT,

    -- Who edited
    edited_by           UUID REFERENCES staff_users(id) DEFAULT NULL,
    edited_by_role      TEXT,

    -- Timing
    draft_created_at    TIMESTAMPTZ,
    sent_at             TIMESTAMPTZ DEFAULT NOW(),
    created_at          TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_edit_feedback_tenant   ON draft_edit_feedback(tenant_id);
CREATE INDEX IF NOT EXISTS idx_edit_feedback_case     ON draft_edit_feedback(case_id);
CREATE INDEX IF NOT EXISTS idx_edit_feedback_category ON draft_edit_feedback(edit_category);
CREATE INDEX IF NOT EXISTS idx_edit_feedback_ratio    ON draft_edit_feedback(edit_ratio);
CREATE INDEX IF NOT EXISTS idx_edit_feedback_created  ON draft_edit_feedback(created_at DESC);

-- ============================================================
-- LEARNED PATTERNS
-- Recurring correction patterns extracted by the LLM analyzer.
-- After 5+ similar edits, a pattern is promoted to 'active'
-- and injected into every future system prompt.
-- ============================================================

CREATE TABLE IF NOT EXISTS learned_patterns (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       TEXT REFERENCES tenants(id) DEFAULT 'default',

    -- The pattern itself
    pattern_key     TEXT NOT NULL,   -- e.g. 'pricing_format', 'signature_style', 'greeting_tone'
    description     TEXT NOT NULL,   -- human-readable: "Always add phone number to sign-off"
    instruction     TEXT NOT NULL,   -- injected into LLM: "Always end with: ✉ admissions@... 📞 ..."
    example_before  TEXT,            -- example AI output that triggered this
    example_after   TEXT,            -- example corrected version

    -- Pattern strength
    occurrence_count INTEGER DEFAULT 1,   -- how many times this correction has been seen
    confidence       FLOAT   DEFAULT 0.5, -- 0–1, grows as pattern repeats
    is_active        BOOLEAN DEFAULT FALSE, -- promoted to active after threshold
    activation_threshold INTEGER DEFAULT 5, -- occurrences needed to become active

    -- Scope
    applies_to_intents   TEXT[] DEFAULT '{}',  -- empty = applies to all intents
    applies_to_statuses  TEXT[] DEFAULT '{}',  -- empty = applies to all case statuses
    applies_to_countries TEXT[] DEFAULT '{}',  -- empty = applies to all countries

    -- Lifecycle
    last_seen_at     TIMESTAMPTZ DEFAULT NOW(),
    activated_at     TIMESTAMPTZ DEFAULT NULL,
    deactivated_at   TIMESTAMPTZ DEFAULT NULL,  -- if pattern is retired
    created_at       TIMESTAMPTZ DEFAULT NOW(),
    updated_at       TIMESTAMPTZ DEFAULT NOW(),

    UNIQUE (tenant_id, pattern_key)
);

CREATE INDEX IF NOT EXISTS idx_patterns_tenant ON learned_patterns(tenant_id);
CREATE INDEX IF NOT EXISTS idx_patterns_active ON learned_patterns(tenant_id, is_active);

-- ============================================================
-- LEARNING RUN LOG
-- Records each time the analyzer ran. Tracks how many patterns
-- were discovered, updated, or promoted.
-- ============================================================

CREATE TABLE IF NOT EXISTS learning_run_log (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           TEXT REFERENCES tenants(id) DEFAULT 'default',
    feedback_analyzed   INTEGER DEFAULT 0,   -- number of edits analyzed this run
    patterns_found      INTEGER DEFAULT 0,   -- new patterns discovered
    patterns_updated    INTEGER DEFAULT 0,   -- existing patterns strengthened
    patterns_promoted   INTEGER DEFAULT 0,   -- patterns promoted to active
    model_used          TEXT,
    run_at              TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- ADD learning_applied COLUMN TO DRAFT_REPLIES
-- Tracks whether learned patterns were injected for this draft.
-- ============================================================

ALTER TABLE draft_replies
  ADD COLUMN IF NOT EXISTS learning_applied BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS patterns_used    TEXT[]  DEFAULT '{}';

-- ============================================================
-- HELPER: get_active_patterns(tenant_id)
-- Returns all active patterns for a tenant + global defaults.
-- ============================================================

CREATE OR REPLACE FUNCTION get_active_patterns(p_tenant_id TEXT)
RETURNS SETOF learned_patterns AS $$
BEGIN
  RETURN QUERY
    SELECT * FROM learned_patterns
    WHERE tenant_id = p_tenant_id
      AND is_active = TRUE
    ORDER BY confidence DESC, occurrence_count DESC;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- Record migration
-- ============================================================

INSERT INTO schema_migrations (version, description)
VALUES ('004', 'Phase 4 Self-Learning — draft edit feedback, learned patterns, learning run log')
ON CONFLICT (version) DO NOTHING;
