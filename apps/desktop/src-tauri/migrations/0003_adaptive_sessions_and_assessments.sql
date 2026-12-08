-- Phase 03.1.2: Adaptive daily sessions, 600s daily intentional skip allowance,
-- short course display titles, combined exam calendar reservations, transcript sources,
-- immutable exam coverage snapshots, assessments, active exam timers, answers & results.

ALTER TABLE courses ADD COLUMN short_title TEXT;
ALTER TABLE courses ADD COLUMN exam_duration_minutes INTEGER NOT NULL DEFAULT 15;

ALTER TABLE learning_plans ADD COLUMN exam_duration_minutes INTEGER NOT NULL DEFAULT 15;

ALTER TABLE progression_outbox ADD COLUMN event_kind TEXT NOT NULL DEFAULT 'study_session';
ALTER TABLE progression_outbox ADD COLUMN assessment_id TEXT;
ALTER TABLE progression_outbox ADD COLUMN score_percent INTEGER;

-- Rebuild learning_sessions with expanded state / assessment_status constraints and adaptive columns,
-- preserving 100% of existing Phase 03.1 / 03.1.1 session rows and checkpoints honestly.
CREATE TABLE learning_sessions_v3 (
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

INSERT INTO learning_sessions_v3 (
    id,
    course_id,
    plan_id,
    session_number,
    title,
    total_duration_sec,
    scheduled_date_local,
    scheduled_start_utc,
    scheduled_end_utc,
    reserved_end_utc,
    exam_duration_sec,
    timezone_id,
    state,
    session_mode,
    cursor_start_sec,
    cursor_start_video_index,
    target_quota_sec,
    unique_covered_sec,
    skipped_sec,
    completed_at_utc,
    actual_elapsed_sec,
    verified_coverage_sec,
    coverage_percent,
    assessment_status,
    xp_pending_event_id
)
SELECT
    id,
    course_id,
    plan_id,
    session_number,
    title,
    total_duration_sec,
    scheduled_date_local,
    scheduled_start_utc,
    scheduled_end_utc,
    scheduled_end_utc,
    CASE WHEN state = 'completed' AND assessment_status = 'not_implemented' THEN 0 ELSE 900 END,
    timezone_id,
    state,
    'fixed_legacy',
    COALESCE((
        SELECT MIN(seg.start_sec)
        FROM learning_session_segments seg
        WHERE seg.session_id = learning_sessions.id
    ), 0),
    0,
    total_duration_sec,
    verified_coverage_sec,
    0,
    completed_at_utc,
    actual_elapsed_sec,
    verified_coverage_sec,
    coverage_percent,
    assessment_status,
    xp_pending_event_id
FROM learning_sessions;

DROP TABLE learning_sessions;
ALTER TABLE learning_sessions_v3 RENAME TO learning_sessions;

CREATE INDEX IF NOT EXISTS idx_sessions_course_date ON learning_sessions (course_id, scheduled_date_local);
CREATE INDEX IF NOT EXISTS idx_sessions_plan_state ON learning_sessions (plan_id, state);

CREATE TABLE IF NOT EXISTS daily_skip_budgets (
    course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    civil_date_local TEXT NOT NULL,
    timezone_id TEXT NOT NULL,
    limit_sec INTEGER NOT NULL DEFAULT 600 CHECK (limit_sec >= 0),
    used_sec INTEGER NOT NULL DEFAULT 0 CHECK (used_sec >= 0),
    updated_at_utc TEXT NOT NULL,
    PRIMARY KEY (course_id, civil_date_local)
);

CREATE TABLE IF NOT EXISTS skipped_intervals (
    id TEXT PRIMARY KEY,
    course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    session_id TEXT NOT NULL REFERENCES learning_sessions(id) ON DELETE CASCADE,
    civil_date_local TEXT NOT NULL,
    source_video_id TEXT NOT NULL,
    video_id TEXT NOT NULL,
    start_sec INTEGER NOT NULL CHECK (start_sec >= 0),
    end_sec INTEGER NOT NULL CHECK (end_sec > start_sec),
    skipped_sec INTEGER NOT NULL CHECK (skipped_sec > 0),
    reason TEXT NOT NULL CHECK (reason IN ('explicit_skip_control', 'native_seek_forward')),
    created_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_skipped_session ON skipped_intervals (session_id, start_sec);
CREATE INDEX IF NOT EXISTS idx_skipped_course_day ON skipped_intervals (course_id, civil_date_local);

CREATE TABLE IF NOT EXISTS transcript_sources (
    id TEXT PRIMARY KEY,
    course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    source_kind TEXT NOT NULL CHECK (
        source_kind IN (
            'srt_import',
            'vtt_import',
            'creator_transcript',
            'youtube_captions_api_authorized',
            'whisper_local_authorized_media',
            'manual_notes'
        )
    ),
    language_code TEXT NOT NULL DEFAULT 'en',
    label TEXT NOT NULL,
    entry_count INTEGER NOT NULL DEFAULT 0 CHECK (entry_count >= 0),
    covered_sec INTEGER NOT NULL DEFAULT 0 CHECK (covered_sec >= 0),
    attribution_note TEXT,
    created_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS transcript_entries (
    id TEXT PRIMARY KEY,
    course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    source_id TEXT NOT NULL REFERENCES transcript_sources(id) ON DELETE CASCADE,
    source_video_id TEXT NOT NULL,
    video_id TEXT NOT NULL,
    order_index INTEGER NOT NULL CHECK (order_index >= 0),
    start_sec INTEGER NOT NULL CHECK (start_sec >= 0),
    end_sec INTEGER NOT NULL CHECK (end_sec >= start_sec),
    text TEXT NOT NULL,
    sanitized INTEGER NOT NULL DEFAULT 1 CHECK (sanitized IN (0, 1))
);

CREATE INDEX IF NOT EXISTS idx_transcript_course_video ON transcript_entries (course_id, source_video_id, start_sec);

CREATE TABLE IF NOT EXISTS exam_coverage_snapshots (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES learning_sessions(id) ON DELETE CASCADE,
    course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    snapshot_hash TEXT NOT NULL,
    civil_date_local TEXT NOT NULL,
    cursor_start_sec INTEGER NOT NULL CHECK (cursor_start_sec >= 0),
    cursor_end_sec INTEGER NOT NULL CHECK (cursor_end_sec >= cursor_start_sec),
    unique_watched_sec INTEGER NOT NULL CHECK (unique_watched_sec >= 0),
    skipped_sec INTEGER NOT NULL CHECK (skipped_sec >= 0),
    watched_intervals_json TEXT NOT NULL,
    skipped_intervals_json TEXT NOT NULL,
    grounded_excerpt_count INTEGER NOT NULL DEFAULT 0,
    total_grounded_words INTEGER NOT NULL DEFAULT 0,
    availability_status TEXT NOT NULL,
    created_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS assessments (
    id TEXT PRIMARY KEY,
    course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    session_id TEXT NOT NULL REFERENCES learning_sessions(id) ON DELETE CASCADE,
    snapshot_id TEXT NOT NULL REFERENCES exam_coverage_snapshots(id) ON DELETE CASCADE,
    generator_kind TEXT NOT NULL CHECK (generator_kind IN ('local_llm', 'deterministic_grounded', 'unavailable')),
    model_identifier TEXT,
    question_count INTEGER NOT NULL CHECK (question_count >= 0),
    time_limit_sec INTEGER NOT NULL DEFAULT 900 CHECK (time_limit_sec >= 60),
    pass_threshold_percent INTEGER NOT NULL DEFAULT 70,
    questions_json TEXT NOT NULL,
    grounding_verified INTEGER NOT NULL DEFAULT 1 CHECK (grounding_verified IN (0, 1)),
    created_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_assessments_session ON assessments (session_id, created_at_utc);

CREATE TABLE IF NOT EXISTS exam_attempts (
    id TEXT PRIMARY KEY,
    assessment_id TEXT NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
    course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    session_id TEXT NOT NULL REFERENCES learning_sessions(id) ON DELETE CASCADE,
    attempt_number INTEGER NOT NULL CHECK (attempt_number >= 1),
    mode TEXT NOT NULL CHECK (mode IN ('graded', 'practice')),
    state TEXT NOT NULL,
    current_question_index INTEGER NOT NULL DEFAULT 0 CHECK (current_question_index >= 0),
    started_at_utc TEXT NOT NULL,
    deadline_at_utc TEXT NOT NULL,
    monotonic_elapsed_sec INTEGER NOT NULL DEFAULT 0 CHECK (monotonic_elapsed_sec >= 0),
    submitted_at_utc TEXT,
    expired_on_recovery INTEGER NOT NULL DEFAULT 0 CHECK (expired_on_recovery IN (0, 1)),
    created_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_attempts_session ON exam_attempts (session_id, attempt_number);

CREATE TABLE IF NOT EXISTS exam_answers (
    attempt_id TEXT NOT NULL REFERENCES exam_attempts(id) ON DELETE CASCADE,
    question_id TEXT NOT NULL,
    selected_option TEXT CHECK (selected_option IN ('A', 'B', 'C', 'D')),
    flagged INTEGER NOT NULL DEFAULT 0 CHECK (flagged IN (0, 1)),
    updated_at_utc TEXT NOT NULL,
    PRIMARY KEY (attempt_id, question_id)
);

CREATE TABLE IF NOT EXISTS exam_results (
    id TEXT PRIMARY KEY,
    attempt_id TEXT NOT NULL UNIQUE REFERENCES exam_attempts(id) ON DELETE CASCADE,
    assessment_id TEXT NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
    course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    session_id TEXT NOT NULL REFERENCES learning_sessions(id) ON DELETE CASCADE,
    attempt_number INTEGER NOT NULL CHECK (attempt_number >= 1),
    mode TEXT NOT NULL CHECK (mode IN ('graded', 'practice')),
    total_questions INTEGER NOT NULL CHECK (total_questions >= 1),
    answered_count INTEGER NOT NULL CHECK (answered_count >= 0),
    correct_count INTEGER NOT NULL CHECK (correct_count >= 0),
    score_percent INTEGER NOT NULL CHECK (score_percent >= 0 AND score_percent <= 100),
    passed INTEGER NOT NULL CHECK (passed IN (0, 1)),
    distinction INTEGER NOT NULL CHECK (distinction IN (0, 1)),
    expired_auto_submitted INTEGER NOT NULL DEFAULT 0 CHECK (expired_auto_submitted IN (0, 1)),
    xp_awarded INTEGER NOT NULL DEFAULT 0 CHECK (xp_awarded >= 0),
    xp_outbox_event_id TEXT,
    completed_at_utc TEXT NOT NULL,
    breakdown_json TEXT NOT NULL
);
