-- DeutschSprint Stage 3 schema (Interleaving Arena, Register-Flip, Writing Sprints, Goethe/telc C1 Simulator)

CREATE TABLE IF NOT EXISTS interleaving_items (
  id TEXT PRIMARY KEY,
  phase INTEGER NOT NULL,
  category TEXT NOT NULL,
  prompt_uk TEXT NOT NULL,
  source_sentence_de TEXT NOT NULL,
  target_structure TEXT NOT NULL,
  answer_de TEXT NOT NULL,
  accepted_variants_json TEXT NOT NULL DEFAULT '[]',
  contrast_note_uk TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  correct INTEGER NOT NULL DEFAULT 0,
  last_seen_at TEXT,
  source TEXT NOT NULL DEFAULT 'builtin',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS writing_submissions (
  id TEXT PRIMARY KEY,
  session_date TEXT NOT NULL,
  phase INTEGER NOT NULL,
  kind TEXT NOT NULL,
  prompt_title TEXT NOT NULL,
  prompt_text TEXT NOT NULL,
  submission_text TEXT NOT NULL,
  secondary_text TEXT,
  word_count INTEGER NOT NULL DEFAULT 0,
  nlp_metrics_json TEXT NOT NULL DEFAULT '{}',
  feedback_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS exam_simulations (
  id TEXT PRIMARY KEY,
  exam_type TEXT NOT NULL,
  module TEXT NOT NULL,
  task_title TEXT NOT NULL,
  submission_text TEXT NOT NULL,
  nlp_metrics_json TEXT NOT NULL DEFAULT '{}',
  judge1_json TEXT NOT NULL DEFAULT '{}',
  judge2_json TEXT NOT NULL DEFAULT '{}',
  judge3_json TEXT,
  score_low INTEGER NOT NULL DEFAULT 0,
  score_high INTEGER NOT NULL DEFAULT 0,
  pass_threshold INTEGER NOT NULL DEFAULT 60,
  ready_buffer_met INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_interleaving_phase_cat ON interleaving_items (phase, category);
CREATE INDEX IF NOT EXISTS idx_writing_date ON writing_submissions (session_date, kind);
CREATE INDEX IF NOT EXISTS idx_exam_created ON exam_simulations (created_at);
