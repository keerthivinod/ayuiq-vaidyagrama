-- ============================================================
-- AyuIQ Migration 002 — Memory Intelligence Tables
-- Phase 2: Short-term session, long-term semantic, RAG KB
-- Run with: node scripts/setup.js --migrate
-- ============================================================

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM schema_migrations WHERE version = '002') THEN
    RAISE NOTICE 'Migration 002 already applied — skipping';
    RETURN;
  END IF;
END $$;

-- ============================================================
-- PGVECTOR EXTENSION
-- Required for semantic/vector memory search.
-- On GCP Cloud SQL: enable under "Extensions" in console first.
-- If unavailable, the system falls back to keyword search.
-- ============================================================

DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS vector;
  RAISE NOTICE 'pgvector extension enabled';
EXCEPTION
  WHEN OTHERS THEN
    RAISE WARNING 'pgvector extension not available — semantic search disabled. System will use keyword fallback.';
END;
$$;

-- ============================================================
-- MESSAGE EMBEDDINGS
-- Stores vector embeddings of every patient message.
-- Used for semantic memory recall: "what did this patient
-- ask before?" — finds relevant past exchanges.
-- ============================================================

CREATE TABLE IF NOT EXISTS message_embeddings (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id      UUID REFERENCES cases(id) ON DELETE CASCADE,
    patient_id   UUID REFERENCES patients(id) ON DELETE CASCADE,
    message_id   UUID REFERENCES messages(id) ON DELETE CASCADE,
    content      TEXT NOT NULL,
    sender_type  TEXT,
    embedding    vector(1536),         -- OpenAI text-embedding-3-small dimensions
    model_used   TEXT DEFAULT 'text-embedding-3-small',
    tenant_id    TEXT REFERENCES tenants(id) DEFAULT 'default',
    created_at   TIMESTAMPTZ DEFAULT NOW()
);

-- Index for fast similarity search per patient
CREATE INDEX IF NOT EXISTS idx_msg_embeddings_patient
    ON message_embeddings(patient_id);

-- pgvector IVFFlat index for approximate nearest-neighbour search
-- (Created conditionally — only if vector extension loaded)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector') THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_msg_embeddings_vector
             ON message_embeddings USING ivfflat (embedding vector_cosine_ops)
             WITH (lists = 100)';
    RAISE NOTICE 'Vector index on message_embeddings created';
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Could not create vector index: %', SQLERRM;
END;
$$;

-- ============================================================
-- KNOWLEDGE BASE EMBEDDINGS
-- Stores vector embeddings of KB chunks for RAG retrieval.
-- Each chunk = one hospital treatment / policy / FAQ topic.
-- On patient message, top-3 most relevant chunks are injected
-- into the LLM prompt instead of the full knowledge base.
-- ============================================================

