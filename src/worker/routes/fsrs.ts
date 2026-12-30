import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv, AppVariables } from "../types";
import type { FsrsCard, FsrsDueCard } from "../../shared/types";
import { getIntervalPreviews, scheduleReview } from "../lib/fsrs";
import { getIsoDateUtc, getUserProfile } from "../lib/db-helpers";

export const fsrsRoutes = new Hono<{
  Bindings: AppEnv;
  Variables: AppVariables;
}>();

fsrsRoutes.get("/fsrs/due", async (c) => {
  const db = c.env.DB;
  const userId = c.get("userId");
  const now = new Date();
  const nowIso = now.toISOString();
  const todayDate = getIsoDateUtc(now);

  const [{ results: dueRows }, totalRow, dueCountRow, reviewedRow] = await Promise.all([
    db
      .prepare(
        `SELECT * FROM fsrs_cards
         WHERE user_id = ? AND due <= ?
         ORDER BY due ASC
         LIMIT 35`
      )
      .bind(userId, nowIso)
      .all<FsrsCard>(),
    db
      .prepare("SELECT COUNT(*) as cnt FROM fsrs_cards WHERE user_id = ?")
      .bind(userId)
      .first<{ cnt: number }>(),
    db
      .prepare("SELECT COUNT(*) as cnt FROM fsrs_cards WHERE user_id = ? AND due <= ?")
      .bind(userId, nowIso)
      .first<{ cnt: number }>(),
    db
      .prepare(
        "SELECT COUNT(*) as cnt FROM fsrs_review_logs WHERE user_id = ? AND reviewed_at >= ?"
      )
      .bind(userId, `${todayDate}T00:00:00.000Z`)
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
  const userId = c.get("userId");
  const search = (c.req.query("q") ?? "").trim().toLowerCase();
  const { results } = await c.env.DB.prepare(
    "SELECT * FROM fsrs_cards WHERE user_id = ? ORDER BY due ASC LIMIT 300"
  )
    .bind(userId)
    .all<FsrsCard>();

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
  schedule_after_sleep: z.boolean().optional().default(false),
});

fsrsRoutes.post("/fsrs/cards", async (c) => {
  const parsed = CreateCardSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "Заповни фразу німецькою, переклад і приклад." }, 400);
  }

  const userId = c.get("userId");
  const phraseDe = parsed.data.phrase_de.trim();

  if (parsed.data.schedule_after_sleep) {
    const existing = await c.env.DB.prepare(
      "SELECT * FROM fsrs_cards WHERE user_id = ? AND LOWER(phrase_de) = LOWER(?)"
    )
      .bind(userId, phraseDe)
      .first<FsrsCard>();
    if (existing) {
      return c.json({ card: existing, alreadyExisted: true }, 200);
    }
  }

  const profile = await getUserProfile(c.env.DB, userId);
  const now = new Date();
  const nowIso = now.toISOString();
  const dueIso = parsed.data.schedule_after_sleep
    ? new Date(now.getTime() + 12 * 3600 * 1000).toISOString()
    : nowIso;
  const id = crypto.randomUUID();

  await c.env.DB.prepare(
    `INSERT INTO fsrs_cards
     (id, user_id, phrase_de, article_or_pattern, translation_uk, context_sentence, register, phase, due, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      id,
      userId,
      phraseDe,
      parsed.data.article_or_pattern.trim(),
      parsed.data.translation_uk.trim(),
      parsed.data.context_sentence.trim(),
      parsed.data.register,
      profile.phase,
      dueIso,
      nowIso
    )
    .run();

  const card = await c.env.DB.prepare(
    "SELECT * FROM fsrs_cards WHERE id = ? AND user_id = ?"
  )
    .bind(id, userId)
    .first<FsrsCard>();

  return c.json({ card, alreadyExisted: false }, 201);
});

fsrsRoutes.delete("/fsrs/cards/:id", async (c) => {
  const id = c.req.param("id");
  const userId = c.get("userId");
  await c.env.DB.prepare("DELETE FROM fsrs_cards WHERE id = ? AND user_id = ?")
    .bind(id, userId)
    .run();
  await c.env.DB.prepare(
    "DELETE FROM fsrs_review_logs WHERE card_id = ? AND user_id = ?"
  )
    .bind(id, userId)
    .run();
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
  const userId = c.get("userId");
  const card = await db
    .prepare("SELECT * FROM fsrs_cards WHERE id = ? AND user_id = ?")
    .bind(parsed.data.cardId, userId)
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
         WHERE id = ? AND user_id = ?`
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
        card.id,
        userId
      ),
    db
      .prepare(
        `INSERT INTO fsrs_review_logs (id, user_id, card_id, rating, spoken_transcript, reviewed_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .bind(
        crypto.randomUUID(),
        userId,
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
      .prepare(
        "SELECT COUNT(*) as cnt FROM fsrs_review_logs WHERE user_id = ? AND reviewed_at >= ?"
      )
      .bind(userId, `${todayDate}T00:00:00.000Z`)
      .first<{ cnt: number }>(),
    db
      .prepare("SELECT COUNT(*) as cnt FROM fsrs_cards WHERE user_id = ? AND due <= ?")
      .bind(userId, now.toISOString())
      .first<{ cnt: number }>(),
  ]);

  if ((reviewedToday?.cnt ?? 0) >= 5 || (remainingDue?.cnt ?? 0) === 0) {
    await db
      .prepare("UPDATE sessions SET fsrs_done = 1 WHERE user_id = ? AND session_date = ?")
      .bind(userId, todayDate)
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
