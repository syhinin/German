import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv, AppVariables } from "../types";
import type {
  LexiconEntry,
  LexiconPayload,
  WordLookupResult,
} from "../../shared/types";
import {
  normalizeLookupWord,
  tokenizeGermanText,
} from "../../shared/german-tokenize";
import {
  detectSeparableVerbInSentence,
  lookupInLexiconMap,
} from "../../shared/german-separable";
import { decomposeGermanCompound } from "../../shared/german-compounds";
import { LEXICON_VERSION } from "../lib/lexicon-seed";
import { getIsoDateUtc, getUserProfile } from "../lib/db-helpers";
import { AiServiceError, runLlmJson } from "../lib/ai";
import {
  buildBatchDictionaryPrompt,
  buildDictionaryLookupPrompt,
  buildLookupCacheKey,
  MAX_LOOKUP_CACHE_ROWS,
} from "../lib/dictionary";

export const dictionaryRoutes = new Hono<{
  Bindings: AppEnv;
  Variables: AppVariables;
}>();

const LookupRequestSchema = z.object({
  word: z.string().min(1).max(80),
  sentence: z.string().min(1).max(600),
});

const PrefetchRequestSchema = z.object({
  text: z.string().min(1).max(3500),
});

const nullableStr = (max: number) =>
  z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    z.string().max(max).nullable().optional()
  );

const LookupAiSchema = z.object({
  lemma_de: z.string().min(1).max(120),
  article_or_pattern: z.string().max(120).optional().default(""),
  translation_uk: z.string().min(1).max(200),
  chunk_de: nullableStr(160),
  chunk_translation_uk: nullableStr(200),
  grammar_note_uk: nullableStr(320),
  register: z
    .enum(["standard", "umgangssprache", "bildungssprache"])
    .optional()
    .default("standard"),
});

const BatchLookupAiSchema = z.object({
  items: z.array(
    LookupAiSchema.extend({
      word: z.string().min(1).max(80),
    })
  ),
});

interface CacheRow {
  cache_key: string;
  word_norm: string;
  lemma_de: string;
  article_or_pattern: string;
  translation_uk: string;
  chunk_de: string | null;
  chunk_translation_uk: string | null;
  grammar_note_uk?: string | null;
  split_parts_json?: string | null;
  register: string;
}

interface RawLexiconRow {
  word_norm: string;
  lemma_de: string;
  article_or_pattern: string;
  translation_uk: string;
  chunk_de: string | null;
  chunk_translation_uk: string | null;
  grammar_note_uk: string | null;
  register: string;
  is_separable: number;
}

function normalizeRegister(
  val: string
): "standard" | "umgangssprache" | "bildungssprache" {
  return val === "umgangssprache" || val === "bildungssprache"
    ? val
    : "standard";
}

function parseSplitParts(raw?: string | null): [string, string] | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (
      Array.isArray(parsed) &&
      parsed.length === 2 &&
      typeof parsed[0] === "string" &&
      typeof parsed[1] === "string"
    ) {
      return [parsed[0], parsed[1]];
    }
  } catch {
    // ignore malformed json
  }
  return null;
}

function mapLexiconRow(row: RawLexiconRow): LexiconEntry {
  return {
    word_norm: row.word_norm,
    lemma_de: row.lemma_de,
    article_or_pattern: row.article_or_pattern,
    translation_uk: row.translation_uk,
    chunk_de: row.chunk_de,
    chunk_translation_uk: row.chunk_translation_uk,
    grammar_note_uk: row.grammar_note_uk,
    register: normalizeRegister(row.register),
    is_separable: Boolean(row.is_separable),
  };
}

function normSentenceKey(sentence: string): string {
  return sentence.trim().replace(/\s+/g, " ").toLowerCase();
}

async function loadAllLexiconMap(db: D1Database): Promise<Map<string, LexiconEntry>> {
  const { results } = await db
    .prepare("SELECT * FROM german_lexicon")
    .all<RawLexiconRow>();
  const map = new Map<string, LexiconEntry>();
  for (const row of results) {
    map.set(row.word_norm, mapLexiconRow(row));
  }
  return map;
}