CREATE TABLE IF NOT EXISTS kb_embeddings (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   TEXT REFERENCES tenants(id) DEFAULT 'default',
    chunk_key   TEXT NOT NULL,          -- unique identifier: "treatment_panchakarma"
    category    TEXT,                   -- "treatment", "policy", "pricing", "faq"
    content     TEXT NOT NULL,          -- the actual KB text chunk
    metadata    JSONB DEFAULT '{}',     -- source, tags, last_updated
    embedding   vector(1536),
    model_used  TEXT DEFAULT 'text-embedding-3-small',
    created_at  TIMESTAMPTZ DEFAULT NOW(),
    updated_at  TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (tenant_id, chunk_key)
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector') THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_kb_embeddings_vector
             ON kb_embeddings USING ivfflat (embedding vector_cosine_ops)
             WITH (lists = 50)';
    RAISE NOTICE 'Vector index on kb_embeddings created';
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Could not create KB vector index: %', SQLERRM;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_kb_tenant ON kb_embeddings(tenant_id);

-- ============================================================
-- SESSION CACHE (PostgreSQL fallback when Redis unavailable)
-- Stores in-session patient context: recent messages, entities,
-- current intents. TTL enforced by cleanup job.
-- ============================================================

CREATE TABLE IF NOT EXISTS session_cache (
    session_key     TEXT PRIMARY KEY,       -- "{tenant}:{patient_phone_or_email}"
    case_id         UUID REFERENCES cases(id),
    patient_id      UUID REFERENCES patients(id),
    tenant_id       TEXT REFERENCES tenants(id) DEFAULT 'default',
    recent_messages JSONB DEFAULT '[]',     -- last 20 messages
    current_entities JSONB DEFAULT '{}',   -- extracted this session
    current_intents  TEXT[] DEFAULT '{}',  -- detected intents
    message_count   INTEGER DEFAULT 0,
    last_active_at  TIMESTAMPTZ DEFAULT NOW(),
    expires_at      TIMESTAMPTZ DEFAULT NOW() + INTERVAL '24 hours',
    created_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_session_patient  ON session_cache(patient_id);
CREATE INDEX IF NOT EXISTS idx_session_expires  ON session_cache(expires_at);

-- ============================================================
-- PATIENT IDENTITY LINKS
-- Cross-channel identity resolution.
-- Links the same patient across WhatsApp, Email, Web form.
-- A patient who messages on WhatsApp AND sends an email gets
-- the same patient_id — no repeated information required.
-- ============================================================

CREATE TABLE IF NOT EXISTS patient_identity_links (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id     UUID REFERENCES patients(id) ON DELETE CASCADE,
    channel        TEXT NOT NULL,           -- 'whatsapp', 'email', 'website', 'instagram'
    identifier     TEXT NOT NULL,           -- phone number OR email OR social handle
    confidence     FLOAT DEFAULT 1.0,       -- 1.0 = verified, 0.6 = fuzzy match
    verified       BOOLEAN DEFAULT FALSE,
    tenant_id      TEXT REFERENCES tenants(id) DEFAULT 'default',
    created_at     TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (tenant_id, channel, identifier)
);

CREATE INDEX IF NOT EXISTS idx_identity_identifier ON patient_identity_links(identifier);
CREATE INDEX IF NOT EXISTS idx_identity_patient    ON patient_identity_links(patient_id);

-- ============================================================
-- FACT EXTRACTION LOG
-- Tracks what facts were extracted from which message.
-- Used for auditing and improving the fact extractor.
-- ============================================================

CREATE TABLE IF NOT EXISTS fact_extraction_log (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id       UUID REFERENCES cases(id),
    message_id    UUID REFERENCES messages(id),
    facts_before  JSONB DEFAULT '{}',     -- key_facts before this message
    facts_after   JSONB DEFAULT '{}',     -- key_facts after extraction
    new_facts     JSONB DEFAULT '{}',     -- what was newly learned
    model_used    TEXT,
    created_at    TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- MEMORY RECALL LOG
-- Records which memories were recalled and injected into each
-- LLM call. Useful for debugging "why did it say that?"
-- ============================================================

CREATE TABLE IF NOT EXISTS memory_recall_log (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id             UUID REFERENCES cases(id),
    query_text          TEXT,                   -- the incoming message
    recalled_messages   JSONB DEFAULT '[]',     -- top-N semantically similar past exchanges
    recalled_kb_chunks  JSONB DEFAULT '[]',     -- top-N KB chunks used
    session_context     JSONB DEFAULT '{}',     -- Redis/session data used
    longterm_context    JSONB DEFAULT '{}',     -- profile facts used
    created_at          TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- SCHEDULED CLEANUP FUNCTION
-- Removes expired session cache entries.
-- Called automatically by the server's scheduled tasks.
-- ============================================================

CREATE OR REPLACE FUNCTION cleanup_expired_sessions()
RETURNS INTEGER AS $$
DECLARE
  deleted_count INTEGER;
BEGIN
  DELETE FROM session_cache WHERE expires_at < NOW();
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- Record migration
-- ============================================================

INSERT INTO schema_migrations (version, description)
VALUES ('002', 'Phase 2 Memory Intelligence — vector embeddings, session cache, patient identity links, RAG tables')
ON CONFLICT (version) DO NOTHING;
