import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv, AppVariables } from "../types";
import type {
  DachAccent,
  ListeningClip,
  ListeningQuestion,
  ListeningReduction,
  Phase,
  TtsVoice,
} from "../../shared/types";

export const listeningRoutes = new Hono<{
  Bindings: AppEnv;
  Variables: AppVariables;
}>();

interface RawListeningRow {
  id: string;
  phase: number;
  accent: string;
  voice_name: string;
  title: string;
  topic_tag: string;
  transcript_clean: string;
  transcript_reduced: string;
  reductions_json: string;
  questions_json: string;
  source: string;
  single_pass_score: number | null;
  shadowing_runs: number;
  last_practiced_at: string | null;
  created_at: string;
}

function mapClip(row: RawListeningRow): ListeningClip {
  let reductions: ListeningReduction[];
  let questions: ListeningQuestion[];
  try {
    reductions = JSON.parse(row.reductions_json) as ListeningReduction[];
  } catch {
    reductions = [];
  }
  try {
    questions = JSON.parse(row.questions_json) as ListeningQuestion[];
  } catch {
    questions = [];
  }

  return {
    id: row.id,
    phase: row.phase as Phase,
    accent: row.accent as DachAccent,
    voice_name: row.voice_name as TtsVoice,
    title: row.title,
    topic_tag: row.topic_tag,
    transcript_clean: row.transcript_clean,
    transcript_reduced: row.transcript_reduced,
    reductions,
    questions,
    source: row.source,
    single_pass_score: row.single_pass_score,
    shadowing_runs: row.shadowing_runs,
    last_practiced_at: row.last_practiced_at,
    created_at: row.created_at,
  };
}

listeningRoutes.get("/listening/clips", async (c) => {
  const userId = c.get("userId");
  const phaseParam = c.req.query("phase");

  let sql = `SELECT
      lc.id, lc.phase, lc.accent, lc.voice_name, lc.title, lc.topic_tag,
      lc.transcript_clean, lc.transcript_reduced, lc.reductions_json,
      lc.questions_json, lc.source,
      ulp.single_pass_score AS single_pass_score,
      COALESCE(ulp.shadowing_runs, 0) AS shadowing_runs,
      ulp.last_practiced_at AS last_practiced_at,
      lc.created_at
    FROM listening_clips lc
    LEFT JOIN user_listening_progress ulp
      ON ulp.clip_id = lc.id AND ulp.user_id = ?
    WHERE (lc.user_id IS NULL OR lc.user_id = ?)`;
  const binds: unknown[] = [userId, userId];

  if (phaseParam === "0" || phaseParam === "1" || phaseParam === "2") {
    sql += " AND lc.phase = ?";
    binds.push(Number(phaseParam));
  }

  sql += " ORDER BY lc.phase ASC, lc.created_at DESC";

  const { results } = await c.env.DB.prepare(sql)
    .bind(...binds)
    .all<RawListeningRow>();

  return c.json({ clips: results.map(mapClip) });
});

const CompleteClipSchema = z.object({
  singlePassScore: z.number().int().min(0).max(100).optional(),
  incrementShadowing: z.boolean().optional().default(false),
});

listeningRoutes.post("/listening/clips/:id/complete", async (c) => {
  const id = c.req.param("id");
  const userId = c.get("userId");
  const parsed = CompleteClipSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) {
    return c.json({ error: "Некоректні дані прогресу аудіювання." }, 400);
  }

  const clipExists = await c.env.DB.prepare(
    "SELECT id FROM listening_clips WHERE id = ? AND (user_id IS NULL OR user_id = ?)"
  )
    .bind(id, userId)
    .first<{ id: string }>();
  if (!clipExists) {
    return c.json({ error: "Аудіоуривок не знайдено." }, 404);
  }

  const existingProgress = await c.env.DB.prepare(
    `SELECT single_pass_score, shadowing_runs
     FROM user_listening_progress
     WHERE user_id = ? AND clip_id = ?`
  )
    .bind(userId, id)
    .first<{ single_pass_score: number | null; shadowing_runs: number }>();

  const nowIso = new Date().toISOString();
  const score =
    parsed.data.singlePassScore !== undefined
      ? parsed.data.singlePassScore
      : existingProgress?.single_pass_score ?? null;
  const shadowingRuns =
    (existingProgress?.shadowing_runs ?? 0) +
    (parsed.data.incrementShadowing ? 1 : 0);

  await c.env.DB.prepare(
    `INSERT INTO user_listening_progress
       (user_id, clip_id, single_pass_score, shadowing_runs, last_practiced_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id, clip_id) DO UPDATE SET
       single_pass_score = excluded.single_pass_score,
       shadowing_runs = excluded.shadowing_runs,
       last_practiced_at = excluded.last_practiced_at`
  )
    .bind(userId, id, score, shadowingRuns, nowIso)
    .run();

  const updated = await c.env.DB.prepare(
    `SELECT
       lc.id, lc.phase, lc.accent, lc.voice_name, lc.title, lc.topic_tag,
       lc.transcript_clean, lc.transcript_reduced, lc.reductions_json,
       lc.questions_json, lc.source,
       ulp.single_pass_score AS single_pass_score,
       COALESCE(ulp.shadowing_runs, 0) AS shadowing_runs,
       ulp.last_practiced_at AS last_practiced_at,
       lc.created_at
     FROM listening_clips lc
     LEFT JOIN user_listening_progress ulp
       ON ulp.clip_id = lc.id AND ulp.user_id = ?
     WHERE lc.id = ? AND (lc.user_id IS NULL OR lc.user_id = ?)`
  )
    .bind(userId, id, userId)
    .first<RawListeningRow>();

  return c.json({ clip: updated ? mapClip(updated) : null });
});
