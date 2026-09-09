-- ─────────────────────────────────────────────────────────────
-- AyuIQ — Migration 009: Room Management Integrity
--
-- The room booking module had no integrity guarantees whatsoever:
-- POST /book inserted directly into `bookings` with no availability
-- check, no transaction and no locking, so two concurrent requests for
-- the same room and dates both succeeded.
--
-- Application-level checking alone is not sufficient — two transactions
-- can both pass a SELECT before either INSERTs. This migration adds the
-- database-level guarantee, which is the only thing that actually makes
-- double-booking impossible.
--
-- Runs after 009_room_management_baseline.sql, which creates the tables
-- constrained here.
--
-- Idempotent: safe to run repeatedly.
-- ─────────────────────────────────────────────────────────────

BEGIN;

-- ─────────────────────────────────────────────────────────────
-- 1. btree_gist — required to combine equality (room_id) with a
--    range overlap operator inside one EXCLUDE constraint.
-- ─────────────────────────────────────────────────────────────

DO $$
BEGIN
    CREATE EXTENSION IF NOT EXISTS btree_gist;
    RAISE NOTICE 'btree_gist extension enabled';
EXCEPTION WHEN insufficient_privilege OR undefined_file THEN
    RAISE WARNING 'btree_gist unavailable — the no-double-booking constraint CANNOT be installed. '
                  'Booking safety then rests only on the application-level row lock in '
                  'routes/room_management.js. Install postgresql-contrib and re-run this migration.';
END $$;

-- ─────────────────────────────────────────────────────────────
-- 2. confirmed_at — records when staff cleared a provisional
--    request after clinical screening.
-- ─────────────────────────────────────────────────────────────

ALTER TABLE bookings ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS confirmed_by TEXT;

COMMENT ON COLUMN bookings.confirmed_at IS
    'Set when a provisional booking is confirmed. Provisional bookings are '
    'created by the public booking form and must be screened for treatment '
    'suitability before the room is committed.';

-- ─────────────────────────────────────────────────────────────
-- 3. Sanity constraints
--    A stay must end after it starts, and counts cannot be negative.
--    These were entirely unenforced: a check_out_date before
--    check_in_date produced a negative number_of_nights and therefore a
--    negative invoice total.
-- ─────────────────────────────────────────────────────────────

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'bookings_dates_ordered'
    ) THEN
        ALTER TABLE bookings
            ADD CONSTRAINT bookings_dates_ordered
            CHECK (check_out_date > check_in_date);
        RAISE NOTICE 'Added constraint bookings_dates_ordered';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'bookings_counts_non_negative'
    ) THEN
        ALTER TABLE bookings
            ADD CONSTRAINT bookings_counts_non_negative
            CHECK (
                adults >= 0
                AND children >= 0
                AND number_of_nights > 0
                AND room_rate_inr >= 0
                AND total_inr >= 0
            );
        RAISE NOTICE 'Added constraint bookings_counts_non_negative';
    END IF;
EXCEPTION WHEN check_violation THEN
    RAISE WARNING 'Existing rows violate the new booking constraints. '
                  'Inspect them with: SELECT id, booking_reference, check_in_date, check_out_date, '
                  'number_of_nights, total_inr FROM bookings '
                  'WHERE check_out_date <= check_in_date OR number_of_nights <= 0 OR total_inr < 0;';
END $$;

-- ─────────────────────────────────────────────────────────────
-- 4. THE NO-DOUBLE-BOOKING CONSTRAINT
--
--    Two bookings may not hold the same room over overlapping dates
--    while either is in an inventory-holding state.
--
--    daterange(check_in_date, check_out_date, '[)') is half-open:
--    check-out day and the next guest's check-in day are the same
--    calendar date and must NOT count as an overlap.
--
--    Cancelled / no-show / checked-out / transferred bookings release
--    the room, so the constraint is partial on the holding statuses.
-- ─────────────────────────────────────────────────────────────

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'btree_gist') THEN
        RAISE WARNING 'Skipping bookings_no_overlap: btree_gist is not installed.';
        RETURN;
    END IF;

    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bookings_no_overlap') THEN
        RAISE NOTICE 'Constraint bookings_no_overlap already present';
        RETURN;
    END IF;

    ALTER TABLE bookings
        ADD CONSTRAINT bookings_no_overlap
        EXCLUDE USING gist (
            room_id WITH =,
            daterange(check_in_date, check_out_date, '[)') WITH &&
        )
        WHERE (status IN ('provisional', 'confirmed', 'checked_in'));

    RAISE NOTICE 'Added constraint bookings_no_overlap — double-booking is now impossible';

