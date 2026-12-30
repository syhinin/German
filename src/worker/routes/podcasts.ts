import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv, AppVariables } from "../types";
import {
  ACCENT_TO_VOICE,
  type DachAccent,
  type DailyPodcast,
  type Phase,
} from "../../shared/types";
import {
  getActivePatterns,
  getIsoDateUtc,
  getRecentCards,
  getUserProfile,
} from "../lib/db-helpers";
import { AiServiceError, runLlmJson, synthesizeSpeech } from "../lib/ai";
import { buildDailyPodcastPrompt } from "../lib/prompts";
import { getAudioBlob, saveAudioBlob } from "../lib/audio-store";
import { sendTelegramAudio, sendTelegramMessage } from "./telegram";

export const podcastRoutes = new Hono<{
  Bindings: AppEnv;
  Variables: AppVariables;
}>();

interface RawPodcastRow {
  id: string;
  podcast_date: string;
  phase: number;
  accent: string;
  title: string;
  script_de: string;
  summary_uk: string;
  featured_chunks_json: string;
  audio_id: string | null;
  sent_to_telegram: number;
  created_at: string;
}

function mapPodcast(row: RawPodcastRow): DailyPodcast {
  let chunks: { phraseDe: string; translationUk: string }[] = [];
  try {
    chunks = JSON.parse(row.featured_chunks_json) as {
      phraseDe: string;
      translationUk: string;
    }[];
  } catch {
    chunks = [];
  }
  return {
    id: row.id,
    podcast_date: row.podcast_date,
    phase: row.phase as Phase,
    accent: row.accent as DachAccent,
    title: row.title,
    script_de: row.script_de,
    summary_uk: row.summary_uk,
    featured_chunks: chunks,
    audio_id: row.audio_id,
    sent_to_telegram: Boolean(row.sent_to_telegram),
    created_at: row.created_at,
  };
}

const PodcastAiSchema = z.object({
  title: z.string().min(2).max(120),
  summaryUk: z.string().min(5).max(600),
  scriptDe: z.string().min(40).max(5000),
  featuredChunks: z
    .array(
      z.object({
        phraseDe: z.string().min(1).max(140),
        translationUk: z.string().min(1).max(160),
      })
    )
    .max(6)
    .optional()
    .default([]),
});

podcastRoutes.get("/podcasts", async (c) => {
  const { results } = await c.env.DB.prepare(
    "SELECT * FROM daily_podcasts WHERE user_id = ? ORDER BY created_at DESC LIMIT 20"
  )
    .bind(c.get("userId"))
    .all<RawPodcastRow>();

  return c.json({ podcasts: results.map(mapPodcast) });
});

const GenerateSchema = z.object({
  accent: z.enum(["de-DE", "de-AT", "de-CH"]).optional(),
  sendToTelegram: z.boolean().optional().default(false),
});

