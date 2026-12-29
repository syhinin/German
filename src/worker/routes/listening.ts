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
  let reductions: ListeningReduction[] = [];
  let questions: ListeningQuestion[] = [];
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
  const phaseParam = c.req.query("phase");
  const accentParam = c.req.query("accent");

  let sql = "SELECT * FROM listening_clips WHERE 1=1";
  const binds: unknown[] = [];

  if (phaseParam === "0" || phaseParam === "1" || phaseParam === "2") {
    sql += " AND phase = ?";
    binds.push(Number(phaseParam));
  }
  if (
    accentParam === "de-DE" ||
    accentParam === "de-AT" ||
    accentParam === "de-CH"
  ) {
    sql += " AND accent = ?";
    binds.push(accentParam);
  }

  sql += " ORDER BY phase ASC, created_at DESC";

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
  const parsed = CompleteClipSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) {
    return c.json({ error: "Некоректні дані прогресу аудіювання." }, 400);
  }

  const existing = await c.env.DB.prepare(
    "SELECT * FROM listening_clips WHERE id = ?"
  )
    .bind(id)
    .first<RawListeningRow>();
  if (!existing) {
    return c.json({ error: "Аудіоуривок не знайдено." }, 404);
  }

  const nowIso = new Date().toISOString();
  const score =
    parsed.data.singlePassScore !== undefined
      ? parsed.data.singlePassScore
      : existing.single_pass_score;
  const shadowingRuns =
    existing.shadowing_runs + (parsed.data.incrementShadowing ? 1 : 0);

  await c.env.DB.prepare(
    `UPDATE listening_clips
     SET single_pass_score = ?, shadowing_runs = ?, last_practiced_at = ?
     WHERE id = ?`
  )
    .bind(score, shadowingRuns, nowIso, id)
    .run();

  const updated = await c.env.DB.prepare(
    "SELECT * FROM listening_clips WHERE id = ?"
  )
    .bind(id)
    .first<RawListeningRow>();

  return c.json({ clip: updated ? mapClip(updated) : null });
});