EXCEPTION WHEN exclusion_violation THEN
    RAISE WARNING 'Cannot add bookings_no_overlap: the table already contains overlapping '
                  'bookings created before this migration. List them with the query in '
                  'the DOUBLE-BOOKING AUDIT section below, resolve each one, then re-run.';
END $$;

-- ─────────────────────────────────────────────────────────────
-- 5. DOUBLE-BOOKING AUDIT VIEW
--
--    Existing overlaps must be resolved by hand — the system cannot
--    know which guest keeps the room. Staff should work through this
--    view before the constraint above will install.
-- ─────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW v_booking_conflicts AS
SELECT
    a.id                AS booking_a_id,
    a.booking_reference AS booking_a_ref,
    a.guest_name        AS guest_a,
    a.status            AS status_a,
    b.id                AS booking_b_id,
    b.booking_reference AS booking_b_ref,
    b.guest_name        AS guest_b,
    b.status            AS status_b,
    a.room_id,
    r.room_number,
    GREATEST(a.check_in_date, b.check_in_date) AS overlap_from,
    LEAST(a.check_out_date, b.check_out_date)  AS overlap_to
FROM bookings a
JOIN bookings b
  ON a.room_id = b.room_id
 AND a.id < b.id
 AND a.check_in_date < b.check_out_date
 AND a.check_out_date > b.check_in_date
LEFT JOIN rms_rooms r ON r.id = a.room_id
WHERE a.status IN ('provisional', 'confirmed', 'checked_in')
  AND b.status IN ('provisional', 'confirmed', 'checked_in');

COMMENT ON VIEW v_booking_conflicts IS
    'Rooms double-booked over overlapping dates. Should always be empty once '
    'constraint bookings_no_overlap is installed.';

-- ─────────────────────────────────────────────────────────────
-- 6. Supporting indexes
--    The availability search filters bookings by room and date range on
--    every public page load; the register filters by status.
-- ─────────────────────────────────────────────────────────────

CREATE INDEX IF NOT EXISTS idx_bookings_room_dates
    ON bookings (room_id, check_in_date, check_out_date);

CREATE INDEX IF NOT EXISTS idx_bookings_status
    ON bookings (status);

CREATE INDEX IF NOT EXISTS idx_bookings_checkin_date
    ON bookings (check_in_date);

CREATE INDEX IF NOT EXISTS idx_rms_consultations_doctor_slot
    ON rms_consultations (doctor_id, consultation_date, start_time);

-- Prevents the same physician being booked twice into one slot.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_indexes WHERE indexname = 'uq_consultation_doctor_slot'
    ) THEN
        CREATE UNIQUE INDEX uq_consultation_doctor_slot
            ON rms_consultations (doctor_id, consultation_date, start_time)
            WHERE status NOT IN ('cancelled', 'no_show');
        RAISE NOTICE 'Added unique index uq_consultation_doctor_slot';
    END IF;
EXCEPTION WHEN unique_violation THEN
    RAISE WARNING 'Existing duplicate consultation slots prevent uq_consultation_doctor_slot. '
                  'Find them with: SELECT doctor_id, consultation_date, start_time, COUNT(*) '
                  'FROM rms_consultations WHERE status NOT IN (''cancelled'',''no_show'') '
                  'GROUP BY 1,2,3 HAVING COUNT(*) > 1;';
END $$;

COMMIT;
