-- ─────────────────────────────────────────────────────────────
-- AyuIQ — Migration 011: WhatsApp Channel Support
--
-- WhatsApp is the highest-volume inbound channel for international
-- patients, but it had no handler: the webhook acknowledged the message
-- and forwarded it to a separate n8n agent, bypassing patient memory,
-- RAG grounding, the confidence scorer and the autonomy tiering.
--
-- Routing it through channels/index.js like every other channel needs
-- two things the schema did not have: somewhere to record the provider's
-- message id (so delivery receipts can be matched back), and an index to
-- match them quickly.
--
-- Idempotent: safe to run repeatedly.
-- ─────────────────────────────────────────────────────────────

BEGIN;

-- ─────────────────────────────────────────────────────────────
-- 1. Provider message id
--
--    WhatsApp, Twilio and Instagram each return an id for a sent
--    message and later post delivery/read/failed receipts referencing
--    it. With nowhere to store it, a 'failed' receipt could not be tied
--    to the message that failed — so a reply that never reached the
--    patient left no trace anyone could act on.
-- ─────────────────────────────────────────────────────────────

ALTER TABLE messages
    ADD COLUMN IF NOT EXISTS provider_message_id TEXT;

COMMENT ON COLUMN messages.provider_message_id IS
    'Upstream provider id (WhatsApp wamid, Twilio SID, Instagram mid). '
    'Delivery and read receipts are matched back to the message through this.';

CREATE INDEX IF NOT EXISTS idx_messages_provider_message_id
    ON messages (provider_message_id)
    WHERE provider_message_id IS NOT NULL;

-- ─────────────────────────────────────────────────────────────
-- 2. Inbound deduplication
--
--    Meta delivers each webhook at least once and retries on any
--    non-2xx response. Without a uniqueness guard a retry creates a
--    second copy of the patient's message and triggers a second paid AI
--    generation — and can produce two replies to one question.
--
--    channels/whatsapp.js keeps a short in-process cache, but that does
--    not survive a restart or span multiple Cloud Run instances. This
--    index is the durable guarantee.
-- ─────────────────────────────────────────────────────────────

ALTER TABLE messages
    ADD COLUMN IF NOT EXISTS inbound_provider_id TEXT;

COMMENT ON COLUMN messages.inbound_provider_id IS
    'Provider id of an INBOUND message. Uniquely constrained so webhook '
    'retries cannot duplicate a patient message or trigger a duplicate reply.';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_indexes WHERE indexname = 'uq_messages_inbound_provider_id'
    ) THEN
        CREATE UNIQUE INDEX uq_messages_inbound_provider_id
            ON messages (inbound_provider_id)
            WHERE inbound_provider_id IS NOT NULL;
        RAISE NOTICE 'Added unique index uq_messages_inbound_provider_id';
    END IF;
EXCEPTION WHEN unique_violation THEN
    RAISE WARNING 'Duplicate inbound_provider_id values already exist. Find them with: '
                  'SELECT inbound_provider_id, COUNT(*) FROM messages '
                  'WHERE inbound_provider_id IS NOT NULL GROUP BY 1 HAVING COUNT(*) > 1;';
END $$;

-- ─────────────────────────────────────────────────────────────
-- 3. Undelivered-reply monitor
--
--    A reply the provider reported as FAILED means the patient is still
--    waiting. Nothing surfaced these before.
-- ─────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW v_undelivered_replies AS
SELECT
    m.id                AS message_id,
    m.tenant_id,
    m.case_id,
    m.channel,
    m.status,
    m.sent_at,
    m.provider_message_id,
    LEFT(m.content, 160) AS content_preview,
    ROUND(EXTRACT(EPOCH FROM (NOW() - m.sent_at)) / 3600.0, 1) AS hours_since_send
FROM messages m
WHERE m.sender_type = 'AGENT'
  AND m.status IN ('FAILED', 'UNDELIVERED')
ORDER BY m.sent_at DESC;

COMMENT ON VIEW v_undelivered_replies IS
    'Replies the messaging provider reported as failed. Each row is a '
    'patient who has not received the answer the hospital believes was sent.';

COMMIT;
