-- DeutschSprint: Strict per-user data isolation & clean progress reset
-- Moves mutable progress off shared catalog tables (listening_clips, interleaving_items, scenarios)
-- and scopes user-imported Gemini Bridge content by user_id.

-- 1. New per-user progress tables
CREATE TABLE IF NOT EXISTS user_listening_progress (
  user_id TEXT NOT NULL,
  clip_id TEXT NOT NULL,
  single_pass_score INTEGER,
  shadowing_runs INTEGER NOT NULL DEFAULT 0,
  last_practiced_at TEXT,
  PRIMARY KEY (user_id, clip_id)
);
CREATE INDEX IF NOT EXISTS idx_user_listening_progress_user
  ON user_listening_progress (user_id);

CREATE TABLE IF NOT EXISTS user_interleaving_progress (
  user_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  correct INTEGER NOT NULL DEFAULT 0,
  last_seen_at TEXT,
  PRIMARY KEY (user_id, item_id)
);
CREATE INDEX IF NOT EXISTS idx_user_interleaving_progress_user
  ON user_interleaving_progress (user_id);

CREATE TABLE IF NOT EXISTS user_scenario_usage (
  user_id TEXT NOT NULL,
  scenario_id TEXT NOT NULL,
  used_count INTEGER NOT NULL DEFAULT 0,
  last_used_at TEXT,
  PRIMARY KEY (user_id, scenario_id)
);
CREATE INDEX IF NOT EXISTS idx_user_scenario_usage_user
  ON user_scenario_usage (user_id);

-- 2. Add user_id scoping columns for user-imported content
--    (NULL = built-in shared catalog; non-null = private to importing user)
ALTER TABLE content_packs ADD COLUMN user_id TEXT NOT NULL DEFAULT 'owner';
CREATE INDEX IF NOT EXISTS idx_content_packs_user
  ON content_packs (user_id, imported_at DESC);

ALTER TABLE scenarios ADD COLUMN user_id TEXT;
CREATE INDEX IF NOT EXISTS idx_scenarios_user_phase
  ON scenarios (user_id, phase);

ALTER TABLE listening_clips ADD COLUMN user_id TEXT;
CREATE INDEX IF NOT EXISTS idx_listening_clips_user_phase
  ON listening_clips (user_id, phase);

ALTER TABLE interleaving_items ADD COLUMN user_id TEXT;
CREATE INDEX IF NOT EXISTS idx_interleaving_items_user_phase
  ON interleaving_items (user_id, phase);

-- 3. Clean progress reset across all users (preserves user_profile, invite_tokens,
--    built-in catalogs, tts_cache, tts_monthly_usage, word_lookup_cache)
UPDATE listening_clips
SET single_pass_score = NULL, shadowing_runs = 0, last_practiced_at = NULL;

UPDATE interleaving_items
SET attempts = 0, correct = 0, last_seen_at = NULL;

UPDATE scenarios
SET used_count = 0;

DELETE FROM sessions;
DELETE FROM fsrs_review_logs;
DELETE FROM fluency_recordings;
DELETE FROM audio_blobs;
DELETE FROM daily_podcasts;
DELETE FROM writing_submissions;
DELETE FROM exam_simulations;
DELETE FROM monthly_reviews;
DELETE FROM content_packs;
DELETE FROM scenarios WHERE source != 'builtin';
DELETE FROM listening_clips WHERE source != 'builtin';
DELETE FROM interleaving_items WHERE source != 'builtin';
DELETE FROM fsrs_cards WHERE id NOT LIKE '%card-seed-%';

UPDATE fsrs_cards
SET due = created_at,
    stability = 0,
    difficulty = 0,
    elapsed_days = 0,
    scheduled_days = 0,
    learning_steps = 0,
    reps = 0,
    lapses = 0,
    state = 0,
    last_review = NULL,
    source_session_id = NULL;

UPDATE fossilization_patterns
SET occurrences_30d = 0,
    self_repairs_30d = 0,
    correct_uses_30d = 0,
    last_seen_at = NULL;
