ALTER TABLE coursera_daily_goal_log ADD COLUMN manual_recorded INTEGER NOT NULL DEFAULT 0 CHECK(manual_recorded IN (0,1));
UPDATE coursera_daily_goal_log SET manual_recorded=1 WHERE reported_seconds>0;
