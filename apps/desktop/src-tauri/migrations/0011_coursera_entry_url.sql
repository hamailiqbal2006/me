-- Preserve the exact Coursera entry link (which may be a lecture deep link)
-- separately from the normalized course-home URL used for identity and deduplication.
ALTER TABLE external_courses ADD COLUMN entry_url TEXT;
