-- ME. Links personal website & link library schema (additive forward-only migration v6)

CREATE TABLE IF NOT EXISTS link_categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  normalized_name TEXT NOT NULL UNIQUE,
  is_default INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS saved_links (
  id TEXT PRIMARY KEY,
  category_id TEXT NOT NULL REFERENCES link_categories(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  normalized_url TEXT NOT NULL UNIQUE,
  domain TEXT NOT NULL,
  icon_path TEXT,
  icon_mime TEXT,
  icon_source_url TEXT,
  icon_status TEXT NOT NULL DEFAULT 'pending' CHECK (
    icon_status IN ('pending', 'ready', 'fallback', 'failed')
  ),
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS link_icon_cache (
  domain TEXT PRIMARY KEY,
  icon_path TEXT NOT NULL,
  icon_mime TEXT NOT NULL,
  icon_source_url TEXT,
  fetched_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_saved_links_category ON saved_links(category_id, created_at_utc);
CREATE INDEX IF NOT EXISTS idx_saved_links_domain ON saved_links(domain);

INSERT OR IGNORE INTO link_categories (id, name, normalized_name, is_default, sort_order, created_at_utc, updated_at_utc) VALUES
  ('cat_entertainment', 'Entertainment', 'entertainment', 1, 10, '2026-12-12T00:00:00Z', '2026-12-12T00:00:00Z'),
  ('cat_work', 'Work', 'work', 1, 20, '2026-12-12T00:00:00Z', '2026-12-12T00:00:00Z'),
  ('cat_professional', 'Professional', 'professional', 1, 30, '2026-12-12T00:00:00Z', '2026-12-12T00:00:00Z'),
  ('cat_learning', 'Learning', 'learning', 1, 40, '2026-12-12T00:00:00Z', '2026-12-12T00:00:00Z'),
  ('cat_personal', 'Personal', 'personal', 1, 50, '2026-12-12T00:00:00Z', '2026-12-12T00:00:00Z');
