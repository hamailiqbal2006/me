-- Persist user-defined order for saved websites (additive forward-only migration v7).

ALTER TABLE saved_links
  ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;

WITH ranked_links AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY category_id
      ORDER BY LOWER(name) ASC, created_at_utc DESC, id ASC
    ) AS position
  FROM saved_links
)
UPDATE saved_links
SET sort_order = (
  SELECT position * 10
  FROM ranked_links
  WHERE ranked_links.id = saved_links.id
);

CREATE INDEX IF NOT EXISTS idx_saved_links_category_order
  ON saved_links(category_id, sort_order, id);
