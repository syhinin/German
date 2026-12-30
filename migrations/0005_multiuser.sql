-- DeutschSprint Multi-User & Telegram Invite-Only Schema

-- 1. Extend user_profile with role, display_name, and telegram_user_id
ALTER TABLE user_profile ADD COLUMN role TEXT NOT NULL DEFAULT 'member';
ALTER TABLE user_profile ADD COLUMN display_name TEXT NOT NULL DEFAULT 'Власник';
ALTER TABLE user_profile ADD COLUMN telegram_user_id TEXT;

UPDATE user_profile SET role = 'owner' WHERE id = 'owner';

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_profile_tg
  ON user_profile (telegram_user_id)
  WHERE telegram_user_id IS NOT NULL;

-- 2. Invite tokens for zero-friction Telegram deep-link onboarding
CREATE TABLE IF NOT EXISTS invite_tokens (
  code TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  initial_phase INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL DEFAULT 'owner',
  max_uses INTEGER NOT NULL DEFAULT 1,
  uses_count INTEGER NOT NULL DEFAULT 0,
  claimed_by_user_id TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- 3. Add user_id isolation column to all per-user tables
ALTER TABLE fsrs_cards ADD COLUMN user_id TEXT NOT NULL DEFAULT 'owner';
CREATE INDEX IF NOT EXISTS idx_fsrs_cards_user_due ON fsrs_cards (user_id, due);

ALTER TABLE fsrs_review_logs ADD COLUMN user_id TEXT NOT NULL DEFAULT 'owner';
CREATE INDEX IF NOT EXISTS idx_fsrs_logs_user_date ON fsrs_review_logs (user_id, reviewed_at);

ALTER TABLE sessions ADD COLUMN user_id TEXT NOT NULL DEFAULT 'owner';
CREATE INDEX IF NOT EXISTS idx_sessions_user_date ON sessions (user_id, session_date);

ALTER TABLE fluency_recordings ADD COLUMN user_id TEXT NOT NULL DEFAULT 'owner';
CREATE INDEX IF NOT EXISTS idx_fluency_user_topic ON fluency_recordings (user_id, topic_key, created_at);

ALTER TABLE audio_blobs ADD COLUMN user_id TEXT NOT NULL DEFAULT 'owner';
CREATE INDEX IF NOT EXISTS idx_audio_blobs_user ON audio_blobs (user_id, created_at);

ALTER TABLE daily_podcasts ADD COLUMN user_id TEXT NOT NULL DEFAULT 'owner';
CREATE INDEX IF NOT EXISTS idx_podcasts_user_date ON daily_podcasts (user_id, created_at);

ALTER TABLE writing_submissions ADD COLUMN user_id TEXT NOT NULL DEFAULT 'owner';
CREATE INDEX IF NOT EXISTS idx_writing_user_date ON writing_submissions (user_id, created_at);

ALTER TABLE exam_simulations ADD COLUMN user_id TEXT NOT NULL DEFAULT 'owner';
CREATE INDEX IF NOT EXISTS idx_exam_user_created ON exam_simulations (user_id, created_at);

-- 4. Recreate fossilization_patterns with UNIQUE(user_id, code) instead of global UNIQUE(code)
CREATE TABLE IF NOT EXISTS fossilization_patterns_v2 (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'owner',
  code TEXT NOT NULL,
  title_uk TEXT NOT NULL,
  title_de TEXT NOT NULL,
  category TEXT NOT NULL,
  priority_rank INTEGER,
  status TEXT NOT NULL DEFAULT 'active',
  occurrences_30d INTEGER NOT NULL DEFAULT 0,
  self_repairs_30d INTEGER NOT NULL DEFAULT 0,
  correct_uses_30d INTEGER NOT NULL DEFAULT 0,
  example_wrong TEXT NOT NULL,
  example_right TEXT NOT NULL,
  last_seen_at TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(user_id, code)
);

INSERT INTO fossilization_patterns_v2 (
  id, user_id, code, title_uk, title_de, category, priority_rank, status,
  occurrences_30d, self_repairs_30d, correct_uses_30d,
  example_wrong, example_right, last_seen_at, created_at
)
SELECT
  id, 'owner', code, title_uk, title_de, category, priority_rank, status,
  occurrences_30d, self_repairs_30d, correct_uses_30d,
  example_wrong, example_right, last_seen_at, created_at
FROM fossilization_patterns;

DROP TABLE fossilization_patterns;
ALTER TABLE fossilization_patterns_v2 RENAME TO fossilization_patterns;

CREATE INDEX IF NOT EXISTS idx_fossilization_user_status
  ON fossilization_patterns (user_id, status);
