-- ============================================================
-- AyuIQ Migration 005 — Multi-Channel Support
-- Phase 5: Instagram, SMS, Voice call transcription
-- ============================================================

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM schema_migrations WHERE version = '005') THEN
    RAISE NOTICE 'Migration 005 already applied — skipping'; RETURN;
  END IF;
END $$;

-- Add channel columns to messages table
ALTER TABLE messages
  ADD COLUMN IF NOT EXISTS channel_metadata  JSONB   DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS media_urls        TEXT[]  DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS voice_transcript  TEXT    DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS language_detected TEXT    DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS sentiment_score   FLOAT   DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS sentiment_label   TEXT    DEFAULT NULL;  -- 'positive'|'neutral'|'concerned'|'distressed'

-- Voice call log
CREATE TABLE IF NOT EXISTS voice_calls (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id         UUID REFERENCES cases(id) ON DELETE CASCADE,
    patient_id      UUID REFERENCES patients(id),
    tenant_id       TEXT REFERENCES tenants(id) DEFAULT 'default',
    call_sid        TEXT,                    -- Exotel/Twilio call SID
    provider        TEXT DEFAULT 'exotel',   -- 'exotel' | 'twilio'
    direction       TEXT DEFAULT 'inbound',  -- 'inbound' | 'outbound'
    from_number     TEXT,
    to_number       TEXT,
    duration_secs   INTEGER DEFAULT 0,
    recording_url   TEXT,
    transcript      TEXT,
    transcript_model TEXT,
    status          TEXT DEFAULT 'completed',
    started_at      TIMESTAMPTZ,
    ended_at        TIMESTAMPTZ,
    created_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_calls_case   ON voice_calls(case_id);
CREATE INDEX IF NOT EXISTS idx_calls_tenant ON voice_calls(tenant_id);

-- SMS log (separate from messages for carrier metadata)
CREATE TABLE IF NOT EXISTS sms_log (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    message_id      UUID REFERENCES messages(id) ON DELETE CASCADE,
    tenant_id       TEXT REFERENCES tenants(id) DEFAULT 'default',
    provider        TEXT DEFAULT 'twilio',   -- 'twilio' | 'exotel'
    provider_sid    TEXT,
    from_number     TEXT,
    to_number       TEXT,
    direction       TEXT,                    -- 'inbound' | 'outbound'
    segments        INTEGER DEFAULT 1,
    cost_usd        FLOAT   DEFAULT NULL,
    status          TEXT    DEFAULT 'delivered',
    created_at      TIMESTAMPTZ DEFAULT NOW()
);

-- Instagram DM log
CREATE TABLE IF NOT EXISTS instagram_messages (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    message_id          UUID REFERENCES messages(id) ON DELETE CASCADE,
    tenant_id           TEXT REFERENCES tenants(id) DEFAULT 'default',
    ig_message_id       TEXT UNIQUE,         -- Instagram message ID
    ig_sender_id        TEXT,                -- Instagram user ID
    ig_sender_username  TEXT,
    media_type          TEXT,                -- 'text' | 'image' | 'audio' | 'video'
    media_url           TEXT,
    created_at          TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ig_sender ON instagram_messages(ig_sender_id);

INSERT INTO schema_migrations (version, description)
VALUES ('005', 'Phase 5 Multi-Channel — voice calls, SMS log, Instagram DM')
ON CONFLICT (version) DO NOTHING;
