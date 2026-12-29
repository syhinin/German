-- DeutschSprint Stage 2 schema (D1-Only Free Tier: audio stored compactly as BLOB <= 2 MB)

CREATE TABLE IF NOT EXISTS audio_blobs (
  id TEXT PRIMARY KEY,
  content_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  data BLOB NOT NULL,
  is_checkpoint INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS fluency_recordings (
  id TEXT PRIMARY KEY,
  session_date TEXT NOT NULL,
  topic_key TEXT NOT NULL,
  topic_title TEXT NOT NULL,
  round_number INTEGER NOT NULL,
  phase INTEGER NOT NULL,
  audio_id TEXT,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  transcript TEXT NOT NULL,
  word_count INTEGER NOT NULL DEFAULT 0,
  syllable_count INTEGER NOT NULL DEFAULT 0,
  speech_rate_spm REAL NOT NULL DEFAULT 0,
  articulation_rate_spm REAL NOT NULL DEFAULT 0,
  mean_length_run REAL NOT NULL DEFAULT 0,
  pause_count INTEGER NOT NULL DEFAULT 0,
  avg_pause_ms INTEGER NOT NULL DEFAULT 0,
  mid_clause_pause_ratio REAL NOT NULL DEFAULT 0,
  pitstop_json TEXT NOT NULL DEFAULT '{}',
  is_checkpoint INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS listening_clips (
  id TEXT PRIMARY KEY,
  phase INTEGER NOT NULL,
  accent TEXT NOT NULL,
  voice_name TEXT NOT NULL,
  title TEXT NOT NULL,
  topic_tag TEXT NOT NULL,
  transcript_clean TEXT NOT NULL,
  transcript_reduced TEXT NOT NULL,
  reductions_json TEXT NOT NULL DEFAULT '[]',
  questions_json TEXT NOT NULL DEFAULT '[]',
  source TEXT NOT NULL DEFAULT 'builtin',
  single_pass_score INTEGER,
  shadowing_runs INTEGER NOT NULL DEFAULT 0,
  last_practiced_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS daily_podcasts (
  id TEXT PRIMARY KEY,
  podcast_date TEXT NOT NULL,
  phase INTEGER NOT NULL,
  accent TEXT NOT NULL,
  title TEXT NOT NULL,
  script_de TEXT NOT NULL,
  summary_uk TEXT NOT NULL,
  featured_chunks_json TEXT NOT NULL DEFAULT '[]',
  audio_id TEXT,
  sent_to_telegram INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audio_blobs_created ON audio_blobs (created_at);
CREATE INDEX IF NOT EXISTS idx_fluency_topic_date ON fluency_recordings (topic_key, created_at);
CREATE INDEX IF NOT EXISTS idx_listening_phase ON listening_clips (phase, accent);
CREATE INDEX IF NOT EXISTS idx_podcasts_date ON daily_podcasts (podcast_date);
