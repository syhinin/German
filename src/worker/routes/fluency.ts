import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv, AppVariables } from "../types";
import type {
  FluencyRecording,
  Phase,
  PitstopFeedback,
  TimeMachineComparison,
} from "../../shared/types";
import { MONOLOGUE_TOPICS } from "../../shared/stage2-topics";
import { getActivePatterns, getIsoDateUtc, getUserProfile } from "../lib/db-helpers";
import {
  getAudioBlob,
  getAudioStorageStats,
  MAX_D1_AUDIO_BYTES,
  saveAudioBlob,
} from "../lib/audio-store";
import { AiServiceError, runLlmJson } from "../lib/ai";
import {
  buildMonologuePitstopPrompt,
  buildTimeMachineComparePrompt,
} from "../lib/prompts";

export const fluencyRoutes = new Hono<{
  Bindings: AppEnv;
  Variables: AppVariables;
}>();

interface RawFluencyRow {
  id: string;
  session_date: string;
  topic_key: string;
  topic_title: string;
  round_number: number;
  phase: number;
  audio_id: string | null;
  duration_ms: number;
  transcript: string;
  word_count: number;
  syllable_count: number;
  speech_rate_spm: number;
  articulation_rate_spm: number;
  mean_length_run: number;
  pause_count: number;
  avg_pause_ms: number;
  mid_clause_pause_ratio: number;
  pitstop_json: string;
  is_checkpoint: number;
  created_at: string;
}

function mapFluencyRow(row: RawFluencyRow): FluencyRecording {
  let pitstop: PitstopFeedback | null = null;
  if (row.pitstop_json && row.pitstop_json !== "{}") {
    try {
      pitstop = JSON.parse(row.pitstop_json) as PitstopFeedback;
    } catch {
      pitstop = null;
    }
  }
  return {
    id: row.id,
    session_date: row.session_date,
    topic_key: row.topic_key,
    topic_title: row.topic_title,
    round_number: row.round_number,
    phase: row.phase as Phase,
    audio_id: row.audio_id,
    duration_ms: row.duration_ms,
    transcript: row.transcript,
    word_count: row.word_count,
    syllable_count: row.syllable_count,
    speech_rate_spm: row.speech_rate_spm,
    articulation_rate_spm: row.articulation_rate_spm,
    mean_length_run: row.mean_length_run,
    pause_count: row.pause_count,
    avg_pause_ms: row.avg_pause_ms,
    mid_clause_pause_ratio: row.mid_clause_pause_ratio,
    pitstop,
    is_checkpoint: Boolean(row.is_checkpoint),
    created_at: row.created_at,
  };
}

// Serve audio stored in D1 (or optional R2) scoped to owner user_id
fluencyRoutes.get("/audio/:id", async (c) => {
  const id = c.req.param("id");
  const blob = await getAudioBlob(c.env, id, c.get("userId"));
  if (!blob) {
    return c.json({ error: "Аудіозапис не знайдено." }, 404);
  }
  return new Response(blob.data, {
    status: 200,
    headers: {
      "Content-Type": blob.contentType,
      "Cache-Control": "private, max-age=86400",
      Vary: "X-Telegram-Init-Data, X-App-Pin, Authorization",
    },
  });
});

fluencyRoutes.get("/fluency/topics", async (c) => {
  const userId = c.get("userId");
  const profile = await getUserProfile(c.env.DB, userId);
  const phaseParam = c.req.query("phase");
  const phase: Phase =
    phaseParam === "0" || phaseParam === "1" || phaseParam === "2"
      ? (Number(phaseParam) as Phase)
      : profile.phase;

  const topics = MONOLOGUE_TOPICS.filter((t) => t.phase === phase);
  const { results: stats } = await c.env.DB.prepare(
    `SELECT topic_key, COUNT(*) as cnt, MAX(created_at) as last_at
     FROM fluency_recordings
     WHERE user_id = ? AND is_checkpoint = 1
     GROUP BY topic_key`
  )
    .bind(userId)
    .all<{ topic_key: string; cnt: number; last_at: string }>();

  const statMap = new Map(stats.map((s) => [s.topic_key, s]));

  return c.json({
    phase,
    topics: topics.map((t) => ({
      ...t,
      checkpointCount: statMap.get(t.topicKey)?.cnt ?? 0,
      lastCheckpointAt: statMap.get(t.topicKey)?.last_at ?? null,
    })),
  });
});

