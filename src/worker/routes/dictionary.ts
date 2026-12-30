import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv, AppVariables } from "../types";
import type { WordLookupResult } from "../../shared/types";
import { normalizeLookupWord } from "../../shared/german-tokenize";
import { getIsoDateUtc, getUserProfile } from "../lib/db-helpers";
import { AiServiceError, runLlmJson } from "../lib/ai";
import {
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

const LookupAiSchema = z.object({
  lemma_de: z.string().min(1).max(120),
  article_or_pattern: z.string().max(120).optional().default(""),
  translation_uk: z.string().min(1).max(200),
  chunk_de: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    z.string().max(160).nullable().optional()
  ),
  chunk_translation_uk: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    z.string().max(200).nullable().optional()
  ),
  register: z
    .enum(["standard", "umgangssprache", "bildungssprache"])
    .optional()
    .default("standard"),
});

interface CacheRow {
  cache_key: string;
  word_norm: string;
  lemma_de: string;
  article_or_pattern: string;
  translation_uk: string;
  chunk_de: string | null;
  chunk_translation_uk: string | null;
  register: string;
}

dictionaryRoutes.post("/dictionary/lookup", async (c) => {
  const parsed = LookupRequestSchema.safeParse(await c.req.json().catch(() => null));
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
  const cacheKey = await buildLookupCacheKey(word, sentence);
  const nowIso = new Date().toISOString();
  const todayPrefix = `${getIsoDateUtc()}T00:00:00.000Z`;

  let entry: {
    lemma_de: string;
    article_or_pattern: string;
    translation_uk: string;
    chunk_de: string | null;
    chunk_translation_uk: string | null;
    register: "standard" | "umgangssprache" | "bildungssprache";
  };
  let cached = false;

  const cachedRow = await db
    .prepare("SELECT * FROM word_lookup_cache WHERE cache_key = ?")
    .bind(cacheKey)
    .first<CacheRow>();

  if (cachedRow) {
    cached = true;
    entry = {
      lemma_de: cachedRow.lemma_de,
      article_or_pattern: cachedRow.article_or_pattern,
      translation_uk: cachedRow.translation_uk,
      chunk_de: cachedRow.chunk_de,
      chunk_translation_uk: cachedRow.chunk_translation_uk,
      register:
        cachedRow.register === "umgangssprache" ||
        cachedRow.register === "bildungssprache"
          ? cachedRow.register
          : "standard",
    };
    await db
      .prepare("UPDATE word_lookup_cache SET last_used_at = ? WHERE cache_key = ?")
      .bind(nowIso, cacheKey)
      .run()
      .catch(() => null);
  } else {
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
        { maxTokens: 300, temperature: 0.2 }
      );

      const cleanChunk =
        data.chunk_de &&
        data.chunk_de.trim().toLowerCase() !== data.lemma_de.trim().toLowerCase()
          ? data.chunk_de.trim()
          : null;

      entry = {
        lemma_de: data.lemma_de.trim(),
        article_or_pattern: data.article_or_pattern.trim(),
        translation_uk: data.translation_uk.trim(),
        chunk_de: cleanChunk,
        chunk_translation_uk: cleanChunk ? (data.chunk_translation_uk?.trim() || data.translation_uk.trim()) : null,
        register: data.register,
      };

      // Cache result for all users (with soft LRU cap)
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
           (cache_key, word_norm, lemma_de, article_or_pattern, translation_uk, chunk_de, chunk_translation_uk, register, created_at, last_used_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          cacheKey,
          wordNorm,
          entry.lemma_de,
          entry.article_or_pattern,
          entry.translation_uk,
          entry.chunk_de,
          entry.chunk_translation_uk,
          entry.register,
          nowIso,
          nowIso
        )
        .run()
        .catch(() => null);
    } catch (err) {
      if (err instanceof AiServiceError) {
        return c.json({ error: err.message }, err.status as 502 | 503);
      }
      throw err;
    }
  }

  const candidatePhrases = [entry.lemma_de.toLowerCase()];
  if (entry.chunk_de) candidatePhrases.push(entry.chunk_de.toLowerCase());

  const [existingRow, todayRow] = await Promise.all([
    entry.chunk_de
      ? db
          .prepare(
            "SELECT id FROM fsrs_cards WHERE user_id = ? AND (LOWER(phrase_de) = ? OR LOWER(phrase_de) = ?) LIMIT 1"
          )
          .bind(userId, candidatePhrases[0], candidatePhrases[1])
          .first<{ id: string }>()
      : db
          .prepare(
            "SELECT id FROM fsrs_cards WHERE user_id = ? AND LOWER(phrase_de) = ? LIMIT 1"
          )
          .bind(userId, candidatePhrases[0])
          .first<{ id: string }>(),
    db
      .prepare(
        "SELECT COUNT(*) as cnt FROM fsrs_cards WHERE user_id = ? AND created_at >= ?"
      )
      .bind(userId, todayPrefix)
      .first<{ cnt: number }>(),
  ]);

  const result: WordLookupResult = {
    word,
    sentence,
    ...entry,
    cached,
    already_in_deck: Boolean(existingRow),
    saved_today_count: todayRow?.cnt ?? 0,
  };
  return c.json(result);
});
