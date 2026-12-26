-- Separate manually tracked external courses from verified video coverage.
CREATE TABLE coursera_courses (
  slug TEXT PRIMARY KEY,
  title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 160),
  course_url TEXT NOT NULL UNIQUE
);
CREATE TABLE coursera_blocks (
  id INTEGER PRIMARY KEY,
  course_slug TEXT NOT NULL REFERENCES coursera_courses(slug) ON DELETE RESTRICT,
  title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 160),
  lesson_url TEXT NOT NULL,
  start_sec INTEGER NOT NULL CHECK (start_sec BETWEEN 0 AND 4102444800),
  minutes INTEGER NOT NULL CHECK (minutes BETWEEN 30 AND 240),
  completed_at_sec INTEGER CHECK (completed_at_sec IS NULL OR completed_at_sec >= start_sec)
);
CREATE INDEX idx_coursera_blocks_start ON coursera_blocks(start_sec);
CREATE INDEX idx_coursera_blocks_course ON coursera_blocks(course_slug);
