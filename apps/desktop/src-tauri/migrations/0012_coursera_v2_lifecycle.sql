-- Phase 02 (LEARN 2.0): Persistent study session lifecycle, allocation separation,
-- timer idempotency checkpoints, course-specific access state, and URL preservation.
-- Executed inside transaction by migrations.rs with PRAGMA foreign_keys = OFF -> ON + check.

-- 1. Preserve original user-supplied URL & timezone independently from canonicalUrl & entryUrl.
ALTER TABLE external_courses ADD COLUMN original_user_url TEXT;
ALTER TABLE external_courses ADD COLUMN timezone_id TEXT NOT NULL DEFAULT 'UTC';

UPDATE external_courses
SET original_user_url = COALESCE(entry_url, canonical_url)
WHERE original_user_url IS NULL;

-- 2. Track partial study time on lessons separately from completion & track URL verification state.
ALTER TABLE external_course_lessons ADD COLUMN logged_study_seconds INTEGER NOT NULL DEFAULT 0 CHECK (logged_study_seconds >= 0);
ALTER TABLE external_course_lessons ADD COLUMN url_verification_status TEXT NOT NULL DEFAULT 'missing' CHECK (
  url_verification_status IN ('missing', 'unverified', 'access_dependent', 'user_confirmed', 'provider_verified', 'invalid')
);

UPDATE external_course_lessons
SET logged_study_seconds = COALESCE(actual_study_minutes, 0) * 60
WHERE actual_study_minutes IS NOT NULL AND actual_study_minutes > 0;

UPDATE external_course_lessons
SET url_verification_status = CASE
  WHEN external_url IS NOT NULL AND TRIM(external_url) != '' THEN 'unverified'
  ELSE 'missing'
END;

-- 3. Rebuild external_course_sessions with full 8-state lifecycle, timestamps, elapsed seconds & version.
CREATE TABLE external_course_sessions_v12 (
  id TEXT PRIMARY KEY NOT NULL,
  course_id TEXT NOT NULL REFERENCES external_courses(id) ON DELETE CASCADE,
  plan_block_id TEXT REFERENCES plan_blocks(id) ON DELETE SET NULL,
  session_number INTEGER NOT NULL CHECK (session_number >= 1),
  lesson_ids_json TEXT NOT NULL DEFAULT '[]',
  lesson_titles_json TEXT NOT NULL DEFAULT '[]',
  scheduled_start_sec INTEGER NOT NULL,
  scheduled_end_sec INTEGER NOT NULL CHECK (scheduled_end_sec > scheduled_start_sec),
  scheduled_date_local TEXT NOT NULL,
  timezone_id TEXT NOT NULL DEFAULT 'UTC',
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes >= 1),
  actual_elapsed_seconds INTEGER NOT NULL DEFAULT 0 CHECK (actual_elapsed_seconds >= 0),
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (
    status IN ('scheduled', 'running', 'paused', 'partial', 'completed', 'missed', 'interrupted', 'cancelled')
  ),
  target_achieved INTEGER NOT NULL DEFAULT 0 CHECK (target_achieved IN (0, 1)),
  started_at_utc TEXT,
  last_checkpoint_at_utc TEXT,
  finished_at_utc TEXT,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);

INSERT INTO external_course_sessions_v12 (
  id,
  course_id,
  plan_block_id,
  session_number,
  lesson_ids_json,
  lesson_titles_json,
  scheduled_start_sec,
  scheduled_end_sec,
  scheduled_date_local,
  timezone_id,
  duration_minutes,
  actual_elapsed_seconds,
  status,
  target_achieved,
  started_at_utc,
  last_checkpoint_at_utc,
  finished_at_utc,
  version,
  created_at_utc,
  updated_at_utc
)
SELECT
  s.id,
  s.course_id,
  s.plan_block_id,
  s.session_number,
  s.lesson_ids_json,
  s.lesson_titles_json,
  s.scheduled_start_sec,
  s.scheduled_end_sec,
  s.scheduled_date_local,
  COALESCE(ec.timezone_id, 'UTC'),
  s.duration_minutes,
  COALESCE((SELECT MAX(0, pb.actual_elapsed_sec) FROM plan_blocks pb WHERE pb.id = s.plan_block_id), 0),
  CASE
    WHEN s.status = 'completed' THEN 'completed'
    WHEN s.status = 'skipped' THEN 'cancelled'
    WHEN COALESCE((SELECT pb.completed FROM plan_blocks pb WHERE pb.id = s.plan_block_id), 0) > 0 THEN 'completed'
    ELSE 'scheduled'
  END,
  CASE
    WHEN s.status = 'completed' OR COALESCE((SELECT pb.completed FROM plan_blocks pb WHERE pb.id = s.plan_block_id), 0) > 0 THEN 1
    ELSE 0
  END,
  CASE
    WHEN COALESCE((SELECT pb.actual_elapsed_sec FROM plan_blocks pb WHERE pb.id = s.plan_block_id), 0) > 0 THEN s.created_at_utc
    ELSE NULL
  END,
  CASE
    WHEN COALESCE((SELECT pb.actual_elapsed_sec FROM plan_blocks pb WHERE pb.id = s.plan_block_id), 0) > 0 THEN s.updated_at_utc
    ELSE NULL
  END,
  CASE
    WHEN s.status = 'completed' OR COALESCE((SELECT pb.completed FROM plan_blocks pb WHERE pb.id = s.plan_block_id), 0) > 0 THEN s.updated_at_utc
    ELSE NULL
  END,
  1,
  s.created_at_utc,
  s.updated_at_utc
