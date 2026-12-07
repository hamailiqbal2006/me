CREATE TABLE IF NOT EXISTS courses (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    source_kind TEXT NOT NULL CHECK (source_kind IN ('youtube_video', 'youtube_playlist')),
    normalized_source_key TEXT NOT NULL UNIQUE,
    canonical_url TEXT NOT NULL,
    channel_name TEXT NOT NULL,
    thumbnail_url TEXT,
    status TEXT NOT NULL CHECK (status IN ('active', 'paused', 'completed', 'archived')),
    total_duration_sec INTEGER NOT NULL CHECK (total_duration_sec > 0),
    created_at_utc TEXT NOT NULL,
    updated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS source_videos (
    id TEXT PRIMARY KEY,
    course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    order_index INTEGER NOT NULL CHECK (order_index >= 0),
    video_id TEXT NOT NULL,
    title TEXT NOT NULL,
    channel_name TEXT,
    duration_sec INTEGER NOT NULL CHECK (duration_sec >= 0),
    thumbnail_url TEXT,
    availability TEXT NOT NULL CHECK (availability IN ('available', 'unavailable', 'private', 'excluded')),
    chapters_json TEXT,
    UNIQUE (course_id, order_index)
);

CREATE TABLE IF NOT EXISTS learning_plans (
    id TEXT PRIMARY KEY,
    course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    version INTEGER NOT NULL CHECK (version >= 1),
    segmentation_mode TEXT NOT NULL CHECK (segmentation_mode IN ('fixed_duration', 'chapter_assisted')),
    daily_minutes INTEGER NOT NULL CHECK (daily_minutes >= 1),
    start_date_local TEXT NOT NULL,
    estimated_completion_date_local TEXT NOT NULL,
    selected_weekdays_json TEXT NOT NULL,
    preferred_time_local TEXT NOT NULL,
    timezone_id TEXT NOT NULL,
    target_completion_date_local TEXT,
    is_active INTEGER NOT NULL CHECK (is_active IN (0, 1)),
    created_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS learning_sessions (
    id TEXT PRIMARY KEY,
    course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    plan_id TEXT NOT NULL REFERENCES learning_plans(id) ON DELETE CASCADE,
    session_number INTEGER NOT NULL CHECK (session_number >= 1),
    title TEXT NOT NULL,
    total_duration_sec INTEGER NOT NULL CHECK (total_duration_sec > 0),
    scheduled_date_local TEXT NOT NULL,
    scheduled_start_utc TEXT NOT NULL,
    scheduled_end_utc TEXT NOT NULL,
    timezone_id TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('upcoming', 'ready', 'in_progress', 'completed', 'missed', 'paused', 'rescheduled')),
    completed_at_utc TEXT,
    actual_elapsed_sec INTEGER NOT NULL DEFAULT 0 CHECK (actual_elapsed_sec >= 0),
    verified_coverage_sec INTEGER NOT NULL DEFAULT 0 CHECK (verified_coverage_sec >= 0),
    coverage_percent INTEGER NOT NULL DEFAULT 0 CHECK (coverage_percent >= 0 AND coverage_percent <= 100),
    assessment_status TEXT NOT NULL DEFAULT 'not_implemented' CHECK (assessment_status IN ('not_implemented', 'pending', 'passed')),
    xp_pending_event_id TEXT,
    UNIQUE (course_id, plan_id, session_number)
);

CREATE TABLE IF NOT EXISTS learning_session_segments (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES learning_sessions(id) ON DELETE CASCADE,
    course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    order_index INTEGER NOT NULL CHECK (order_index >= 0),
    source_video_id TEXT NOT NULL REFERENCES source_videos(id) ON DELETE CASCADE,
    video_id TEXT NOT NULL,
    video_title TEXT NOT NULL,
    start_sec INTEGER NOT NULL CHECK (start_sec >= 0),
    end_sec INTEGER NOT NULL,
    duration_sec INTEGER NOT NULL CHECK (duration_sec > 0),
    chapter_label TEXT,
    source_position_json TEXT NOT NULL,
    CHECK (end_sec > start_sec)
);

CREATE TABLE IF NOT EXISTS playback_checkpoints (
    session_id TEXT PRIMARY KEY REFERENCES learning_sessions(id) ON DELETE CASCADE,
    course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    segment_id TEXT NOT NULL,
    video_id TEXT NOT NULL,
    position_sec REAL NOT NULL CHECK (position_sec >= 0),
    playback_rate REAL NOT NULL CHECK (playback_rate > 0),
    furthest_reached_sec REAL NOT NULL CHECK (furthest_reached_sec >= 0),
    last_player_state INTEGER NOT NULL,
    updated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS watched_intervals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL REFERENCES learning_sessions(id) ON DELETE CASCADE,
    segment_id TEXT NOT NULL REFERENCES learning_session_segments(id) ON DELETE CASCADE,
    start_sec REAL NOT NULL CHECK (start_sec >= 0),
    end_sec REAL NOT NULL,
    recorded_at_utc TEXT NOT NULL,
    CHECK (end_sec > start_sec)
);

CREATE TABLE IF NOT EXISTS learning_completions (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL UNIQUE REFERENCES learning_sessions(id) ON DELETE CASCADE,
    course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    completed_at_utc TEXT NOT NULL,
    verified_content_sec INTEGER NOT NULL CHECK (verified_content_sec >= 0),
    actual_elapsed_sec INTEGER NOT NULL CHECK (actual_elapsed_sec >= 0),
    source_coverage_percent INTEGER NOT NULL CHECK (source_coverage_percent >= 0 AND source_coverage_percent <= 100),
    xp_pending_event_id TEXT NOT NULL,
    xp_eligible_minutes INTEGER NOT NULL CHECK (xp_eligible_minutes >= 0),
    xp_sync_state TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS course_content_refs (
    id TEXT PRIMARY KEY,
    course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    session_id TEXT REFERENCES learning_sessions(id) ON DELETE SET NULL,
    ref_type TEXT NOT NULL CHECK (ref_type IN ('user_notes', 'user_transcript', 'course_document')),
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    timestamp_sec INTEGER,
    created_at_utc TEXT NOT NULL,
    updated_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_course_date ON learning_sessions (course_id, scheduled_date_local);
CREATE INDEX IF NOT EXISTS idx_sessions_plan_state ON learning_sessions (plan_id, state);
CREATE INDEX IF NOT EXISTS idx_segments_session_order ON learning_session_segments (session_id, order_index);
CREATE INDEX IF NOT EXISTS idx_watched_session_seg ON watched_intervals (session_id, segment_id);
CREATE INDEX IF NOT EXISTS idx_refs_course ON course_content_refs (course_id, updated_at_utc);
