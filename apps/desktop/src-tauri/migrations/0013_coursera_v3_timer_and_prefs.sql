-- Phase 03 (LEARN 2.0): Corrective historical target integrity,
-- authoritative timer ownership, active lesson switching, rest dates, and study preferences.
-- Executed inside transaction by migrations.rs with PRAGMA foreign_keys = OFF -> ON + check.

-- 1. Distinguish uncertain pre-v12 historical completions from target-verified completions.
ALTER TABLE external_course_sessions ADD COLUMN target_outcome TEXT NOT NULL DEFAULT 'pending' CHECK (
  target_outcome IN ('pending', 'achieved', 'partial', 'unverified_historical')
);
ALTER TABLE external_course_sessions ADD COLUMN active_allocation_id TEXT;
ALTER TABLE external_course_sessions ADD COLUMN active_lesson_id TEXT;

UPDATE external_course_sessions
SET
  target_outcome = CASE
    WHEN status = 'completed' AND duration_minutes >= 1 AND actual_elapsed_seconds >= duration_minutes * 60 THEN 'achieved'
    WHEN status = 'completed' THEN 'unverified_historical'
    WHEN status = 'partial' THEN 'partial'
    ELSE 'pending'
  END,
  target_achieved = CASE
    WHEN status = 'completed' AND duration_minutes >= 1 AND actual_elapsed_seconds >= duration_minutes * 60 THEN 1
    ELSE 0
  END;

-- Initialize active_allocation_id / active_lesson_id to first allocation when present.
UPDATE external_course_sessions
SET
  active_allocation_id = (
    SELECT a.id FROM coursera_session_allocations a
    WHERE a.session_id = external_course_sessions.id
    ORDER BY a.sequence_index ASC LIMIT 1
  ),
  active_lesson_id = (
    SELECT a.lesson_id FROM coursera_session_allocations a
    WHERE a.session_id = external_course_sessions.id
    ORDER BY a.sequence_index ASC LIMIT 1
  )
WHERE active_allocation_id IS NULL;

-- 2. Add process ownership and active allocation switch tracking on singleton timer lock.
ALTER TABLE coursera_active_timer ADD COLUMN owner_instance_id TEXT;
ALTER TABLE coursera_active_timer ADD COLUMN active_allocation_id TEXT;
ALTER TABLE coursera_active_timer ADD COLUMN active_lesson_id TEXT;
ALTER TABLE coursera_active_timer ADD COLUMN last_switch_elapsed_seconds INTEGER NOT NULL DEFAULT 0 CHECK (last_switch_elapsed_seconds >= 0);

-- 3. Extend checkpoint event kinds to include explicit 'switch' transitions.
CREATE TABLE coursera_timer_checkpoints_v13 (
  checkpoint_id TEXT PRIMARY KEY NOT NULL,
  session_id TEXT NOT NULL REFERENCES external_course_sessions(id) ON DELETE CASCADE,
  course_id TEXT NOT NULL REFERENCES external_courses(id) ON DELETE CASCADE,
  cumulative_elapsed_seconds INTEGER NOT NULL CHECK (cumulative_elapsed_seconds >= 0),
  delta_seconds INTEGER NOT NULL CHECK (delta_seconds >= 0),
  source_event TEXT NOT NULL CHECK (
    source_event IN ('start', 'tick', 'pause', 'resume', 'switch', 'finish', 'recover', 'sync')
  ),
  recorded_at_utc TEXT NOT NULL
);

INSERT INTO coursera_timer_checkpoints_v13 (
  checkpoint_id, session_id, course_id, cumulative_elapsed_seconds, delta_seconds, source_event, recorded_at_utc
)
SELECT checkpoint_id, session_id, course_id, cumulative_elapsed_seconds, delta_seconds, source_event, recorded_at_utc
FROM coursera_timer_checkpoints;

DROP TABLE coursera_timer_checkpoints;
ALTER TABLE coursera_timer_checkpoints_v13 RENAME TO coursera_timer_checkpoints;

CREATE INDEX IF NOT EXISTS idx_coursera_checkpoints_session
  ON coursera_timer_checkpoints (session_id, recorded_at_utc DESC);

-- 4. Dedicated normalized study preferences table (per-weekday targets, rest days, timezone, split policy).
CREATE TABLE IF NOT EXISTS coursera_study_preferences (
  course_id TEXT PRIMARY KEY NOT NULL REFERENCES external_courses(id) ON DELETE CASCADE,
  daily_minutes INTEGER NOT NULL DEFAULT 30 CHECK (daily_minutes >= 15 AND daily_minutes <= 360),
  weekday_minutes_json TEXT NOT NULL DEFAULT '{}',
  selected_weekdays_json TEXT NOT NULL DEFAULT '[1,2,3,4,5]',
  rest_dates_json TEXT NOT NULL DEFAULT '[]',
  preferred_time_local TEXT NOT NULL DEFAULT '19:00',
  start_date_local TEXT NOT NULL,
  deadline_date_local TEXT,
  timezone_id TEXT NOT NULL DEFAULT 'UTC',
  allow_lesson_splitting INTEGER NOT NULL DEFAULT 1 CHECK (allow_lesson_splitting IN (0, 1)),
  updated_at_utc TEXT NOT NULL
);

INSERT OR IGNORE INTO coursera_study_preferences (
  course_id,
  daily_minutes,
  weekday_minutes_json,
  selected_weekdays_json,
  rest_dates_json,
  preferred_time_local,
  start_date_local,
  deadline_date_local,
  timezone_id,
  allow_lesson_splitting,
  updated_at_utc
)
SELECT
  id,
  daily_minutes,
  '{}',
  selected_weekdays_json,
  '[]',
  preferred_time_local,
  start_date_local,
  deadline_date_local,
  timezone_id,
  1,
  updated_at_utc
FROM external_courses;
