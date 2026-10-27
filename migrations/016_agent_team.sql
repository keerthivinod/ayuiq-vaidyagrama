-- ============================================================
-- 016 — The AI team's names
--
-- What the hospital calls each helper in the Live Agent Console's
-- picture of the agent: a name, a tagline and a colour per job, set in
-- System Settings. The jobs themselves are fixed in code
-- (agent_team/config.js); this table holds display text only, and nothing
-- in the agent's pipeline reads it.
-- ============================================================

BEGIN;

CREATE TABLE IF NOT EXISTS agent_team_config (
    tenant_id   TEXT PRIMARY KEY DEFAULT 'default',
    config      JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_by  TEXT,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMIT;
