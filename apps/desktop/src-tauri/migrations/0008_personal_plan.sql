-- Personal time blocks in the existing encrypted ME database.
CREATE TABLE plan_blocks (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 160),
    category TEXT NOT NULL CHECK(length(category) BETWEEN 1 AND 64),
    start_sec INTEGER NOT NULL,
    end_sec INTEGER NOT NULL CHECK(end_sec > start_sec),
    completed INTEGER NOT NULL DEFAULT 0 CHECK(completed IN (0,1)),
    series_id TEXT
);
CREATE INDEX idx_plan_blocks_window ON plan_blocks(start_sec,end_sec);