fluencyRoutes.get("/fluency/recordings", async (c) => {
  const userId = c.get("userId");
  const topicKey = c.req.query("topicKey");
  const checkpointsOnly = c.req.query("checkpointsOnly") === "1";

  let sql = "SELECT * FROM fluency_recordings WHERE user_id = ?";
  const binds: unknown[] = [userId];

  if (topicKey) {
    sql += " AND topic_key = ?";
    binds.push(topicKey);
  }
  if (checkpointsOnly) {
    sql += " AND is_checkpoint = 1";
  }
  sql += " ORDER BY created_at DESC LIMIT 60";

  const { results } = await c.env.DB.prepare(sql)
    .bind(...binds)
    .all<RawFluencyRow>();

  const storageStats = await getAudioStorageStats(
    c.env.DB,
    userId,
    Boolean(c.env.AUDIO_BUCKET)
  );

  return c.json({
    recordings: results.map(mapFluencyRow),
    storageStats,
  });
});

const RecordingMetaSchema = z.object({
  topicKey: z.string().min(1).max(80),
  topicTitle: z.string().min(1).max(160),
  roundNumber: z.number().int().min(1).max(3),
  transcript: z.string().min(1).max(6000),
  durationMs: z.number().min(0).max(600_000).default(0),
  wordCount: z.number().int().min(0).max(3000).default(0),
  syllableCount: z.number().int().min(0).max(10000).default(0),
  speechRateSpm: z.number().min(0).max(600).default(0),
  articulationRateSpm: z.number().min(0).max(800).default(0),
  meanLengthRun: z.number().min(0).max(300).default(0),
  pauseCount: z.number().int().min(0).max(500).default(0),
  avgPauseMs: z.number().int().min(0).max(30000).default(0),
  midClausePauseRatio: z.number().min(0).max(1).default(0),
  isCheckpoint: z.boolean().optional().default(false),
});

