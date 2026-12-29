import { z } from "zod";
import type { AppEnv } from "../types";
import { sha256Hex } from "../middleware/auth";
import { stripJsonFences } from "./bridge-schema";

const PRIMARY_LLM = "@cf/google/gemma-4-26b-a4b-it";
const FALLBACK_LLM = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const WHISPER_MODEL = "@cf/openai/whisper-large-v3-turbo";

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export class AiServiceError extends Error {
  status: number;
  constructor(message: string, status = 503) {
    super(message);
    this.name = "AiServiceError";
    this.status = status;
  }
}

/**
 * Chunked Base64 encoding to prevent call-stack overflow on large audio buffers.
 */
export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function extractLlmText(result: unknown): string {
  if (typeof result === "string") {
    return result;
  }
  if (result && typeof result === "object") {
    const rec = result as {
      response?: unknown;
      choices?: Array<{ message?: { content?: unknown }; text?: unknown }>;
    };
    const choiceContent = rec.choices?.[0]?.message?.content;
    if (typeof choiceContent === "string") return choiceContent;
    if (Array.isArray(choiceContent)) {
      const textParts = choiceContent
        .map((p) =>
          p && typeof p === "object" && "text" in p && typeof (p as { text?: unknown }).text === "string"
            ? (p as { text: string }).text
            : ""
        )
        .filter(Boolean);
      if (textParts.length > 0) return textParts.join("\n");
    }
    const choiceText = rec.choices?.[0]?.text;
    if (typeof choiceText === "string") return choiceText;
    if (typeof rec.response === "string") return rec.response;
    if (rec.response && typeof rec.response === "object") {
      return JSON.stringify(rec.response);
    }
  }
  throw new AiServiceError("Неочікувана відповідь від Workers AI LLM.");
}

export async function runLlmText(
  env: AppEnv,
  messages: ChatMessage[],
  options?: { maxTokens?: number; temperature?: number }
): Promise<{ text: string; model: string }> {
  if (!env.AI) {
    throw new AiServiceError("Workers AI binding не підключено.");
  }

  const maxTokens = options?.maxTokens ?? 900;
  const temperature = options?.temperature ?? 0.6;

  const attemptModel = async (model: string): Promise<string> => {
    const res = await env.AI.run(model as Parameters<Ai["run"]>[0], {
      messages,
      max_completion_tokens: maxTokens,
      max_tokens: maxTokens,
      temperature,
    } as Record<string, unknown>);
    return extractLlmText(res);
  };

  try {
    const text = await attemptModel(PRIMARY_LLM);
    return { text, model: PRIMARY_LLM };
  } catch (primaryErr) {
    console.error(
      JSON.stringify({
        event: "llm_primary_failed",
        model: PRIMARY_LLM,
        error: primaryErr instanceof Error ? primaryErr.message : String(primaryErr),
      })
    );
    try {
      const text = await attemptModel(FALLBACK_LLM);
      return { text, model: FALLBACK_LLM };
    } catch (fallbackErr) {
      console.error(
        JSON.stringify({
          event: "llm_fallback_failed",
          model: FALLBACK_LLM,
          error: fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr),
        })
      );
      throw new AiServiceError(
        "Workers AI тимчасово недоступний. У локальному режимі увійди через `wrangler login` або задеплой на Cloudflare."
      );
    }
  }
}

export async function runLlmJson<T>(
  env: AppEnv,
  messages: ChatMessage[],
  schema: z.ZodType<T>,
  options?: { maxTokens?: number; temperature?: number }
): Promise<{ data: T; model: string }> {
  const { text, model } = await runLlmText(env, messages, options);
  const cleaned = stripJsonFences(text);

  const tryParse = (raw: string): T => {
    const obj: unknown = JSON.parse(raw);
    return schema.parse(obj);
  };

  try {
    return { data: tryParse(cleaned), model };
  } catch {
    // Try extracting the outermost JSON object block
    const firstBrace = cleaned.indexOf("{");
    const lastBrace = cleaned.lastIndexOf("}");
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      try {
        return { data: tryParse(cleaned.slice(firstBrace, lastBrace + 1)), model };
      } catch (err) {
        console.error(
          JSON.stringify({
            event: "llm_json_parse_failed",
            model,
            preview: cleaned.slice(0, 300),
            error: err instanceof Error ? err.message : String(err),
          })
        );
      }
    }
    throw new AiServiceError(
      "AI повернув некоректний формат відповіді. Спробуй ще раз.",
      502
    );
  }
}

