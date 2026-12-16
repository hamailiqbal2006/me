CREATE TABLE coursera_browser_activity (
    event_id TEXT PRIMARY KEY NOT NULL,
    course_id TEXT NOT NULL REFERENCES external_courses(id) ON DELETE CASCADE,
    start_sec INTEGER NOT NULL,
    end_sec INTEGER NOT NULL CHECK(end_sec > start_sec AND end_sec-start_sec <= 45)
);
CREATE INDEX idx_coursera_activity_course_time ON coursera_browser_activity(course_id,start_sec,end_sec);
CREATE INDEX idx_coursera_activity_time ON coursera_browser_activity(start_sec,end_sec);
