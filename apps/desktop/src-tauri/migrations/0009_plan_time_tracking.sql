-- Phase 2: persist user-controlled stopwatch time for personal Plan activities.
-- Learn sessions already persist actual_elapsed_sec and verified_coverage_sec.
ALTER TABLE plan_blocks
    ADD COLUMN actual_elapsed_sec INTEGER NOT NULL DEFAULT 0
    CHECK (actual_elapsed_sec >= 0);