fluencyRoutes.post("/fluency/recordings", async (c) => {
  const ct = c.req.header("content-type") ?? "";
  let metaRaw: unknown;
  let audioBuffer: ArrayBuffer | null = null;
  let audioContentType = "audio/webm";

  if (ct.includes("multipart/form-data")) {
    const form = await c.req.formData();
    const metaStr = form.get("meta");
    if (typeof metaStr !== "string") {
      return c.json({ error: "Відсутнє поле meta." }, 400);
    }
    try {
      metaRaw = JSON.parse(metaStr);
    } catch {
      return c.json({ error: "Некоректний JSON у полі meta." }, 400);
    }

    const audio = form.get("audio");
    if (audio instanceof File && audio.size > 0) {
      if (audio.size > MAX_D1_AUDIO_BYTES && !c.env.AUDIO_BUCKET) {
        return c.json(
          {
            error:
              "Запис перевищує ліміт 1.5 МБ для D1 — збережи коротший фрагмент або текст без аудіо.",
          },
          400
        );
      }
      audioBuffer = await audio.arrayBuffer();
      audioContentType = audio.type || "audio/webm";
    }
  } else {
    metaRaw = await c.req.json().catch(() => null);
  }

  const parsed = RecordingMetaSchema.safeParse(metaRaw);
  if (!parsed.success) {
    return c.json(
      { error: "Некоректні дані монологу.", details: parsed.error.flatten() },
      400
    );
  }

  const userId = c.get("userId");
  const profile = await getUserProfile(c.env.DB, userId);
  const meta = parsed.data;
  let audioId: string | null = null;

  if (audioBuffer) {
    audioId = await saveAudioBlob(
      c.env,
      userId,
      audioBuffer,
      audioContentType,
      meta.isCheckpoint
    );
  }

  const id = crypto.randomUUID();
  const now = new Date();
  const nowIso = now.toISOString();
  const todayDate = getIsoDateUtc(now);

  await c.env.DB.prepare(
    `INSERT INTO fluency_recordings
     (id, user_id, session_date, topic_key, topic_title, round_number, phase, audio_id, duration_ms, transcript,
      word_count, syllable_count, speech_rate_spm, articulation_rate_spm, mean_length_run,
      pause_count, avg_pause_ms, mid_clause_pause_ratio, is_checkpoint, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      id,
      userId,
      todayDate,
      meta.topicKey,
      meta.topicTitle,
      meta.roundNumber,
      profile.phase,
      audioId,
      Math.round(meta.durationMs),
      meta.transcript.trim(),
      meta.wordCount,
      meta.syllableCount,
      meta.speechRateSpm,
      meta.articulationRateSpm,
      meta.meanLengthRun,
      meta.pauseCount,
      meta.avgPauseMs,
      meta.midClausePauseRatio,
      meta.isCheckpoint ? 1 : 0,
      nowIso
    )
    .run();

  const saved = await c.env.DB.prepare(
    "SELECT * FROM fluency_recordings WHERE id = ? AND user_id = ?"
  )
    .bind(id, userId)
    .first<RawFluencyRow>();

  return c.json({ recording: saved ? mapFluencyRow(saved) : null }, 201);
});

const PitstopSchema = z.object({
  recordingId: z.string().min(1),
});

const PitstopResponseSchema = z.object({
  grammarFixUk: z.string().min(1),
  wrongQuote: z.string().optional().default(""),
  rightQuote: z.string().min(1),
  patternCode: z.string().optional().default("general"),
  upgrades: z
    .array(
      z.object({
        phraseDe: z.string().min(1),
        translationUk: z.string().min(1),
        exampleDe: z.string().min(1),
      })
    )
    .max(3)
    .optional()
    .default([]),
});

fluencyRoutes.post("/fluency/pitstop", async (c) => {
  const parsed = PitstopSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "Не вказано recordingId." }, 400);
  }

  const userId = c.get("userId");
  const row = await c.env.DB.prepare(
    "SELECT * FROM fluency_recordings WHERE id = ? AND user_id = ?"
  )
    .bind(parsed.data.recordingId, userId)
    .first<RawFluencyRow>();
  if (!row) {
    return c.json({ error: "Запис не знайдено." }, 404);
  }

  const activePatterns = await getActivePatterns(c.env.DB, userId);
  const prompt = buildMonologuePitstopPrompt(
    row.phase as Phase,
    row.topic_title,
    row.transcript,
    activePatterns
  );

  try {
    const { data } = await runLlmJson(
      c.env,
      [
        {
          role: "system",
          content: "You are an exact DaF monologue coach. Return JSON only.",
        },
        { role: "user", content: prompt },
      ],
      PitstopResponseSchema,
      { maxTokens: 650, temperature: 0.35 }
    );

    await c.env.DB.prepare(
      "UPDATE fluency_recordings SET pitstop_json = ? WHERE id = ? AND user_id = ?"
    )
      .bind(JSON.stringify(data), row.id, userId)
      .run();

    return c.json({ pitstop: data });
  } catch (err) {
    if (err instanceof AiServiceError) {
      return c.json({ error: err.message }, err.status as 502 | 503);
    }
    throw err;
  }
});

const CompareSchema = z.object({
  olderId: z.string().min(1),
  newerId: z.string().min(1),
});

const CompareAiSchema = z.object({
  summaryUk: z.string().min(1),
  improvementsUk: z.array(z.string()).max(4).optional().default([]),
  nextFocusUk: z.string().min(1),
  progressVerdict: z.enum(["improved", "steady", "needs_focus"]),
});

fluencyRoutes.post("/fluency/compare", async (c) => {
  const parsed = CompareSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "Обери два записи для порівняння." }, 400);
  }

  const userId = c.get("userId");
  const [olderRow, newerRow] = await Promise.all([
    c.env.DB.prepare("SELECT * FROM fluency_recordings WHERE id = ? AND user_id = ?")
      .bind(parsed.data.olderId, userId)
      .first<RawFluencyRow>(),
    c.env.DB.prepare("SELECT * FROM fluency_recordings WHERE id = ? AND user_id = ?")
      .bind(parsed.data.newerId, userId)
      .first<RawFluencyRow>(),
  ]);

  if (!olderRow || !newerRow) {
    return c.json({ error: "Один із записів не знайдено." }, 404);
  }

  const older = mapFluencyRow(olderRow);
  const newer = mapFluencyRow(newerRow);

  const deltas = {
    speechRateSpm: Number((newer.speech_rate_spm - older.speech_rate_spm).toFixed(1)),
    articulationRateSpm: Number(
      (newer.articulation_rate_spm - older.articulation_rate_spm).toFixed(1)
    ),
    meanLengthRun: Number((newer.mean_length_run - older.mean_length_run).toFixed(2)),
    pauseCount: newer.pause_count - older.pause_count,
    midClausePauseRatio: Number(
      (newer.mid_clause_pause_ratio - older.mid_clause_pause_ratio).toFixed(2)
    ),
  };

  let aiComparison: TimeMachineComparison["aiComparison"];
  try {
    const prompt = buildTimeMachineComparePrompt(
      newer.topic_title,
      {
        date: older.session_date,
        transcript: older.transcript,
        speechRateSpm: older.speech_rate_spm,
        meanLengthRun: older.mean_length_run,
        pauseCount: older.pause_count,
      },
      {
        date: newer.session_date,
        transcript: newer.transcript,
        speechRateSpm: newer.speech_rate_spm,
        meanLengthRun: newer.mean_length_run,
        pauseCount: newer.pause_count,
      }
    );
    const { data } = await runLlmJson(
      c.env,
      [
        {
          role: "system",
          content: "You compare two German speaking transcripts from the same learner. Return JSON only.",
        },
        { role: "user", content: prompt },
      ],
      CompareAiSchema,
      { maxTokens: 550, temperature: 0.3 }
    );
    aiComparison = data;
  } catch {
    // Still return exact numeric VAD deltas even if AI is temporarily unavailable
    aiComparison = null;
  }

  const result: TimeMachineComparison = {
    older,
    newer,
    deltas,
    aiComparison,
  };
  return c.json(result);
});
