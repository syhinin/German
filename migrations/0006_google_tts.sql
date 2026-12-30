-- DeutschSprint: Google Cloud TTS (Chirp 3: HD) monthly usage guard & shared cache

CREATE TABLE IF NOT EXISTS tts_monthly_usage (
  month_key TEXT PRIMARY KEY,
  chars_used INTEGER NOT NULL DEFAULT 0,
  chars_limit INTEGER NOT NULL DEFAULT 900000,
  warned_80 INTEGER NOT NULL DEFAULT 0,
  warned_100 INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tts_cache (
  cache_key TEXT PRIMARY KEY,
  provider TEXT NOT NULL DEFAULT 'google',
  voice_name TEXT NOT NULL,
  speaking_rate REAL NOT NULL,
  char_count INTEGER NOT NULL,
  byte_size INTEGER NOT NULL,
  content_type TEXT NOT NULL DEFAULT 'audio/mpeg',
  data BLOB NOT NULL,
  created_at TEXT NOT NULL,
  last_used_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tts_cache_lru
  ON tts_cache (last_used_at ASC);
