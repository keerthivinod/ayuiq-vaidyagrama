-- ============================================================
-- 015 — Outreach & after-care
--
-- Paced, human-rhythm follow-up for two kinds of people:
--   prospect        — contacts the house provides (past enquirers, event
--                     contacts, referrals)
--   post_discharge  — patients who have gone home
--
-- Design notes:
--   * Consent is stored per contact (source_kind, whatsapp_opt_in), not
--     assumed per list.
--   * Opt-outs live in outreach_suppressions keyed on an HMAC of the
--     normalised email / phone, so they outlive deletion of the contact
--     and cannot be reversed without the key.
--   * Every note, sent or waiting for review, is a row in
--     outreach_messages: the daily limits are counted from it, and it is
--     the audit trail of exactly what each person was sent.
-- ============================================================

BEGIN;

CREATE TABLE IF NOT EXISTS outreach_settings (
    tenant_id             TEXT PRIMARY KEY DEFAULT 'default',
    enabled               BOOLEAN NOT NULL DEFAULT TRUE,
    mode                  TEXT    NOT NULL DEFAULT 'review' CHECK (mode IN ('review', 'auto')),
    daily_total_limit     INTEGER NOT NULL DEFAULT 25  CHECK (daily_total_limit BETWEEN 1 AND 200),
    daily_new_limit       INTEGER NOT NULL DEFAULT 10  CHECK (daily_new_limit BETWEEN 0 AND 100),
    whatsapp_daily_limit  INTEGER NOT NULL DEFAULT 10  CHECK (whatsapp_daily_limit BETWEEN 0 AND 100),
    min_days_between      INTEGER NOT NULL DEFAULT 3   CHECK (min_days_between BETWEEN 1 AND 30),
    window_start_hour     INTEGER NOT NULL DEFAULT 10  CHECK (window_start_hour BETWEEN 6 AND 20),
    window_end_hour       INTEGER NOT NULL DEFAULT 18  CHECK (window_end_hour BETWEEN 8 AND 22),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS outreach_contacts (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id             TEXT NOT NULL DEFAULT 'default',
    track                 TEXT NOT NULL CHECK (track IN ('prospect', 'post_discharge')),

    name                  TEXT,
    email                 TEXT,
    phone                 TEXT,
    country               TEXT,
    city                  TEXT,
    timezone              TEXT,
    condition_hint        TEXT,
    source                TEXT,
    source_kind           TEXT NOT NULL
                          CHECK (source_kind IN ('past_enquiry', 'past_patient', 'event', 'referral')),
    whatsapp_opt_in       BOOLEAN NOT NULL DEFAULT FALSE,
    preferred_channel     TEXT CHECK (preferred_channel IN ('email', 'whatsapp')),
    notes                 TEXT,

    -- After-care contacts point back at the stay they follow up.
    patient_id            UUID REFERENCES patients(id),
    case_id               UUID REFERENCES cases(id),
    vaidya_name           TEXT,
    discharged_on         DATE,
    -- The case a reply was filed under. Kept apart from case_id, which for
    -- after-care is the discharged stay that enrolment keys on.
    reply_case_id         UUID REFERENCES cases(id),

    stage                 TEXT NOT NULL DEFAULT 'queued'
                          CHECK (stage IN ('queued', 'active', 'held', 'snoozed', 'replied',
                                           'handed_off', 'completed', 'opted_out', 'paused', 'skipped')),
    step_index            INTEGER NOT NULL DEFAULT 0,
    touches               INTEGER NOT NULL DEFAULT 0,
    anchor_at             TIMESTAMPTZ,
    next_due_at           TIMESTAMPTZ,
    last_contacted_at     TIMESTAMPTZ,
    last_reply_at         TIMESTAMPTZ,
    last_reply_category   TEXT,
    last_reply_label      TEXT,
    hold_reason           TEXT,

    likelihood            INTEGER CHECK (likelihood BETWEEN 0 AND 100),
    likelihood_band       TEXT,
    likelihood_label      TEXT,
    likelihood_reasons    JSONB NOT NULL DEFAULT '[]',
    details               JSONB NOT NULL DEFAULT '{}',
    identifier_hashes     TEXT[] NOT NULL DEFAULT '{}',

    opted_out_at          TIMESTAMPTZ,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CHECK (email IS NOT NULL OR phone IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_outreach_contacts_due
    ON outreach_contacts (tenant_id, next_due_at)
    WHERE stage IN ('queued', 'active', 'snoozed', 'held');
CREATE INDEX IF NOT EXISTS idx_outreach_contacts_stage  ON outreach_contacts (tenant_id, stage);
CREATE INDEX IF NOT EXISTS idx_outreach_contacts_hashes ON outreach_contacts USING GIN (identifier_hashes);
-- One after-care enrolment per stay.
CREATE UNIQUE INDEX IF NOT EXISTS uq_outreach_contacts_case
    ON outreach_contacts (case_id) WHERE track = 'post_discharge';

CREATE TABLE IF NOT EXISTS outreach_messages (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id             TEXT NOT NULL DEFAULT 'default',
    contact_id            UUID NOT NULL REFERENCES outreach_contacts(id) ON DELETE CASCADE,
    direction             TEXT NOT NULL CHECK (direction IN ('out', 'in')),
    channel               TEXT CHECK (channel IN ('email', 'whatsapp')),
    step_key              TEXT,
    step_label            TEXT,
    is_first_touch        BOOLEAN NOT NULL DEFAULT FALSE,
    subject               TEXT,
    body                  TEXT NOT NULL,
    status                TEXT NOT NULL
                          CHECK (status IN ('pending_review', 'sending', 'sent', 'simulated',
                                            'failed', 'skipped', 'received')),
    analysis              JSONB,
    provider_message_id   TEXT,
    error                 TEXT,
    reviewed_by           TEXT,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    sent_at               TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_outreach_messages_contact ON outreach_messages (contact_id, created_at);
CREATE INDEX IF NOT EXISTS idx_outreach_messages_review
    ON outreach_messages (tenant_id, created_at) WHERE status = 'pending_review';
CREATE INDEX IF NOT EXISTS idx_outreach_messages_day
    ON outreach_messages (tenant_id, created_at) WHERE direction = 'out';

CREATE TABLE IF NOT EXISTS outreach_suppressions (
    tenant_id             TEXT NOT NULL DEFAULT 'default',
    identifier_hash       TEXT NOT NULL,
    reason                TEXT,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (tenant_id, identifier_hash)
);

COMMENT ON TABLE outreach_suppressions IS
    'People who asked not to be written to. Keyed on an HMAC-SHA256 '
    '(OUTREACH_IDENTIFIER_KEY) of the normalised email or phone so the '
    'opt-out survives deletion and re-import of the contact. Never change '
    'that key, and never delete rows to "re-enable" someone; only the '
    'person themselves can opt back in.';

COMMIT;
