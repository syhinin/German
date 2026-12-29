import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv, AppVariables } from "../types";
import type { FsrsCard, FsrsDueCard } from "../../shared/types";
import { getIntervalPreviews, scheduleReview } from "../lib/fsrs";
import { getIsoDateUtc, getOwnerProfile } from "../lib/db-helpers";

export const fsrsRoutes = new Hono<{
  Bindings: AppEnv;
  Variables: AppVariables;
}>();

fsrsRoutes.get("/fsrs/due", async (c) => {
  const db = c.env.DB;
  const now = new Date();
  const nowIso = now.toISOString();
  const todayDate = getIsoDateUtc(now);

  const [{ results: dueRows }, totalRow, dueCountRow, reviewedRow] = await Promise.all([
    db
      .prepare(
        `SELECT * FROM fsrs_cards
         WHERE due <= ?
         ORDER BY due ASC
         LIMIT 35`
      )
      .bind(nowIso)
      .all<FsrsCard>(),
    db.prepare("SELECT COUNT(*) as cnt FROM fsrs_cards").first<{ cnt: number }>(),
    db
      .prepare("SELECT COUNT(*) as cnt FROM fsrs_cards WHERE due <= ?")
      .bind(nowIso)
      .first<{ cnt: number }>(),
    db
      .prepare("SELECT COUNT(*) as cnt FROM fsrs_review_logs WHERE reviewed_at >= ?")
      .bind(`${todayDate}T00:00:00.000Z`)
      .first<{ cnt: number }>(),
  ]);

  const cards: FsrsDueCard[] = dueRows.map((row) => ({
    ...row,
    previews: getIntervalPreviews(row, now),
  }));

  return c.json({
    cards,
    stats: {
      totalCards: totalRow?.cnt ?? 0,
      dueCount: dueCountRow?.cnt ?? 0,
      reviewedToday: reviewedRow?.cnt ?? 0,
    },
  });
});

fsrsRoutes.get("/fsrs/cards", async (c) => {
  const search = (c.req.query("q") ?? "").trim().toLowerCase();
  const { results } = await c.env.DB.prepare(
    "SELECT * FROM fsrs_cards ORDER BY due ASC LIMIT 300"
  ).all<FsrsCard>();

  const filtered = search
    ? results.filter(
        (card) =>
          card.phrase_de.toLowerCase().includes(search) ||
          card.translation_uk.toLowerCase().includes(search) ||
          card.context_sentence.toLowerCase().includes(search)
      )
    : results;

  return c.json({ cards: filtered });
});

const CreateCardSchema = z.object({
  phrase_de: z.string().min(2).max(160),
  article_or_pattern: z.string().max(120).optional().default(""),
  translation_uk: z.string().min(1).max(200),
  context_sentence: z.string().min(3).max(320),
  register: z
    .enum(["standard", "umgangssprache", "bildungssprache"])
    .optional()
    .default("standard"),
});

fsrsRoutes.post("/fsrs/cards", async (c) => {
  const parsed = CreateCardSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "Заповни фразу німецькою, переклад і приклад." }, 400);
  }

  const profile = await getOwnerProfile(c.env.DB);
  const nowIso = new Date().toISOString();
  const id = crypto.randomUUID();

  await c.env.DB.prepare(
    `INSERT INTO fsrs_cards
     (id, phrase_de, article_or_pattern, translation_uk, context_sentence, register, phase, due, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      id,
      parsed.data.phrase_de.trim(),
      parsed.data.article_or_pattern.trim(),
      parsed.data.translation_uk.trim(),
      parsed.data.context_sentence.trim(),
      parsed.data.register,
      profile.phase,
      nowIso,
      nowIso
    )
    .run();

  const card = await c.env.DB.prepare("SELECT * FROM fsrs_cards WHERE id = ?")
    .bind(id)
    .first<FsrsCard>();

  return c.json({ card }, 201);
});

fsrsRoutes.delete("/fsrs/cards/:id", async (c) => {
  const id = c.req.param("id");
  await c.env.DB.prepare("DELETE FROM fsrs_cards WHERE id = ?").bind(id).run();
  await c.env.DB.prepare("DELETE FROM fsrs_review_logs WHERE card_id = ?").bind(id).run();
  return c.json({ ok: true });
});

const ReviewSchema = z.object({
  cardId: z.string().min(1),
  rating: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  spokenTranscript: z.string().max(400).optional(),
});

fsrsRoutes.post("/fsrs/review", async (c) => {
  const parsed = ReviewSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "Некоректна оцінка повторення." }, 400);
  }

  const db = c.env.DB;
  const card = await db
    .prepare("SELECT * FROM fsrs_cards WHERE id = ?")
    .bind(parsed.data.cardId)
    .first<FsrsCard>();

  if (!card) {
    return c.json({ error: "Картку не знайдено." }, 404);
  }

  const now = new Date();
  const { update, nextIntervalText } = scheduleReview(card, parsed.data.rating, now);

  await db.batch([
    db
      .prepare(
        `UPDATE fsrs_cards
         SET due = ?, stability = ?, difficulty = ?, elapsed_days = ?, scheduled_days = ?,
             learning_steps = ?, reps = ?, lapses = ?, state = ?, last_review = ?
         WHERE id = ?`
      )
      .bind(
        update.due,
        update.stability,
        update.difficulty,
        update.elapsed_days,
        update.scheduled_days,
        update.learning_steps,
        update.reps,
        update.lapses,
        update.state,
        update.last_review,
        card.id
      ),
    db
      .prepare(
        `INSERT INTO fsrs_review_logs (id, card_id, rating, spoken_transcript, reviewed_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .bind(
        crypto.randomUUID(),
        card.id,
        parsed.data.rating,
        parsed.data.spokenTranscript ?? null,
        now.toISOString()
      ),
  ]);

  // Mark today's session fsrs_done once >= 5 cards reviewed or due queue cleared
  const todayDate = getIsoDateUtc(now);
  const [reviewedToday, remainingDue] = await Promise.all([
    db
      .prepare("SELECT COUNT(*) as cnt FROM fsrs_review_logs WHERE reviewed_at >= ?")
      .bind(`${todayDate}T00:00:00.000Z`)
      .first<{ cnt: number }>(),
    db
      .prepare("SELECT COUNT(*) as cnt FROM fsrs_cards WHERE due <= ?")
      .bind(now.toISOString())
      .first<{ cnt: number }>(),
  ]);

  if ((reviewedToday?.cnt ?? 0) >= 5 || (remainingDue?.cnt ?? 0) === 0) {
    await db
      .prepare("UPDATE sessions SET fsrs_done = 1 WHERE session_date = ?")
      .bind(todayDate)
      .run();
  }

  return c.json({
    cardId: card.id,
    nextDue: update.due,
    nextIntervalText,
    reviewedToday: reviewedToday?.cnt ?? 0,
    remainingDue: remainingDue?.cnt ?? 0,
  });
});
