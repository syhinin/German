-- DeutschSprint: Instant tap-to-translate D1 lexicon + grammar notes & separable verb highlights

ALTER TABLE word_lookup_cache ADD COLUMN grammar_note_uk TEXT;
ALTER TABLE word_lookup_cache ADD COLUMN split_parts_json TEXT;

CREATE TABLE IF NOT EXISTS german_lexicon (
  word_norm TEXT PRIMARY KEY,
  lemma_de TEXT NOT NULL,
  article_or_pattern TEXT NOT NULL DEFAULT '',
  translation_uk TEXT NOT NULL,
  chunk_de TEXT,
  chunk_translation_uk TEXT,
  grammar_note_uk TEXT,
  register TEXT NOT NULL DEFAULT 'standard',
  is_separable INTEGER NOT NULL DEFAULT 0
);
