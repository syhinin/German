-- Monthly progress mirror & 15-minute consolidation checkpoint archive
CREATE TABLE IF NOT EXISTS monthly_reviews (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'owner',
  month_key TEXT NOT NULL,
  phase INTEGER NOT NULL DEFAULT 0,
  stats_json TEXT NOT NULL DEFAULT '{}',
  drill_items_json TEXT NOT NULL DEFAULT '[]',
  production_prompt_json TEXT NOT NULL DEFAULT '{}',
  production_response TEXT NOT NULL DEFAULT '',
  verdict_json TEXT NOT NULL DEFAULT '{}',
  drill_score_pct INTEGER,
  production_score_pct INTEGER,
  overall_score_pct INTEGER,
  status TEXT NOT NULL DEFAULT 'not_started',
  sent_to_telegram INTEGER NOT NULL DEFAULT 0,
  started_at TEXT,
  completed_at TEXT,
  updated_at TEXT NOT NULL,
  UNIQUE(user_id, month_key)
);

CREATE INDEX IF NOT EXISTS idx_monthly_reviews_user_month
  ON monthly_reviews(user_id, month_key DESC);
