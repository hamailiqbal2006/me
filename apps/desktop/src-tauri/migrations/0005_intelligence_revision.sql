-- Derived tutor practice only; no changes to graded exam, coverage or XP records.
CREATE TABLE IF NOT EXISTS tutor_revision (
 session_id TEXT PRIMARY KEY REFERENCES learning_sessions(id) ON DELETE CASCADE,
 state_json TEXT NOT NULL CHECK(length(state_json) <= 131072),
 updated_at_utc TEXT NOT NULL
);