podcastRoutes.post("/podcasts/generate", async (c) => {
  const parsed = GenerateSchema.safeParse(await c.req.json().catch(() => ({})));
  const accents: DachAccent[] = ["de-DE", "de-AT", "de-CH"];
  const pickedAccent: DachAccent =
    parsed.success && parsed.data.accent
      ? parsed.data.accent
      : accents[new Date().getUTCDay() % accents.length];

  const userId = c.get("userId");
  const [profile, recentCards, activePatterns] = await Promise.all([
    getUserProfile(c.env.DB, userId),
    getRecentCards(c.env.DB, userId, 8),
    getActivePatterns(c.env.DB, userId),
  ]);

  try {
    const prompt = buildDailyPodcastPrompt(
      profile,
      recentCards,
      activePatterns,
      pickedAccent
    );
    const { data } = await runLlmJson(
      c.env,
      [
        {
          role: "system",
          content: "You write natural German i+1 audio podcast scripts. Return JSON only.",
        },
        { role: "user", content: prompt },
      ],
      PodcastAiSchema,
      { maxTokens: 1200, temperature: 0.7 }
    );

    let audioId: string | null = null;
    const voice = ACCENT_TO_VOICE[pickedAccent];
    const tts = await synthesizeSpeech(
      c.env,
      data.scriptDe,
      voice,
      profile.speech_rate
    );
    if (tts.mode === "audio") {
      try {
        audioId = await saveAudioBlob(c.env, userId, tts.audio, "audio/mpeg", false);
      } catch {
        audioId = null;
      }
    }

    const id = crypto.randomUUID();
    const now = new Date();
    const nowIso = now.toISOString();
    const podcastDate = getIsoDateUtc(now);

    let sent = false;
    if (
      parsed.success &&
      parsed.data.sendToTelegram &&
      c.env.TELEGRAM_BOT_TOKEN &&
      profile.telegram_chat_id
    ) {
      const chunkLines = data.featuredChunks
        .slice(0, 4)
        .map((ch) => `• <b>${ch.phraseDe}</b> — ${ch.translationUk}`)
        .join("\n");
      const caption = `🎧 <b>${data.title}</b> (${pickedAccent})\n${data.summaryUk}\n\n${chunkLines}`;

      if (audioId) {
        const stored = await getAudioBlob(c.env, audioId, userId);
        if (stored) {
          sent = await sendTelegramAudio(
            c.env.TELEGRAM_BOT_TOKEN,
            profile.telegram_chat_id,
            stored.data,
            `${podcastDate}-${pickedAccent}.mp3`,
            caption,
            data.title
          );
        }
      } else {
        sent = await sendTelegramMessage(
          c.env.TELEGRAM_BOT_TOKEN,
          profile.telegram_chat_id,
          `${caption}\n\nВідкрий застосунок, щоб прослухати епізод.`,
          c.env.APP_PUBLIC_URL
        );
      }
    }

    await c.env.DB.prepare(
      `INSERT INTO daily_podcasts
       (id, user_id, podcast_date, phase, accent, title, script_de, summary_uk, featured_chunks_json, audio_id, sent_to_telegram, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        id,
        userId,
        podcastDate,
        profile.phase,
        pickedAccent,
        data.title,
        data.scriptDe,
        data.summaryUk,
        JSON.stringify(data.featuredChunks),
        audioId,
        sent ? 1 : 0,
        nowIso
      )
      .run();

    const row = await c.env.DB.prepare(
      "SELECT * FROM daily_podcasts WHERE id = ? AND user_id = ?"
    )
      .bind(id, userId)
      .first<RawPodcastRow>();

    return c.json({ podcast: row ? mapPodcast(row) : null }, 201);
  } catch (err) {
    if (err instanceof AiServiceError) {
      return c.json({ error: err.message }, err.status as 502 | 503);
    }
    throw err;
  }
});

podcastRoutes.post("/podcasts/:id/send-telegram", async (c) => {
  const id = c.req.param("id");
  const userId = c.get("userId");
  const profile = await getUserProfile(c.env.DB, userId);

  if (!c.env.TELEGRAM_BOT_TOKEN || !profile.telegram_chat_id) {
    return c.json(
      {
        error:
          "Telegram Bot ще не підключений. Задай TELEGRAM_BOT_TOKEN і напиши /start своєму боту.",
      },
      400
    );
  }

  const row = await c.env.DB.prepare(
    "SELECT * FROM daily_podcasts WHERE id = ? AND user_id = ?"
  )
    .bind(id, userId)
    .first<RawPodcastRow>();
  if (!row) {
    return c.json({ error: "Подкаст не знайдено." }, 404);
  }

  const podcast = mapPodcast(row);
  const chunkLines = podcast.featured_chunks
    .slice(0, 4)
    .map((ch) => `• <b>${ch.phraseDe}</b> — ${ch.translationUk}`)
    .join("\n");
  const caption = `🎧 <b>${podcast.title}</b> (${podcast.accent})\n${podcast.summary_uk}\n\n${chunkLines}`;

  let sent = false;
  if (podcast.audio_id) {
    const stored = await getAudioBlob(c.env, podcast.audio_id, userId);
    if (stored) {
      sent = await sendTelegramAudio(
        c.env.TELEGRAM_BOT_TOKEN,
        profile.telegram_chat_id,
        stored.data,
        `${podcast.podcast_date}-${podcast.accent}.mp3`,
        caption,
        podcast.title
      );
    }
  }
  if (!sent) {
    sent = await sendTelegramMessage(
      c.env.TELEGRAM_BOT_TOKEN,
      profile.telegram_chat_id,
      `${caption}\n\nВідкрий застосунок, щоб прослухати епізод.`,
      c.env.APP_PUBLIC_URL
    );
  }

  if (sent) {
    await c.env.DB.prepare(
      "UPDATE daily_podcasts SET sent_to_telegram = 1 WHERE id = ? AND user_id = ?"
    )
      .bind(id, userId)
      .run();
  }

  return c.json({ sent });
});