FROM external_course_sessions s
LEFT JOIN external_courses ec ON ec.id = s.course_id;

DROP TABLE external_course_sessions;
ALTER TABLE external_course_sessions_v12 RENAME TO external_course_sessions;

CREATE INDEX IF NOT EXISTS idx_external_sessions_course_num
  ON external_course_sessions (course_id, session_number ASC);

CREATE INDEX IF NOT EXISTS idx_external_sessions_plan_block
  ON external_course_sessions (plan_block_id);

CREATE INDEX IF NOT EXISTS idx_external_sessions_status_date
  ON external_course_sessions (course_id, status, scheduled_date_local ASC);

-- 4. Relational M:N study session allocations (separating study blocks from lesson items).
CREATE TABLE IF NOT EXISTS coursera_session_allocations (
  id TEXT PRIMARY KEY NOT NULL,
  session_id TEXT NOT NULL REFERENCES external_course_sessions(id) ON DELETE CASCADE,
  course_id TEXT NOT NULL REFERENCES external_courses(id) ON DELETE CASCADE,
  lesson_id TEXT NOT NULL REFERENCES external_course_lessons(id) ON DELETE CASCADE,
  sequence_index INTEGER NOT NULL CHECK (sequence_index >= 0),
  part_number INTEGER CHECK (part_number IS NULL OR part_number >= 1),
  allocated_minutes INTEGER NOT NULL CHECK (allocated_minutes >= 1),
  recorded_study_seconds INTEGER NOT NULL DEFAULT 0 CHECK (recorded_study_seconds >= 0),
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL,
  UNIQUE (session_id, sequence_index)
);

CREATE INDEX IF NOT EXISTS idx_coursera_allocations_session
  ON coursera_session_allocations (session_id, sequence_index ASC);

CREATE INDEX IF NOT EXISTS idx_coursera_allocations_lesson
  ON coursera_session_allocations (lesson_id, session_id);

-- Migrate existing valid session-to-lesson mappings into relational allocation rows.
INSERT OR IGNORE INTO coursera_session_allocations (
  id,
  session_id,
  course_id,
  lesson_id,
  sequence_index,
  part_number,
  allocated_minutes,
  recorded_study_seconds,
  created_at_utc,
  updated_at_utc
)
SELECT
  'alloc_mig_' || s.id || '_' || je.key,
  s.id,
  s.course_id,
  je.value,
  CAST(je.key AS INTEGER),
  NULL,
  MAX(
    1,
    COALESCE(
      l.estimated_minutes,
      s.duration_minutes / MAX(1, json_array_length(s.lesson_ids_json))
    )
  ),
  CASE
    WHEN CAST(je.key AS INTEGER) = 0 THEN s.actual_elapsed_seconds
    ELSE 0
  END,
  s.created_at_utc,
  s.updated_at_utc
FROM external_course_sessions s
JOIN json_each(s.lesson_ids_json) je
JOIN external_course_lessons l ON l.id = je.value AND l.course_id = s.course_id
WHERE json_valid(s.lesson_ids_json) = 1;

-- 5. Idempotent timer checkpoints + singleton active timer lock (max 1 running session).
CREATE TABLE IF NOT EXISTS coursera_timer_checkpoints (
  checkpoint_id TEXT PRIMARY KEY NOT NULL,
  session_id TEXT NOT NULL REFERENCES external_course_sessions(id) ON DELETE CASCADE,
  course_id TEXT NOT NULL REFERENCES external_courses(id) ON DELETE CASCADE,
  cumulative_elapsed_seconds INTEGER NOT NULL CHECK (cumulative_elapsed_seconds >= 0),
  delta_seconds INTEGER NOT NULL CHECK (delta_seconds >= 0),
  source_event TEXT NOT NULL CHECK (
    source_event IN ('start', 'tick', 'pause', 'resume', 'finish', 'recover', 'sync')
  ),
  recorded_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_coursera_checkpoints_session
  ON coursera_timer_checkpoints (session_id, recorded_at_utc DESC);

CREATE TABLE IF NOT EXISTS coursera_active_timer (
  singleton_id INTEGER PRIMARY KEY CHECK (singleton_id = 1),
  session_id TEXT NOT NULL UNIQUE REFERENCES external_course_sessions(id) ON DELETE CASCADE,
  course_id TEXT NOT NULL REFERENCES external_courses(id) ON DELETE CASCADE,
  state TEXT NOT NULL CHECK (state IN ('running', 'paused')),
  base_elapsed_seconds INTEGER NOT NULL CHECK (base_elapsed_seconds >= 0),
  started_at_utc TEXT NOT NULL,
  last_checkpoint_at_utc TEXT NOT NULL
);

-- 6. Per-course access state (never storing passwords, cookies, or tokens).
CREATE TABLE IF NOT EXISTS coursera_course_access (
  course_id TEXT PRIMARY KEY NOT NULL REFERENCES external_courses(id) ON DELETE CASCADE,
  access_status TEXT NOT NULL DEFAULT 'unknown' CHECK (
    access_status IN ('unknown', 'sign_in_required', 'user_confirmed', 'provider_verified', 'expired', 'unavailable')
  ),
  account_label TEXT,
  confirmed_at_utc TEXT,
  expires_at_utc TEXT,
  updated_at_utc TEXT NOT NULL
);

INSERT OR IGNORE INTO coursera_course_access (course_id, access_status, updated_at_utc)
SELECT id, 'unknown', updated_at_utc FROM external_courses;
