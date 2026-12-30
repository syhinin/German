-- Shared contextual German word lookup cache (zero redundant AI calls across users)
CREATE TABLE IF NOT EXISTS word_lookup_cache (
  cache_key TEXT PRIMARY KEY,
  word_norm TEXT NOT NULL,
  lemma_de TEXT NOT NULL,
  article_or_pattern TEXT NOT NULL DEFAULT '',
  translation_uk TEXT NOT NULL,
  chunk_de TEXT,
  chunk_translation_uk TEXT,
  register TEXT NOT NULL DEFAULT 'standard',
  created_at TEXT NOT NULL,
  last_used_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_word_lookup_last_used
  ON word_lookup_cache(last_used_at ASC);
