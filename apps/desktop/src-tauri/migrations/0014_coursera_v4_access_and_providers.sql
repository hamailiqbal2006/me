-- Phase 04 (LEARN 2.0): Explicit 10-state Coursera access lifecycle, persistent browser
-- profile identity, account-switch invalidation, and curriculum provider provenance.
-- Executed inside transaction by migrations.rs with PRAGMA foreign_keys = OFF -> ON + check.

-- 1. Persistent browser profile tracking (never stores credentials, cookies, or secrets).
CREATE TABLE IF NOT EXISTS coursera_browser_profiles (
  profile_id TEXT PRIMARY KEY NOT NULL,
  account_label TEXT,
  auth_state TEXT NOT NULL DEFAULT 'unknown' CHECK (
    auth_state IN ('unknown', 'sign_in_required', 'signing_in', 'authenticated', 'expired', 'external_browser_required', 'connection_error')
  ),
  last_auth_check_utc TEXT,
  updated_at_utc TEXT NOT NULL
);

INSERT OR IGNORE INTO coursera_browser_profiles (
  profile_id, account_label, auth_state, last_auth_check_utc, updated_at_utc
) VALUES (
  'coursera_default', NULL, 'unknown', NULL, '1970-01-01T00:00:00Z'
);

-- 2. Rebuild coursera_course_access with full 10-state machine + profile association + error summary.
CREATE TABLE coursera_course_access_v14 (
  course_id TEXT PRIMARY KEY NOT NULL REFERENCES external_courses(id) ON DELETE CASCADE,
  access_status TEXT NOT NULL DEFAULT 'unknown' CHECK (
    access_status IN (
      'unknown',
      'sign_in_required',
      'signing_in',
      'access_check_required',
      'user_confirmed',
      'provider_verified',
      'expired',
      'unavailable',
      'external_browser_required',
      'connection_error'
    )
  ),
  browser_profile_id TEXT NOT NULL DEFAULT 'coursera_default',
  account_label TEXT,
  auth_method TEXT CHECK (auth_method IS NULL OR auth_method IN ('email_password', 'external_browser', 'provider_oauth')),
  last_error TEXT,
  confirmed_at_utc TEXT,
  expires_at_utc TEXT,
  updated_at_utc TEXT NOT NULL
);

INSERT INTO coursera_course_access_v14 (
  course_id,
  access_status,
  browser_profile_id,
  account_label,
  auth_method,
  last_error,
  confirmed_at_utc,
  expires_at_utc,
  updated_at_utc
)
SELECT
  course_id,
  CASE
    WHEN access_status IN (
      'unknown', 'sign_in_required', 'signing_in', 'access_check_required',
      'user_confirmed', 'provider_verified', 'expired', 'unavailable',
      'external_browser_required', 'connection_error'
    ) THEN access_status
    ELSE 'unknown'
  END,
  'coursera_default',
  account_label,
  CASE
    WHEN access_status = 'provider_verified' THEN 'provider_oauth'
    WHEN access_status = 'user_confirmed' THEN 'email_password'
    ELSE NULL
  END,
  NULL,
  confirmed_at_utc,
  expires_at_utc,
  updated_at_utc
FROM coursera_course_access;

DROP TABLE coursera_course_access;
ALTER TABLE coursera_course_access_v14 RENAME TO coursera_course_access;

-- 3. Track truthful curriculum provider origin & snapshot version per course.
ALTER TABLE external_courses ADD COLUMN curriculum_source_type TEXT NOT NULL DEFAULT 'manual' CHECK (
  curriculum_source_type IN ('authorized_api', 'snapshot', 'learner_import', 'manual', 'partial', 'unavailable')
);
ALTER TABLE external_courses ADD COLUMN curriculum_snapshot_version TEXT;

UPDATE external_courses
SET
  curriculum_source_type = CASE
    WHEN normalized_course_key = 'coursera:/learn/dlai-agentic-ai'
      AND EXISTS (SELECT 1 FROM external_course_lessons l WHERE l.course_id = external_courses.id)
      THEN 'snapshot'
    WHEN EXISTS (SELECT 1 FROM external_course_lessons l WHERE l.course_id = external_courses.id)
      THEN 'learner_import'
    ELSE 'manual'
  END,
  curriculum_snapshot_version = CASE
    WHEN normalized_course_key = 'coursera:/learn/dlai-agentic-ai' THEN '2026-12-15'
    ELSE NULL
  END;