export interface SttResult {
  text: string;
  wordCount: number;
  vtt?: string;
}

export async function transcribeAudio(
  env: AppEnv,
  audioBuffer: ArrayBuffer
): Promise<SttResult> {
  if (!env.AI) {
    throw new AiServiceError("Workers AI binding не підключено.");
  }

  const base64Audio = arrayBufferToBase64(audioBuffer);
  try {
    const res = (await env.AI.run(WHISPER_MODEL as Parameters<Ai["run"]>[0], {
      audio: base64Audio,
      language: "de",
      task: "transcribe",
      vad_filter: true,
    } as Record<string, unknown>)) as {
      text?: string;
      vtt?: string;
      transcription_info?: { duration?: number };
      word_count?: number;
    };

    const text = (res.text ?? "").trim();
    const wordCount =
      res.word_count ?? (text ? text.split(/\s+/).filter(Boolean).length : 0);
    return { text, wordCount, vtt: res.vtt };
  } catch (err) {
    console.error(
      JSON.stringify({
        event: "stt_failed",
        model: WHISPER_MODEL,
        error: err instanceof Error ? err.message : String(err),
      })
    );
    throw new AiServiceError(
      "Не вдалося розпізнати голос через Workers AI (Whisper). Можна ввести текст вручну або спробувати після деплою."
    );
  }
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function voiceToLang(voice: string): string {
  if (voice.startsWith("de-AT")) return "de-AT";
  if (voice.startsWith("de-CH")) return "de-CH";
  return "de-DE";
}

export type TtsResponse =
  | { mode: "audio"; audio: ArrayBuffer; contentType: string; cached: boolean }
  | { mode: "browser_tts"; text: string; lang: string; rate: number };

export async function synthesizeSpeech(
  env: AppEnv,
  text: string,
  voice = "de-DE-KatjaNeural",
  rate = 0.95
): Promise<TtsResponse> {
  const safeRate = Math.min(1.4, Math.max(0.7, rate));
  const lang = voiceToLang(voice);

  if (!env.AZURE_SPEECH_KEY || !env.AZURE_SPEECH_REGION) {
    return { mode: "browser_tts", text, lang, rate: safeRate };
  }

  const ratePct = Math.round((safeRate - 1) * 100);
  const rateAttr = ratePct >= 0 ? `+${ratePct}%` : `${ratePct}%`;
  const cacheKey = `tts-cache/${await sha256Hex(`${voice}|${rateAttr}|${text}`)}.mp3`;

  if (env.AUDIO_BUCKET) {
    const cached = await env.AUDIO_BUCKET.get(cacheKey);
    if (cached) {
      return {
        mode: "audio",
        audio: await cached.arrayBuffer(),
        contentType: "audio/mpeg",
        cached: true,
      };
    }
  }

  const ssml = `<speak version="1.0" xml:lang="${lang}"><voice name="${escapeXml(
    voice
  )}"><prosody rate="${rateAttr}">${escapeXml(text)}</prosody></voice></speak>`;

  const endpoint = `https://${env.AZURE_SPEECH_REGION}.tts.speech.microsoft.com/cognitiveservices/v1`;
  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Ocp-Apim-Subscription-Key": env.AZURE_SPEECH_KEY,
      "Content-Type": "application/ssml+xml",
      "X-Microsoft-OutputFormat": "audio-16khz-64kbitrate-mono-mp3",
      "User-Agent": "DeutschSprint",
    },
    body: ssml,
  });

  if (!res.ok) {
    console.error(
      JSON.stringify({
        event: "azure_tts_failed",
        status: res.status,
      })
    );
    return { mode: "browser_tts", text, lang, rate: safeRate };
  }

  const audio = await res.arrayBuffer();
  if (env.AUDIO_BUCKET) {
    await env.AUDIO_BUCKET.put(cacheKey, audio, {
      httpMetadata: { contentType: "audio/mpeg" },
    });
  }

  return { mode: "audio", audio, contentType: "audio/mpeg", cached: false };
}
