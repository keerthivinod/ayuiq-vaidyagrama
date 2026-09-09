-- ─────────────────────────────────────────────────────────────
-- AyuIQ Migration 008 — Central Brain Storage
-- ─────────────────────────────────────────────────────────────

-- ── Conversation sessions ────────────────────────────────────

CREATE TABLE IF NOT EXISTS brain_conversations (
  id           UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    TEXT         NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  -- References staff_users, not `users`, which does not exist.
  user_id      UUID         REFERENCES staff_users(id) ON DELETE SET NULL,
  title        TEXT         NOT NULL DEFAULT 'New conversation',
  created_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_brain_conversations_tenant
  ON brain_conversations (tenant_id, updated_at DESC);

-- ── Individual messages within a conversation ────────────────

CREATE TABLE IF NOT EXISTS brain_messages (
  id               UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id  UUID         NOT NULL REFERENCES brain_conversations(id) ON DELETE CASCADE,
  tenant_id        TEXT         NOT NULL,
  role             TEXT         NOT NULL CHECK (role IN ('user', 'assistant')),
  content          TEXT         NOT NULL,
  tools_used       JSONB        DEFAULT '[]',
  duration_ms      INTEGER,
  created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_brain_messages_conversation
  ON brain_messages (conversation_id, created_at ASC);

-- ── Query log — every DB call the brain made ─────────────────

CREATE TABLE IF NOT EXISTS brain_query_log (
  id           BIGSERIAL    PRIMARY KEY,
  tenant_id    TEXT         NOT NULL,
  tool_name    TEXT         NOT NULL,
  query_hash   TEXT,                      -- MD5 of the SQL (for dedup analysis)
  row_count    INTEGER      DEFAULT 0,
  duration_ms  INTEGER,
  error        TEXT,
  created_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_brain_query_log_tenant
  ON brain_query_log (tenant_id, created_at DESC);

-- Auto-prune log entries older than 90 days
CREATE OR REPLACE FUNCTION cleanup_brain_query_log() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM brain_query_log WHERE created_at < NOW() - INTERVAL '90 days';
END;
$$;

-- ── Add ANTHROPIC_API_KEY to config awareness ─────────────────
-- (No schema change needed — it's an env var.
--  This comment is here for documentation purposes.)

-- ── Useful view: brain usage summary per tenant ───────────────

CREATE OR REPLACE VIEW v_brain_usage AS
SELECT
  bc.tenant_id,
  COUNT(DISTINCT bc.id)                                   AS total_conversations,
  COUNT(bm.id) FILTER (WHERE bm.role = 'user')           AS total_questions,
  AVG(bm.duration_ms) FILTER (WHERE bm.role = 'assistant') AS avg_response_ms,
  MAX(bc.updated_at)                                      AS last_used_at
FROM brain_conversations bc
LEFT JOIN brain_messages bm ON bm.conversation_id = bc.id
GROUP BY bc.tenant_id;
