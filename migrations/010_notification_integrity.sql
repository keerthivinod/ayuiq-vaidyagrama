-- ─────────────────────────────────────────────────────────────
-- AyuIQ — Migration 010: Notification Integrity
--
-- autonomy/index.js wrote AI escalations to a table called
-- `notifications`, which has never existed — the real table is
-- `team_notifications`. The insert was wrapped in a catch that logged at
-- debug level, so every low-confidence AI escalation failed silently and
-- no human was ever alerted.
--
-- In a clinical intake path that is the most serious class of defect in
-- the system: the cases the AI is least sure about are exactly the ones
-- that were disappearing.
--
-- This migration brings `team_notifications` up to the shape the autonomy
-- engine needs, so escalations can be recorded and prioritised.
--
-- Idempotent: safe to run repeatedly.
-- ─────────────────────────────────────────────────────────────

BEGIN;

-- ── Tenant scoping ───────────────────────────────────────────
ALTER TABLE team_notifications
    ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT 'default';

-- ── Priority ─────────────────────────────────────────────────
-- Escalations must outrank routine draft-ready notices in the staff queue.
ALTER TABLE team_notifications
    ADD COLUMN IF NOT EXISTS priority TEXT NOT NULL DEFAULT 'NORMAL';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'team_notifications_priority_valid'
    ) THEN
        ALTER TABLE team_notifications
            ADD CONSTRAINT team_notifications_priority_valid
            CHECK (priority IN ('LOW', 'NORMAL', 'HIGH', 'URGENT'));
        RAISE NOTICE 'Added constraint team_notifications_priority_valid';
    END IF;
EXCEPTION WHEN check_violation THEN
    RAISE WARNING 'Existing team_notifications rows have an unexpected priority value. '
                  'Normalise with: UPDATE team_notifications SET priority = ''NORMAL'' '
                  'WHERE priority NOT IN (''LOW'',''NORMAL'',''HIGH'',''URGENT'');';
END $$;

-- ── Linkage and audit ────────────────────────────────────────
ALTER TABLE team_notifications
    ADD COLUMN IF NOT EXISTS draft_reply_id UUID;

ALTER TABLE team_notifications
    ADD COLUMN IF NOT EXISTS acknowledged_at TIMESTAMPTZ;

ALTER TABLE team_notifications
    ADD COLUMN IF NOT EXISTS acknowledged_by UUID;

COMMENT ON COLUMN team_notifications.priority IS
    'URGENT/HIGH are reserved for AI escalations and SLA breaches — cases '
    'requiring human judgement. These must be surfaced ahead of routine notices.';

COMMENT ON COLUMN team_notifications.acknowledged_at IS
    'When a staff member actively acknowledged this notification. Distinct '
    'from is_read: acknowledgement is the auditable action for escalations.';

-- ── Indexes for the staff queue ──────────────────────────────
CREATE INDEX IF NOT EXISTS idx_team_notifications_tenant_unread
    ON team_notifications (tenant_id, is_read)
    WHERE is_read = FALSE;

CREATE INDEX IF NOT EXISTS idx_team_notifications_priority
    ON team_notifications (priority, sent_at DESC)
    WHERE is_read = FALSE;

CREATE INDEX IF NOT EXISTS idx_team_notifications_case
    ON team_notifications (case_id);

-- ─────────────────────────────────────────────────────────────
-- UNACKNOWLEDGED ESCALATION MONITOR
--
-- An AI escalation that nobody picks up is a patient waiting with no
-- reply. This view is what an on-call dashboard or alert should watch.
-- ─────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW v_unacknowledged_escalations AS
SELECT
    n.id,
    n.tenant_id,
    n.case_id,
    n.title,
    n.body,
    n.priority,
    n.sent_at,
    ROUND(EXTRACT(EPOCH FROM (NOW() - n.sent_at)) / 3600.0, 1) AS hours_waiting
FROM team_notifications n
WHERE n.is_read = FALSE
  AND n.acknowledged_at IS NULL
  AND n.priority IN ('HIGH', 'URGENT')
ORDER BY n.sent_at ASC;

COMMENT ON VIEW v_unacknowledged_escalations IS
    'AI escalations and SLA breaches no staff member has picked up yet, '
    'oldest first. Should be empty or near-empty during working hours.';

COMMIT;
