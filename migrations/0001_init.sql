-- DeutschSprint Stage 1 MVP schema (Cloudflare D1 / SQLite)

CREATE TABLE IF NOT EXISTS user_profile (
  id TEXT PRIMARY KEY DEFAULT 'owner',
  phase INTEGER NOT NULL DEFAULT 0,
  target_exam TEXT NOT NULL DEFAULT 'universal',
  session_mode TEXT NOT NULL DEFAULT '20+10',
  speech_rate REAL NOT NULL DEFAULT 0.9,
  show_hints INTEGER NOT NULL DEFAULT 1,
  interests_json TEXT NOT NULL DEFAULT '["IT & Arbeit","Alltag in DACH","Reisen & Kultur"]',
  weekly_goal INTEGER NOT NULL DEFAULT 6,
  telegram_chat_id TEXT,
  tts_voice TEXT NOT NULL DEFAULT 'de-DE-KatjaNeural',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS fsrs_cards (
  id TEXT PRIMARY KEY,
  phrase_de TEXT NOT NULL,
  article_or_pattern TEXT NOT NULL DEFAULT '',
  translation_uk TEXT NOT NULL,
  context_sentence TEXT NOT NULL,
  register TEXT NOT NULL DEFAULT 'standard',
  phase INTEGER NOT NULL DEFAULT 0,
  source_session_id TEXT,
  due TEXT NOT NULL,
  stability REAL NOT NULL DEFAULT 0,
  difficulty REAL NOT NULL DEFAULT 0,
  elapsed_days INTEGER NOT NULL DEFAULT 0,
  scheduled_days INTEGER NOT NULL DEFAULT 0,
  learning_steps INTEGER NOT NULL DEFAULT 0,
  reps INTEGER NOT NULL DEFAULT 0,
  lapses INTEGER NOT NULL DEFAULT 0,
  state INTEGER NOT NULL DEFAULT 0,
  last_review TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS fsrs_review_logs (
  id TEXT PRIMARY KEY,
  card_id TEXT NOT NULL,
  rating INTEGER NOT NULL,
  spoken_transcript TEXT,
  reviewed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS fossilization_patterns (
  id TEXT PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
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
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS scenarios (
  id TEXT PRIMARY KEY,
  phase INTEGER NOT NULL,
  day_of_week INTEGER NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  topic_tag TEXT NOT NULL,
  ai_role TEXT NOT NULL,
  situation_uk TEXT NOT NULL,
  situation_de TEXT NOT NULL,
  system_prompt TEXT NOT NULL,
  target_connectors_json TEXT NOT NULL DEFAULT '[]',
  hints_json TEXT NOT NULL DEFAULT '[]',
  content_json TEXT NOT NULL DEFAULT '{}',
  source TEXT NOT NULL DEFAULT 'builtin',
  used_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  session_date TEXT NOT NULL,
  split_part TEXT NOT NULL DEFAULT 'full',
  phase INTEGER NOT NULL,
  day_of_week INTEGER NOT NULL,
  scenario_id TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  transcript_json TEXT NOT NULL DEFAULT '[]',
  review_items_json TEXT NOT NULL DEFAULT '[]',
  upgrades_json TEXT NOT NULL DEFAULT '[]',
  duration_sec INTEGER NOT NULL DEFAULT 0,
  fsrs_done INTEGER NOT NULL DEFAULT 0,
  priming_done INTEGER NOT NULL DEFAULT 0,
  dialogue_done INTEGER NOT NULL DEFAULT 0,
  repair_done INTEGER NOT NULL DEFAULT 0,
  upgrade_done INTEGER NOT NULL DEFAULT 0,
  started_at TEXT NOT NULL,
  completed_at TEXT
);

CREATE TABLE IF NOT EXISTS content_packs (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  phase INTEGER NOT NULL,
  scenarios_count INTEGER NOT NULL DEFAULT 0,
  cards_count INTEGER NOT NULL DEFAULT 0,
  raw_json TEXT NOT NULL,
  imported_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_fsrs_cards_due ON fsrs_cards (due);
CREATE INDEX IF NOT EXISTS idx_fsrs_review_logs_date ON fsrs_review_logs (reviewed_at);
CREATE INDEX IF NOT EXISTS idx_sessions_date ON sessions (session_date);
CREATE INDEX IF NOT EXISTS idx_scenarios_phase_day ON scenarios (phase, day_of_week);
