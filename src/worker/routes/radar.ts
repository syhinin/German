import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv, AppVariables } from "../types";
import type { FossilizationPattern } from "../../shared/types";
import { getIsoDateUtc } from "../lib/db-helpers";

export const radarRoutes = new Hono<{
  Bindings: AppEnv;
  Variables: AppVariables;
}>();

radarRoutes.get("/radar", async (c) => {
  const db = c.env.DB;
  const { results: patterns } = await db
    .prepare(
      `SELECT * FROM fossilization_patterns
       ORDER BY
         CASE status WHEN 'active' THEN 0 WHEN 'watching' THEN 1 ELSE 2 END,
         COALESCE(priority_rank, 99) ASC,
         occurrences_30d DESC`
    )
    .all<FossilizationPattern>();

  const active = patterns.filter((p) => p.status === "active");
  const watching = patterns.filter((p) => p.status === "watching");
  const resolved = patterns.filter((p) => p.status === "resolved");

  const totalOcc = patterns.reduce((s, p) => s + p.occurrences_30d, 0);
  const totalRepairs = patterns.reduce((s, p) => s + p.self_repairs_30d, 0);
  const selfRepairRate =
    totalOcc > 0 ? Math.min(100, Math.round((totalRepairs / totalOcc) * 100)) : null;

  // Build 28-day activity grid
  const today = new Date();
  const start = new Date(today);
  start.setUTCDate(today.getUTCDate() - 27);
  const startDate = getIsoDateUtc(start);
  const endDate = getIsoDateUtc(today);

  const [{ results: sessionDays }, { results: reviewDays }] = await Promise.all([
    db
      .prepare(
        `SELECT session_date, COUNT(*) as cnt
         FROM sessions
         WHERE session_date >= ? AND session_date <= ?
           AND (dialogue_done = 1 OR fsrs_done = 1 OR status = 'completed')
         GROUP BY session_date`
      )
      .bind(startDate, endDate)
      .all<{ session_date: string; cnt: number }>(),
    db
      .prepare(
        `SELECT substr(reviewed_at, 1, 10) as d, COUNT(*) as cnt
         FROM fsrs_review_logs
         WHERE substr(reviewed_at, 1, 10) >= ? AND substr(reviewed_at, 1, 10) <= ?
         GROUP BY d`
      )
      .bind(startDate, endDate)
      .all<{ d: string; cnt: number }>(),
  ]);

  const sMap = new Map(sessionDays.map((r) => [r.session_date, r.cnt]));
  const rMap = new Map(reviewDays.map((r) => [r.d, r.cnt]));

  const calendar: { date: string; active: boolean; sessions: number; reviews: number }[] = [];
  for (let i = 0; i < 28; i++) {
    const d = new Date(start);
    d.setUTCDate(start.getUTCDate() + i);
    const key = getIsoDateUtc(d);
    const sessions = sMap.get(key) ?? 0;
    const reviews = rMap.get(key) ?? 0;
    calendar.push({
      date: key,
      active: sessions > 0 || reviews > 0,
      sessions,
      reviews,
    });
  }

  return c.json({
    active,
    watching,
    resolved,
    summary: {
      totalOccurrences30d: totalOcc,
      totalSelfRepairs30d: totalRepairs,
      selfRepairRate,
      activeDaysLast28: calendar.filter((d) => d.active).length,
    },
    calendar,
  });
});

const CreatePatternSchema = z.object({
  title_uk: z.string().min(3).max(120),
  title_de: z.string().min(3).max(120),
  category: z.enum(["syntax", "grammar", "lexis", "pragmatics"]).optional().default("grammar"),
  example_wrong: z.string().min(3).max(240),
  example_right: z.string().min(3).max(240),
  status: z.enum(["active", "watching"]).optional().default("watching"),
});

radarRoutes.post("/radar", async (c) => {
  const parsed = CreatePatternSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "Заповни опис помилки та приклади." }, 400);
  }

  const code = `custom_${crypto.randomUUID().slice(0, 8)}`;
  const id = crypto.randomUUID();
  const nowIso = new Date().toISOString();

  await c.env.DB.prepare(
    `INSERT INTO fossilization_patterns
     (id, code, title_uk, title_de, category, priority_rank, status, example_wrong, example_right, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      id,
      code,
      parsed.data.title_uk.trim(),
      parsed.data.title_de.trim(),
      parsed.data.category,
      parsed.data.status === "active" ? 4 : null,
      parsed.data.status,
      parsed.data.example_wrong.trim(),
      parsed.data.example_right.trim(),
      nowIso
    )
    .run();

  const pattern = await c.env.DB.prepare(
    "SELECT * FROM fossilization_patterns WHERE id = ?"
  )
    .bind(id)
    .first<FossilizationPattern>();

  return c.json({ pattern }, 201);
});

const PatchPatternSchema = z.object({
  status: z.enum(["active", "watching", "resolved"]).optional(),
  priority_rank: z.number().int().min(1).max(10).nullable().optional(),
});

radarRoutes.patch("/radar/:id", async (c) => {
  const id = c.req.param("id");
  const parsed = PatchPatternSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "Некоректне оновлення патерна." }, 400);
  }

  const existing = await c.env.DB.prepare(
    "SELECT * FROM fossilization_patterns WHERE id = ?"
  )
    .bind(id)
    .first<FossilizationPattern>();
  if (!existing) {
    return c.json({ error: "Патерн не знайдено." }, 404);
  }

  const status = parsed.data.status ?? existing.status;
  const priorityRank =
    parsed.data.priority_rank !== undefined
      ? parsed.data.priority_rank
      : status === "active"
      ? existing.priority_rank ?? 3
      : null;

  await c.env.DB.prepare(
    "UPDATE fossilization_patterns SET status = ?, priority_rank = ? WHERE id = ?"
  )
    .bind(status, priorityRank, id)
    .run();

  const updated = await c.env.DB.prepare(
    "SELECT * FROM fossilization_patterns WHERE id = ?"
  )
    .bind(id)
    .first<FossilizationPattern>();

  return c.json({ pattern: updated });
});
