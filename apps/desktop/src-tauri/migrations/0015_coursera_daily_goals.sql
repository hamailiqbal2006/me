-- Preserve legacy course, curriculum and session history.
CREATE TABLE coursera_daily_goal_log (
  course_id TEXT NOT NULL REFERENCES external_courses(id) ON DELETE CASCADE,
  date_local TEXT NOT NULL,
  goal_seconds INTEGER NOT NULL CHECK(goal_seconds BETWEEN 900 AND 21600),
  reported_seconds INTEGER NOT NULL DEFAULT 0 CHECK(reported_seconds BETWEEN 0 AND 86400),
  PRIMARY KEY(course_id,date_local)
);