async function trimAndInsertCache(
  db: D1Database,
  row: {
    cacheKey: string;
    wordNorm: string;
    lemma_de: string;
    article_or_pattern: string;
    translation_uk: string;
    chunk_de: string | null;
    chunk_translation_uk: string | null;
    grammar_note_uk: string | null;
    split_parts: [string, string] | null;
    register: "standard" | "umgangssprache" | "bildungssprache";
  }
): Promise<void> {
  const nowIso = new Date().toISOString();
  const countRow = await db
    .prepare("SELECT COUNT(*) as cnt FROM word_lookup_cache")
    .first<{ cnt: number }>();
  if ((countRow?.cnt ?? 0) >= MAX_LOOKUP_CACHE_ROWS) {
    await db
      .prepare(
        `DELETE FROM word_lookup_cache
         WHERE cache_key IN (
           SELECT cache_key FROM word_lookup_cache ORDER BY last_used_at ASC LIMIT 250
         )`
      )
      .run()
      .catch(() => null);
  }

  await db
    .prepare(
      `INSERT OR REPLACE INTO word_lookup_cache
       (cache_key, word_norm, lemma_de, article_or_pattern, translation_uk, chunk_de, chunk_translation_uk, grammar_note_uk, split_parts_json, register, created_at, last_used_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      row.cacheKey,
      row.wordNorm,
      row.lemma_de,
      row.article_or_pattern,
      row.translation_uk,
      row.chunk_de,
      row.chunk_translation_uk,
      row.grammar_note_uk,
      row.split_parts ? JSON.stringify(row.split_parts) : null,
      row.register,
      nowIso,
      nowIso
    )
    .run()
    .catch(() => null);
}

async function getUserDeckMeta(
  db: D1Database,
  userId: string,
  lemmaDe: string,
  chunkDe: string | null
): Promise<{ already_in_deck: boolean; saved_today_count: number }> {
  const todayPrefix = `${getIsoDateUtc()}T00:00:00.000Z`;
  const [existingRow, todayRow] = await Promise.all([
    chunkDe
      ? db
          .prepare(
            "SELECT id FROM fsrs_cards WHERE user_id = ? AND (LOWER(phrase_de) = ? OR LOWER(phrase_de) = ?) LIMIT 1"
          )
          .bind(userId, lemmaDe.toLowerCase(), chunkDe.toLowerCase())
          .first<{ id: string }>()
      : db
          .prepare(
            "SELECT id FROM fsrs_cards WHERE user_id = ? AND LOWER(phrase_de) = ? LIMIT 1"
          )
          .bind(userId, lemmaDe.toLowerCase())
          .first<{ id: string }>(),
    db
      .prepare(
        "SELECT COUNT(*) as cnt FROM fsrs_cards WHERE user_id = ? AND created_at >= ?"
      )
      .bind(userId, todayPrefix)
      .first<{ cnt: number }>(),
  ]);

  return {
    already_in_deck: Boolean(existingRow),
    saved_today_count: todayRow?.cnt ?? 0,
  };
}

// 1) Preload core D1 German-Ukrainian lexicon + user's deck phrases once on boot
dictionaryRoutes.get("/dictionary/lexicon", async (c) => {
  const db = c.env.DB;
  const userId = c.get("userId");
  const todayPrefix = `${getIsoDateUtc()}T00:00:00.000Z`;

  const [{ results: lexRows }, { results: cardRows }, todayRow] =
    await Promise.all([
      db.prepare("SELECT * FROM german_lexicon").all<RawLexiconRow>(),
      db
        .prepare("SELECT LOWER(phrase_de) as p FROM fsrs_cards WHERE user_id = ?")
        .bind(userId)
        .all<{ p: string }>(),
      db
        .prepare(
          "SELECT COUNT(*) as cnt FROM fsrs_cards WHERE user_id = ? AND created_at >= ?"
        )
        .bind(userId, todayPrefix)
        .first<{ cnt: number }>(),
    ]);

  const entries: Record<string, LexiconEntry> = {};
  for (const row of lexRows) {
    entries[row.word_norm] = mapLexiconRow(row);
  }

  const payload: LexiconPayload = {
    version: LEXICON_VERSION,
    entries,
    deckPhrases: cardRows.map((r) => r.p),
    savedTodayCount: todayRow?.cnt ?? 0,
  };
  return c.json(payload);
});

// 2) Background prefetch for dynamic AI texts (resolves D1 cache + lexicon + 1 batched AI call)
dictionaryRoutes.post("/dictionary/prefetch", async (c) => {
  const parsed = PrefetchRequestSchema.safeParse(
    await c.req.json().catch(() => null)
  );
  if (!parsed.success) {
    return c.json({ entries: {} });
  }

  const db = c.env.DB;
  const userId = c.get("userId");
  const tokens = tokenizeGermanText(parsed.data.text);

  // Dedupe (wordNorm, normSentence) pairs
  const uniquePairs = new Map<
    string,
    { word: string; wordNorm: string; sentence: string; normSentence: string }
  >();
  for (const tok of tokens) {
    if (!tok.isWord) continue;
    const wordNorm = normalizeLookupWord(tok.text);
    if (!wordNorm || wordNorm.length < 2) continue;
    const ns = normSentenceKey(tok.sentence);
    const key = `${wordNorm}||${ns}`;
    if (!uniquePairs.has(key)) {
      uniquePairs.set(key, {
        word: tok.text,
        wordNorm,
        sentence: tok.sentence,
        normSentence: ns,
      });
    }
  }

  const entries: Record<
    string,
    Omit<WordLookupResult, "already_in_deck" | "saved_today_count">
  > = {};
  const unresolved: Array<{
    mapKey: string;
    cacheKey: string;
    word: string;
    wordNorm: string;
    sentence: string;
  }> = [];

  const lexiconMap = await loadAllLexiconMap(db);
  const candidateKeys: Array<{
    mapKey: string;
    cacheKey: string;
    word: string;
    wordNorm: string;
    sentence: string;
  }> = [];

  for (const [mapKey, pair] of uniquePairs.entries()) {
    const sep = detectSeparableVerbInSentence(pair.word, pair.sentence);
    if (sep) {
      const lexInf = lexiconMap.get(sep.infinitive);
      entries[mapKey] = {
        word: pair.word,
        sentence: pair.sentence,
        lemma_de: sep.infinitive,
        article_or_pattern: sep.article_or_pattern,
        translation_uk: sep.translation_uk,
        chunk_de: sep.chunk_de ?? lexInf?.chunk_de ?? null,
        chunk_translation_uk:
          sep.chunk_translation_uk ?? lexInf?.chunk_translation_uk ?? null,
        grammar_note_uk: sep.grammar_note_uk,
        split_parts: sep.splitParts,
        register: sep.register,
        cached: true,
      };
      continue;
    }

    const lexHit = lookupInLexiconMap(pair.wordNorm, lexiconMap);
    if (lexHit) {
      entries[mapKey] = {
        word: pair.word,
        sentence: pair.sentence,
        lemma_de: lexHit.lemma_de,
        article_or_pattern: lexHit.article_or_pattern,
        translation_uk: lexHit.translation_uk,
        chunk_de: lexHit.chunk_de,
        chunk_translation_uk: lexHit.chunk_translation_uk,
        grammar_note_uk: lexHit.grammar_note_uk,
        split_parts: null,
        register: lexHit.register,
        cached: true,
      };
      continue;
    }

    const compoundHit = decomposeGermanCompound(pair.word, lexiconMap);
    if (compoundHit) {
      entries[mapKey] = {
        word: pair.word,
        sentence: pair.sentence,
        lemma_de: compoundHit.lemma_de,
        article_or_pattern: compoundHit.article_or_pattern,
        translation_uk: compoundHit.translation_uk,
        chunk_de: compoundHit.chunk_de,
        chunk_translation_uk: compoundHit.chunk_translation_uk,
        grammar_note_uk: compoundHit.grammar_note_uk,
        split_parts: null,
        register: compoundHit.register,
        cached: true,
      };
      continue;
    }

    const cacheKey = await buildLookupCacheKey(pair.word, pair.sentence);
    candidateKeys.push({
      mapKey,
      cacheKey,
      word: pair.word,
      wordNorm: pair.wordNorm,
      sentence: pair.sentence,
    });
  }

  // Batch lookup in word_lookup_cache for remaining words
  if (candidateKeys.length > 0) {
    const cacheMap = new Map<string, CacheRow>();
    const CHUNK = 40;
    for (let i = 0; i < candidateKeys.length; i += CHUNK) {
      const slice = candidateKeys.slice(i, i + CHUNK);
      const placeholders = slice.map(() => "?").join(",");
      const { results } = await db
        .prepare(
          `SELECT * FROM word_lookup_cache WHERE cache_key IN (${placeholders})`
        )
        .bind(...slice.map((s) => s.cacheKey))
        .all<CacheRow>();
      for (const row of results) {
        cacheMap.set(row.cache_key, row);
      }
    }

    for (const item of candidateKeys) {
      const hit = cacheMap.get(item.cacheKey);
      if (hit) {
        entries[item.mapKey] = {
          word: item.word,
          sentence: item.sentence,
          lemma_de: hit.lemma_de,
          article_or_pattern: hit.article_or_pattern,
          translation_uk: hit.translation_uk,
          chunk_de: hit.chunk_de,
          chunk_translation_uk: hit.chunk_translation_uk,
          grammar_note_uk: hit.grammar_note_uk ?? null,
          split_parts: parseSplitParts(hit.split_parts_json),
          register: normalizeRegister(hit.register),
          cached: true,
        };
      } else {
        unresolved.push(item);
      }
    }
  }

  // Single batched fast 8B AI call for up to 12 unseen words
  const toTranslate = unresolved.slice(0, 12);
  if (toTranslate.length > 0 && c.env.AI) {
    try {
      const profile = await getUserProfile(db, userId);
      const { data } = await runLlmJson(
        c.env,
        [
          {
            role: "system",
            content:
              "You are a precise German-Ukrainian contextual dictionary. Return strictly valid JSON only.",
          },
          {
            role: "user",
            content: buildBatchDictionaryPrompt(
              toTranslate.map((t) => ({ word: t.word, sentence: t.sentence })),
              profile.phase
            ),
          },
        ],
        BatchLookupAiSchema,
        { maxTokens: 1100, temperature: 0.2, fast: true }
      );

      const byNorm = new Map<string, (typeof data.items)[number]>();
      for (const aiItem of data.items) {
        byNorm.set(normalizeLookupWord(aiItem.word), aiItem);
      }

      for (const target of toTranslate) {
        const ai = byNorm.get(target.wordNorm);
        if (!ai) continue;

        const cleanChunk =
          ai.chunk_de &&
          ai.chunk_de.trim().toLowerCase() !== ai.lemma_de.trim().toLowerCase()
            ? ai.chunk_de.trim()
            : null;
        const entry: Omit<
          WordLookupResult,
          "already_in_deck" | "saved_today_count"
        > = {
          word: target.word,
          sentence: target.sentence,
          lemma_de: ai.lemma_de.trim(),
          article_or_pattern: ai.article_or_pattern.trim(),
          translation_uk: ai.translation_uk.trim(),
          chunk_de: cleanChunk,
          chunk_translation_uk: cleanChunk
            ? ai.chunk_translation_uk?.trim() || ai.translation_uk.trim()
            : null,
          grammar_note_uk: ai.grammar_note_uk?.trim() || null,
          split_parts: null,
          register: ai.register,
          cached: false,
        };

        entries[target.mapKey] = entry;
        await trimAndInsertCache(db, {
          cacheKey: target.cacheKey,
          wordNorm: target.wordNorm,
          lemma_de: entry.lemma_de,
          article_or_pattern: entry.article_or_pattern,
          translation_uk: entry.translation_uk,
          chunk_de: entry.chunk_de,
          chunk_translation_uk: entry.chunk_translation_uk,
          grammar_note_uk: entry.grammar_note_uk ?? null,
          split_parts: null,
          register: entry.register,
        });
      }
    } catch {
      // Non-blocking prefetch: silently return resolved D1 entries
    }
  }

  return c.json({ entries });
});

// 3) On-demand single-word lookup (separable verb -> cache -> D1 lexicon -> AI fallback)
dictionaryRoutes.post("/dictionary/lookup", async (c) => {
  const parsed = LookupRequestSchema.safeParse(
    await c.req.json().catch(() => null)
  );
  if (!parsed.success) {
    return c.json({ error: "Обери коректне німецьке слово." }, 400);
  }

  const word = parsed.data.word.trim();
  const sentence = parsed.data.sentence.trim();
  const wordNorm = normalizeLookupWord(word);
  if (!wordNorm || wordNorm.length < 2) {
    return c.json({ error: "Обери німецьке слово (від 2 літер)." }, 400);
  }

  const db = c.env.DB;
  const userId = c.get("userId");
  const nowIso = new Date().toISOString();

  // Step 1: Detect German separable verb (e.g. "fangen ... an" / "an" -> "anfangen")
  const sepMatch = detectSeparableVerbInSentence(word, sentence);
  const effectiveWord = sepMatch ? sepMatch.infinitive : word;
  const effectiveNorm = sepMatch ? sepMatch.infinitive : wordNorm;
  const cacheKey = await buildLookupCacheKey(effectiveWord, sentence);

  // Step 2: Check shared D1 word_lookup_cache
  const cachedRow = await db
    .prepare("SELECT * FROM word_lookup_cache WHERE cache_key = ?")
    .bind(cacheKey)
    .first<CacheRow>();

  if (cachedRow) {
    await db
      .prepare("UPDATE word_lookup_cache SET last_used_at = ? WHERE cache_key = ?")
      .bind(nowIso, cacheKey)
      .run()
      .catch(() => null);

    const chunkDe = cachedRow.chunk_de ?? sepMatch?.chunk_de ?? null;
    const result: WordLookupResult = {
      word,
      sentence,
      lemma_de: cachedRow.lemma_de,
      article_or_pattern: cachedRow.article_or_pattern,
      translation_uk: cachedRow.translation_uk,
      chunk_de: chunkDe,
      chunk_translation_uk:
        cachedRow.chunk_translation_uk ?? sepMatch?.chunk_translation_uk ?? null,
      grammar_note_uk:
        cachedRow.grammar_note_uk ?? sepMatch?.grammar_note_uk ?? null,
      split_parts:
        parseSplitParts(cachedRow.split_parts_json) ?? sepMatch?.splitParts ?? null,
      register: normalizeRegister(cachedRow.register),
      cached: true,
      ...(await getUserDeckMeta(db, userId, cachedRow.lemma_de, chunkDe)),
    };
    return c.json(result);
  }

  // Step 3: If separable verb matched, return immediately from deterministic spec + lexicon (0 AI calls)
  if (sepMatch) {
    const lexInf = await db
      .prepare("SELECT * FROM german_lexicon WHERE word_norm = ?")
      .bind(sepMatch.infinitive)
      .first<RawLexiconRow>();
    const chunkDe = sepMatch.chunk_de ?? lexInf?.chunk_de ?? null;
    const result: WordLookupResult = {
      word,
      sentence,
      lemma_de: sepMatch.infinitive,
      article_or_pattern: sepMatch.article_or_pattern,
      translation_uk: sepMatch.translation_uk,
      chunk_de: chunkDe,
      chunk_translation_uk:
        sepMatch.chunk_translation_uk ?? lexInf?.chunk_translation_uk ?? null,
      grammar_note_uk: sepMatch.grammar_note_uk,
      split_parts: sepMatch.splitParts,
      register: sepMatch.register,
      cached: true,
      ...(await getUserDeckMeta(db, userId, sepMatch.infinitive, chunkDe)),
    };
    return c.json(result);
  }

  // Step 4: Check curated D1 german_lexicon (exact + conservative suffix fallback)
  const lexiconMap = await loadAllLexiconMap(db);
  const lexHit = lookupInLexiconMap(wordNorm, lexiconMap);
  if (lexHit) {
    const result: WordLookupResult = {
      word,
      sentence,
      lemma_de: lexHit.lemma_de,
      article_or_pattern: lexHit.article_or_pattern,
      translation_uk: lexHit.translation_uk,
      chunk_de: lexHit.chunk_de,
      chunk_translation_uk: lexHit.chunk_translation_uk,
      grammar_note_uk: lexHit.grammar_note_uk,
      split_parts: null,
      register: lexHit.register,
      cached: true,
      ...(await getUserDeckMeta(db, userId, lexHit.lemma_de, lexHit.chunk_de)),
    };
    return c.json(result);
  }

  // Step 5: Fallback to fast 8B Workers AI for rare/unseen contextual words and cache globally in D1
  const profile = await getUserProfile(db, userId);
  try {
    const { data } = await runLlmJson(
      c.env,
      [
        {
          role: "system",
          content:
            "You are a precise German-Ukrainian contextual dictionary. Return strictly valid JSON only.",
        },
        {
          role: "user",
          content: buildDictionaryLookupPrompt(word, sentence, profile.phase),
        },
      ],
      LookupAiSchema,
      { maxTokens: 350, temperature: 0.2, fast: true }
    );

    const cleanChunk =
      data.chunk_de &&
      data.chunk_de.trim().toLowerCase() !== data.lemma_de.trim().toLowerCase()
        ? data.chunk_de.trim()
        : null;

    const entry = {
      lemma_de: data.lemma_de.trim(),
      article_or_pattern: data.article_or_pattern.trim(),
      translation_uk: data.translation_uk.trim(),
      chunk_de: cleanChunk,
      chunk_translation_uk: cleanChunk
        ? data.chunk_translation_uk?.trim() || data.translation_uk.trim()
        : null,
      grammar_note_uk: data.grammar_note_uk?.trim() || null,
      split_parts: null as [string, string] | null,
      register: data.register,
    };

    await trimAndInsertCache(db, {
      cacheKey,
      wordNorm: effectiveNorm,
      ...entry,
    });

    const result: WordLookupResult = {
      word,
      sentence,
      ...entry,
      cached: false,
      ...(await getUserDeckMeta(db, userId, entry.lemma_de, entry.chunk_de)),
    };
    return c.json(result);
  } catch (err) {
    // Graceful fallback: if AI fails/unbound, return deterministic German compound decomposition if matched
    const compoundFallback = decomposeGermanCompound(word, lexiconMap);
    if (compoundFallback) {
      const result: WordLookupResult = {
        word,
        sentence,
        lemma_de: compoundFallback.lemma_de,
        article_or_pattern: compoundFallback.article_or_pattern,
        translation_uk: compoundFallback.translation_uk,
        chunk_de: compoundFallback.chunk_de,
        chunk_translation_uk: compoundFallback.chunk_translation_uk,
        grammar_note_uk: compoundFallback.grammar_note_uk,
        split_parts: null,
        register: compoundFallback.register,
        cached: true,
        ...(await getUserDeckMeta(db, userId, compoundFallback.lemma_de, null)),
      };
      return c.json(result);
    }
    if (err instanceof AiServiceError) {
      return c.json({ error: err.message }, err.status as 502 | 503);
    }
    throw err;
  }
});
