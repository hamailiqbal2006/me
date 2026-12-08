-- Phase 03.1.3: Learning state integrity ('content_complete'), compilation transcript mapping,
-- official course material resource caching, and preserving 100% of user progress cleanly.

CREATE TABLE learning_sessions_v4 (
    id TEXT PRIMARY KEY,
    course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    plan_id TEXT NOT NULL REFERENCES learning_plans(id) ON DELETE CASCADE,
    session_number INTEGER NOT NULL CHECK (session_number >= 1),
    title TEXT NOT NULL,
    total_duration_sec INTEGER NOT NULL CHECK (total_duration_sec > 0),
    scheduled_date_local TEXT NOT NULL,
    scheduled_start_utc TEXT NOT NULL,
    scheduled_end_utc TEXT NOT NULL,
    reserved_end_utc TEXT,
    exam_duration_sec INTEGER NOT NULL DEFAULT 900 CHECK (exam_duration_sec >= 0),
    timezone_id TEXT NOT NULL,
    state TEXT NOT NULL CHECK (
        state IN (
            'upcoming',
            'ready',
            'in_progress',
            'content_complete',
            'exam_ready',
            'exam_active',
            'completed',
            'missed',
            'paused',
            'rescheduled',
            'incomplete_coverage',
            'repair_required'
        )
    ),
    session_mode TEXT NOT NULL DEFAULT 'adaptive_daily' CHECK (
        session_mode IN ('adaptive_daily', 'fixed_legacy')
    ),
    cursor_start_sec INTEGER NOT NULL DEFAULT 0 CHECK (cursor_start_sec >= 0),
    cursor_start_video_index INTEGER NOT NULL DEFAULT 0 CHECK (cursor_start_video_index >= 0),
    target_quota_sec INTEGER NOT NULL DEFAULT 1800 CHECK (target_quota_sec >= 0),
    unique_covered_sec INTEGER NOT NULL DEFAULT 0 CHECK (unique_covered_sec >= 0),
    skipped_sec INTEGER NOT NULL DEFAULT 0 CHECK (skipped_sec >= 0),
    completed_at_utc TEXT,
    actual_elapsed_sec INTEGER NOT NULL DEFAULT 0 CHECK (actual_elapsed_sec >= 0),
    verified_coverage_sec INTEGER NOT NULL DEFAULT 0 CHECK (verified_coverage_sec >= 0),
    coverage_percent INTEGER NOT NULL DEFAULT 0 CHECK (coverage_percent >= 0 AND coverage_percent <= 100),
    assessment_status TEXT NOT NULL DEFAULT 'pending' CHECK (
        assessment_status IN (
            'not_implemented',
            'pending',
            'ready',
            'in_progress',
            'passed',
            'failed',
            'expired',
            'insufficient_material'
        )
    ),
    xp_pending_event_id TEXT,
    UNIQUE (course_id, plan_id, session_number)
);

INSERT INTO learning_sessions_v4 (
    id, course_id, plan_id, session_number, title, total_duration_sec,
    scheduled_date_local, scheduled_start_utc, scheduled_end_utc, reserved_end_utc,
    exam_duration_sec, timezone_id, state, session_mode, cursor_start_sec,
    cursor_start_video_index, target_quota_sec, unique_covered_sec, skipped_sec,
    completed_at_utc, actual_elapsed_sec, verified_coverage_sec, coverage_percent,
    assessment_status, xp_pending_event_id
)
SELECT
    ls.id,
    ls.course_id,
    ls.plan_id,
    ls.session_number,
    ls.title,
    ls.total_duration_sec,
    ls.scheduled_date_local,
    ls.scheduled_start_utc,
    ls.scheduled_end_utc,
    ls.reserved_end_utc,
    ls.exam_duration_sec,
    ls.timezone_id,
    CASE
        WHEN ls.state = 'exam_ready'
         AND NOT EXISTS (
            SELECT 1 FROM assessments a
            WHERE a.session_id = ls.id AND a.grounding_verified = 1 AND a.question_count >= 1
         )
        THEN 'content_complete'
        ELSE ls.state
    END,
    ls.session_mode,
    ls.cursor_start_sec,
    ls.cursor_start_video_index,
    ls.target_quota_sec,
    ls.unique_covered_sec,
    ls.skipped_sec,
    ls.completed_at_utc,
    ls.actual_elapsed_sec,
    ls.verified_coverage_sec,
    ls.coverage_percent,
    CASE
        WHEN ls.assessment_status = 'ready'
         AND NOT EXISTS (
            SELECT 1 FROM assessments a
            WHERE a.session_id = ls.id AND a.grounding_verified = 1 AND a.question_count >= 1
         )
        THEN CASE
            WHEN EXISTS (SELECT 1 FROM transcript_sources ts WHERE ts.course_id = ls.course_id)
            THEN 'pending'
            ELSE 'insufficient_material'
        END
        ELSE ls.assessment_status
    END,
    ls.xp_pending_event_id
FROM learning_sessions ls;

DROP TABLE learning_sessions;
ALTER TABLE learning_sessions_v4 RENAME TO learning_sessions;

CREATE INDEX IF NOT EXISTS idx_sessions_course_date ON learning_sessions (course_id, scheduled_date_local);
CREATE INDEX IF NOT EXISTS idx_sessions_plan_state ON learning_sessions (plan_id, state);

CREATE TABLE IF NOT EXISTS compilation_transcript_mappings (
    id TEXT PRIMARY KEY,
    course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    source_video_id TEXT NOT NULL,
    lecture_key TEXT NOT NULL,
    lecture_title TEXT NOT NULL,
    transcript_id TEXT NOT NULL REFERENCES transcript_sources(id) ON DELETE CASCADE,
    compilation_start_sec INTEGER NOT NULL CHECK (compilation_start_sec >= 0),
    compilation_end_sec INTEGER NOT NULL CHECK (compilation_end_sec > compilation_start_sec),
    transcript_relative_offset_sec INTEGER NOT NULL DEFAULT 0,
    verified_status TEXT NOT NULL CHECK (verified_status IN ('verified', 'unverified_manual', 'mismatch_excluded')),
    mapping_version TEXT NOT NULL,
    created_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_compilation_map_course ON compilation_transcript_mappings (course_id, source_video_id, compilation_start_sec);

CREATE TABLE IF NOT EXISTS course_material_resources (
    id TEXT PRIMARY KEY,
    course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    provider_kind TEXT NOT NULL,
    resource_url TEXT NOT NULL,
    label TEXT NOT NULL,
    availability_status TEXT NOT NULL,
    metadata_json TEXT,
    verified_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_course_materials_course ON course_material_resources (course_id, verified_at_utc);
