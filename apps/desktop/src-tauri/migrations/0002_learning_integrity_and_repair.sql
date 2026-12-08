-- Phase 03.1.1: Learning metadata verification, scheduling mode, monotonic checkpoints,
-- auditable XP outbox, and automatic detection of corrupted Phase 03.1 courses.

ALTER TABLE courses ADD COLUMN metadata_verification_state TEXT NOT NULL DEFAULT 'unverified';
ALTER TABLE courses ADD COLUMN metadata_provider TEXT NOT NULL DEFAULT 'youtube_oembed';
ALTER TABLE courses ADD COLUMN metadata_verified_at_utc TEXT;
ALTER TABLE courses ADD COLUMN integrity_status TEXT NOT NULL DEFAULT 'ok';
ALTER TABLE courses ADD COLUMN integrity_reason TEXT;
ALTER TABLE courses ADD COLUMN scheduling_mode TEXT NOT NULL DEFAULT 'fixed_duration';
ALTER TABLE courses ADD COLUMN policy_version TEXT NOT NULL DEFAULT '2026.03.1.1';
ALTER TABLE courses ADD COLUMN plan_version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE source_videos ADD COLUMN duration_source TEXT NOT NULL DEFAULT 'youtube_oembed';
ALTER TABLE source_videos ADD COLUMN is_live_or_unbounded INTEGER NOT NULL DEFAULT 0;

ALTER TABLE learning_plans ADD COLUMN scheduling_mode TEXT NOT NULL DEFAULT 'fixed_duration';
ALTER TABLE learning_plans ADD COLUMN config_hash TEXT NOT NULL DEFAULT '';

ALTER TABLE playback_checkpoints ADD COLUMN write_seq INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS progression_outbox (
    id TEXT PRIMARY KEY,
    course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    session_id TEXT NOT NULL,
    event_id TEXT NOT NULL UNIQUE,
    xp_eligible_minutes INTEGER NOT NULL CHECK (xp_eligible_minutes >= 0),
    status TEXT NOT NULL CHECK (status IN ('pending', 'applied', 'revoked')),
    reason TEXT,
    created_at_utc TEXT NOT NULL,
    updated_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_outbox_status ON progression_outbox (status, created_at_utc);

-- Flag pre-existing Phase 03.1 corrupted rows (e.g., 1-second duration placeholder or broken completions)
-- as repair_required without deleting any user notes or course history.
UPDATE courses
SET
    integrity_status = 'repair_required',
    metadata_verification_state = 'repair_required',
    integrity_reason = 'This course was saved with an unverified 1-second placeholder or mismatched completion and requires source verification.'
WHERE
    total_duration_sec <= 1
    OR total_duration_sec != COALESCE((
        SELECT SUM(sv.duration_sec)
        FROM source_videos sv
        WHERE sv.course_id = courses.id AND sv.availability = 'available'
    ), 0)
    OR NOT EXISTS (
        SELECT 1 FROM learning_session_segments seg WHERE seg.course_id = courses.id
    )
    OR EXISTS (
        SELECT 1 FROM learning_sessions ls
        WHERE ls.course_id = courses.id
          AND ls.state = 'completed'
          AND (ls.total_duration_sec - ls.verified_coverage_sec) > MIN(2, ls.total_duration_sec / 100)
    );
