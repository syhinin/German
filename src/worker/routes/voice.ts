import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv, AppVariables } from "../types";
import { AiServiceError, synthesizeSpeech, transcribeAudio } from "../lib/ai";
import { getUserProfile } from "../lib/db-helpers";
import { getTtsUsage } from "../lib/tts-google";
import { ALL_TTS_VOICE_IDS } from "../../shared/types";

export const voiceRoutes = new Hono<{
  Bindings: AppEnv;
  Variables: AppVariables;
}>();

const MAX_AUDIO_BYTES = 8 * 1024 * 1024; // 8 MB safety limit

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const clean = b64.includes(",") ? b64.split(",")[1] : b64;
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

voiceRoutes.post("/voice/stt", async (c) => {
  const contentType = c.req.header("content-type") ?? "";
  let buffer: ArrayBuffer;

  if (contentType.includes("multipart/form-data")) {
    const formData = await c.req.formData();
    const audio = formData.get("audio");
    if (!(audio instanceof File)) {
      return c.json({ error: "Файл аудіо (поле 'audio') не передано." }, 400);
    }
    if (audio.size === 0 || audio.size > MAX_AUDIO_BYTES) {
      return c.json({ error: "Розмір аудіо має бути від 1 байта до 8 МБ." }, 400);
    }
    buffer = await audio.arrayBuffer();
  } else {
    const body = (await c.req.json().catch(() => null)) as { audioBase64?: string } | null;
    if (!body?.audioBase64) {
      return c.json({ error: "Очікується multipart/form-data або audioBase64." }, 400);
    }
    buffer = base64ToArrayBuffer(body.audioBase64);
    if (buffer.byteLength === 0 || buffer.byteLength > MAX_AUDIO_BYTES) {
      return c.json({ error: "Розмір аудіо має бути до 8 МБ." }, 400);
    }
  }

  try {
    const result = await transcribeAudio(c.env, buffer);
    return c.json(result);
  } catch (err) {
    if (err instanceof AiServiceError) {
      return c.json({ error: err.message }, err.status as 502 | 503);
    }
    throw err;
  }
});

const TtsRequestSchema = z.object({
  text: z.string().min(1).max(4000),
  voice: z.enum(ALL_TTS_VOICE_IDS).optional(),
  rate: z.number().min(0.7).max(1.4).optional(),
});

voiceRoutes.get("/voice/usage", async (c) => {
  const usage = await getTtsUsage(c.env.DB);
  return c.json({
    googleTtsConfigured: Boolean(c.env.GOOGLE_TTS_API_KEY),
    usage,
  });
});

voiceRoutes.post("/voice/tts", async (c) => {
  const parsed = TtsRequestSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "Некоректний текст для озвучення." }, 400);
  }

  const profile = await getUserProfile(c.env.DB, c.get("userId"));
  const voice = parsed.data.voice ?? profile.tts_voice;
  const rate = parsed.data.rate ?? profile.speech_rate;

  const result = await synthesizeSpeech(c.env, parsed.data.text, voice, rate);
  if (result.mode === "audio") {
    return new Response(result.audio, {
      status: 200,
      headers: {
        "Content-Type": result.contentType,
        "Cache-Control": "private, max-age=86400",
        Vary: "X-Telegram-Init-Data, X-App-Pin, Authorization",
        "X-TTS-Mode": `${result.provider}-${result.cached ? "cached" : "live"}`,
      },
    });
  }

  return c.json(result);
});
