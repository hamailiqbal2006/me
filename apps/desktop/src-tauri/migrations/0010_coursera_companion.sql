-- Phase 03.x: Coursera Learning Companion — separate external course & curriculum storage
-- Additive forward-only SQLCipher schema extension (preserves YouTube sources and Plan blocks).

CREATE TABLE IF NOT EXISTS external_courses (
  id TEXT PRIMARY KEY NOT NULL,
  platform TEXT NOT NULL CHECK (platform IN ('coursera')),
  canonical_url TEXT NOT NULL,
  normalized_course_key TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  instructor TEXT,
  description TEXT,
  estimated_total_minutes INTEGER CHECK (estimated_total_minutes IS NULL OR estimated_total_minutes > 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'completed', 'archived')),
  daily_minutes INTEGER NOT NULL DEFAULT 45 CHECK (daily_minutes >= 15 AND daily_minutes <= 360),
  preferred_time_local TEXT NOT NULL DEFAULT '19:00',
  selected_weekdays_json TEXT NOT NULL DEFAULT '[1,2,3,4,5]',
  start_date_local TEXT NOT NULL,
  deadline_date_local TEXT,
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_external_courses_status
  ON external_courses (status, updated_at_utc DESC);

CREATE TABLE IF NOT EXISTS external_course_modules (
  id TEXT PRIMARY KEY NOT NULL,
  course_id TEXT NOT NULL REFERENCES external_courses(id) ON DELETE CASCADE,
  order_index INTEGER NOT NULL CHECK (order_index >= 0),
  title TEXT NOT NULL,
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_external_modules_course_order
  ON external_course_modules (course_id, order_index ASC);

CREATE TABLE IF NOT EXISTS external_course_lessons (
  id TEXT PRIMARY KEY NOT NULL,
  course_id TEXT NOT NULL REFERENCES external_courses(id) ON DELETE CASCADE,
  module_id TEXT NOT NULL REFERENCES external_course_modules(id) ON DELETE CASCADE,
  order_index INTEGER NOT NULL CHECK (order_index >= 0),
  title TEXT NOT NULL,
  lesson_type TEXT NOT NULL CHECK (lesson_type IN ('video', 'reading', 'quiz', 'assignment', 'lab', 'other')),
  estimated_minutes INTEGER CHECK (estimated_minutes IS NULL OR estimated_minutes > 0),
  external_url TEXT,
  progress_status TEXT NOT NULL DEFAULT 'not_started' CHECK (progress_status IN ('not_started', 'in_progress', 'completed', 'skipped')),
  completed_at_utc TEXT,
  actual_study_minutes INTEGER CHECK (actual_study_minutes IS NULL OR actual_study_minutes >= 0),
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_external_lessons_module_order
  ON external_course_lessons (module_id, order_index ASC);

CREATE INDEX IF NOT EXISTS idx_external_lessons_course_status
  ON external_course_lessons (course_id, progress_status);

CREATE TABLE IF NOT EXISTS external_course_sessions (
  id TEXT PRIMARY KEY NOT NULL,
  course_id TEXT NOT NULL REFERENCES external_courses(id) ON DELETE CASCADE,
  plan_block_id TEXT REFERENCES plan_blocks(id) ON DELETE SET NULL,
  session_number INTEGER NOT NULL CHECK (session_number >= 1),
  lesson_ids_json TEXT NOT NULL DEFAULT '[]',
  lesson_titles_json TEXT NOT NULL DEFAULT '[]',
  scheduled_start_sec INTEGER NOT NULL,
  scheduled_end_sec INTEGER NOT NULL CHECK (scheduled_end_sec > scheduled_start_sec),
  scheduled_date_local TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes >= 1),
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'completed', 'skipped')),
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_external_sessions_course_num
  ON external_course_sessions (course_id, session_number ASC);

CREATE INDEX IF NOT EXISTS idx_external_sessions_plan_block
  ON external_course_sessions (plan_block_id);
