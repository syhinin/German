import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv, AppVariables } from "../types";
import { ACCENT_TO_VOICE, type ContentPackSummary, type SelfRepairItem } from "../../shared/types";
import {
  getActivePatterns,
  getRecentCards,
  getUserProfile,
} from "../lib/db-helpers";
import { buildGeminiBridgePrompt } from "../lib/prompts";
import { parseContentPackJson } from "../lib/bridge-schema";

export const bridgeRoutes = new Hono<{
  Bindings: AppEnv;
  Variables: AppVariables;
}>();

bridgeRoutes.get("/bridge/prompt", async (c) => {
  const typeParam = c.req.query("type");
  const kind: "weekly_pack" | "weekly_review" =
    typeParam === "weekly_review" ? "weekly_review" : "weekly_pack";

  const db = c.env.DB;
  const userId = c.get("userId");
  const [profile, activePatterns, recentCards] = await Promise.all([
    getUserProfile(db, userId),
    getActivePatterns(db, userId),
    getRecentCards(db, userId, 25),
  ]);

  const recentErrors: { wrongQuote: string; targetRight: string; patternCode: string }[] = [];
  if (kind === "weekly_review") {
    const { results: sessionRows } = await db
      .prepare(
        "SELECT review_items_json FROM sessions WHERE user_id = ? ORDER BY started_at DESC LIMIT 8"
      )
      .bind(userId)
      .all<{ review_items_json: string }>();

    for (const row of sessionRows) {
      try {
        const items = JSON.parse(row.review_items_json) as SelfRepairItem[];
        for (const item of items) {
          recentErrors.push({
            wrongQuote: item.wrongQuote,
            targetRight: item.targetRight,
            patternCode: item.patternCode,
          });
        }
      } catch {
        // ignore malformed history
      }
    }
  }

  const prompt = buildGeminiBridgePrompt(
    kind,
    profile,
    activePatterns,
    recentCards,
    recentErrors
  );

  return c.json({ kind, prompt });
});

const ImportBodySchema = z.object({
  rawJson: z.string().min(10).max(120000),
});

bridgeRoutes.post("/bridge/import", async (c) => {
  const parsedBody = ImportBodySchema.safeParse(await c.req.json().catch(() => null));
  if (!parsedBody.success) {
    return c.json({ error: "Встав JSON-відповідь від Gemini Pro." }, 400);
  }

  let pack;
  try {
    pack = parseContentPackJson(parsedBody.data.rawJson);
  } catch (err) {
    return c.json(
      {
        error:
          err instanceof Error
            ? `Помилка валідації JSON: ${err.message}`
            : "Не вдалося розібрати JSON-пакет.",
      },
      400
    );
  }

  const db = c.env.DB;
  const userId = c.get("userId");
  const nowIso = new Date().toISOString();
  const packId = crypto.randomUUID();
  const statements: D1PreparedStatement[] = [];

  for (const sc of pack.scenarios) {
    statements.push(
      db
        .prepare(
          `INSERT INTO scenarios
           (id, user_id, phase, day_of_week, kind, title, topic_tag, ai_role, situation_uk, situation_de, system_prompt, target_connectors_json, hints_json, source, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'gemini_bridge', ?)`
        )
        .bind(
          crypto.randomUUID(),
          userId,
          pack.phase,
          sc.day_of_week,
          sc.kind,
          sc.title,
          sc.topic_tag,
          sc.ai_role,
          sc.situation_uk,
          sc.situation_de,
          sc.system_prompt,
          JSON.stringify(sc.target_connectors),
          JSON.stringify(sc.hints),
          nowIso
        )
    );
  }

  let insertedCards = 0;
  for (const card of pack.cards) {
    const existing = await db
      .prepare("SELECT id FROM fsrs_cards WHERE user_id = ? AND LOWER(phrase_de) = LOWER(?)")
      .bind(userId, card.phrase_de.trim())
      .first<{ id: string }>();

    if (!existing) {
      insertedCards++;
      statements.push(
        db
          .prepare(
            `INSERT INTO fsrs_cards
             (id, user_id, phrase_de, article_or_pattern, translation_uk, context_sentence, register, phase, due, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            crypto.randomUUID(),
            userId,
            card.phrase_de.trim(),
            card.article_or_pattern.trim(),
            card.translation_uk.trim(),
            card.context_sentence.trim(),
            card.register,
            pack.phase,
            nowIso,
            nowIso
          )
      );
    }
  }

  for (const clip of pack.listening_clips) {
    statements.push(
      db
        .prepare(
          `INSERT INTO listening_clips
           (id, user_id, phase, accent, voice_name, title, topic_tag, transcript_clean, transcript_reduced, reductions_json, questions_json, source, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'gemini_bridge', ?)`
        )
        .bind(
          crypto.randomUUID(),
          userId,
          pack.phase,
          clip.accent,
          ACCENT_TO_VOICE[clip.accent],
          clip.title,
          clip.topic_tag,
          clip.transcript_clean,
          clip.transcript_reduced ?? clip.transcript_clean,
          JSON.stringify(clip.reductions),
          JSON.stringify(clip.questions),
          nowIso
        )
    );
  }

  for (const item of pack.interleaving_items) {
    statements.push(
      db
        .prepare(
          `INSERT INTO interleaving_items
           (id, user_id, phase, category, prompt_uk, source_sentence_de, target_structure, answer_de, accepted_variants_json, contrast_note_uk, source, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'gemini_bridge', ?)`
        )
        .bind(
          crypto.randomUUID(),
          userId,
          pack.phase,
          item.category,
          item.prompt_uk,
          item.source_sentence_de,
          item.target_structure,
          item.answer_de,
          JSON.stringify(item.accepted_variants),
          item.contrast_note_uk,
          nowIso
        )
    );
  }

  statements.push(
    db
      .prepare(
        `INSERT INTO content_packs (id, user_id, title, phase, scenarios_count, cards_count, raw_json, imported_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        packId,
        userId,
        pack.title,
        pack.phase,
        pack.scenarios.length,
        insertedCards,
        parsedBody.data.rawJson,
        nowIso
      )
  );

  await db.batch(statements);

  return c.json(
    {
      ok: true,
      pack: {
        id: packId,
        title: pack.title,
        phase: pack.phase,
        scenarios_count: pack.scenarios.length,
        cards_count: insertedCards,
        listening_clips_count: pack.listening_clips.length,
        interleaving_items_count: pack.interleaving_items.length,
        skipped_duplicate_cards: pack.cards.length - insertedCards,
        imported_at: nowIso,
      },
    },
    201
  );
});

bridgeRoutes.get("/bridge/packs", async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT id, title, phase, scenarios_count, cards_count, imported_at
     FROM content_packs
     WHERE user_id = ?
     ORDER BY imported_at DESC
     LIMIT 20`
  )
    .bind(c.get("userId"))
    .all<ContentPackSummary>();

  return c.json({ packs: results });
});
