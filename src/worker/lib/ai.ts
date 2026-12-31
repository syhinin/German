import { z } from "zod";
import type { AppEnv } from "../types";
import type { TtsUsagePayload } from "../../shared/types";
import { sha256Hex } from "../middleware/auth";
import { stripJsonFences } from "./bridge-schema";
import { formatTextForTtsSpeech } from "../../shared/tts-sanitize";
import { normalizeReminderSettings } from "./reminders";
import {
  buildTtsCacheKey,
  callGoogleChirp3Api,
  countTtsChars,
  getCachedTtsAudio,
  putCachedTtsAudio,
  refundTtsChars,
  reserveTtsChars,
  resolveGoogleChirpVoice,
} from "./tts-google";

// Fast 8B model for latency-sensitive contextual dictionary lookups
const FAST_LLM = "@cf/meta/llama-3.1-8b-instruct-fast";
// Non-thinking Llama 3.3 is primary for reliable structured JSON output without reasoning-token truncation.
const PRIMARY_LLM = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const FALLBACK_LLM = "@cf/google/gemma-4-26b-a4b-it";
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

function stripThinkingTags(text: string): string {
  return text
    .replace(/<thought>[\s\S]*?<\/thought>/gi, "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .trim();
}

/**
 * Escapes raw literal newlines/carriage returns/tabs ONLY inside double-quoted
 * JSON string literals (respecting escaped quotes and backslashes).
 */
function escapeRawControlCharsInJsonStrings(input: string): string {
  let out = "";
  let inString = false;
  let escaped = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inString) {
      if (escaped) {
        out += ch;
        escaped = false;
      } else if (ch === "\\") {
        out += ch;
        escaped = true;
      } else if (ch === "\"") {
        out += ch;
        inString = false;
      } else if (ch === "\n") {
        out += "\\n";
      } else if (ch === "\r") {
        out += "\\r";
      } else if (ch === "\t") {
        out += "\\t";
      } else {
        out += ch;
      }
    } else {
      out += ch;
      if (ch === "\"") inString = true;
    }
  }
  return out;
}

export function parseLlmJsonString(raw: string): unknown {
  const withoutThinking = stripThinkingTags(raw);
  const cleaned = stripJsonFences(withoutThinking);

  try {
    return JSON.parse(cleaned);
  } catch {
    // Fall through to outermost object extraction & control-char repair
  }

  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  const candidate =
    firstBrace >= 0 && lastBrace > firstBrace
      ? cleaned.slice(firstBrace, lastBrace + 1)
      : cleaned;

  try {
    return JSON.parse(candidate);
  } catch {
    const repaired = escapeRawControlCharsInJsonStrings(candidate);
    return JSON.parse(repaired);
  }
}

function extractLlmText(result: unknown): string {
  let raw = "";
  if (typeof result === "string") {
    raw = result;
  } else if (result && typeof result === "object") {
    const rec = result as {
      response?: unknown;
      choices?: Array<{ message?: { content?: unknown }; text?: unknown }>;
    };
    const choiceContent = rec.choices?.[0]?.message?.content;
    if (typeof choiceContent === "string") {
      raw = choiceContent;
    } else if (Array.isArray(choiceContent)) {
      const textParts = choiceContent
        .map((p) =>
          p && typeof p === "object" && "text" in p && typeof (p as { text?: unknown }).text === "string"
            ? (p as { text: string }).text
            : ""
        )
        .filter(Boolean);
      if (textParts.length > 0) raw = textParts.join("\n");
    } else if (typeof rec.choices?.[0]?.text === "string") {
      raw = rec.choices[0].text;
    } else if (typeof rec.response === "string") {
      raw = rec.response;
    } else if (rec.response && typeof rec.response === "object") {
      return JSON.stringify(rec.response);
    }
  }

  const cleaned = stripThinkingTags(raw);
  if (!cleaned) {
    throw new AiServiceError("Неочікувана або порожня відповідь від Workers AI LLM.");
  }
  return cleaned;
}

async function runSingleLlmModel(
  env: AppEnv,
  model: string,
  messages: ChatMessage[],
  options: { maxTokens: number; temperature: number; jsonMode: boolean }
): Promise<string> {
  const tokenBudget =
    model === FALLBACK_LLM
      ? Math.max(options.maxTokens * 2, 2048)
      : options.maxTokens;

  const basePayload: Record<string, unknown> = {
    messages,
    max_completion_tokens: tokenBudget,
    max_tokens: tokenBudget,
    temperature: options.temperature,
  };

  if (options.jsonMode) {
    try {
      const res = await env.AI.run(model as Parameters<Ai["run"]>[0], {
        ...basePayload,
        response_format: { type: "json_object" },
      });
      return extractLlmText(res);
    } catch (jsonModeErr) {
      console.error(
        JSON.stringify({
          event: "llm_json_mode_retry_plain",
          model,
          error: jsonModeErr instanceof Error ? jsonModeErr.message : String(jsonModeErr),
        })
      );
    }
  }

  const res = await env.AI.run(model as Parameters<Ai["run"]>[0], basePayload);
  return extractLlmText(res);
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

  try {
    const text = await runSingleLlmModel(env, PRIMARY_LLM, messages, {
      maxTokens,
      temperature,
      jsonMode: false,
    });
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
      const text = await runSingleLlmModel(env, FALLBACK_LLM, messages, {
        maxTokens,
        temperature,
        jsonMode: false,
      });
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
  options?: { maxTokens?: number; temperature?: number; fast?: boolean }
): Promise<{ data: T; model: string }> {
  if (!env.AI) {
    throw new AiServiceError("Workers AI binding не підключено.");
  }

  const maxTokens = options?.maxTokens ?? 900;
  const temperature = options?.temperature ?? 0.6;
  const models = options?.fast
    ? [FAST_LLM, PRIMARY_LLM]
    : [PRIMARY_LLM, FALLBACK_LLM];
  let hadFormatFailure = false;

  for (const model of models) {
    let rawText: string;
    try {
      rawText = await runSingleLlmModel(env, model, messages, {
        maxTokens,
        temperature,
        jsonMode: true,
      });
    } catch (callErr) {
      console.error(
        JSON.stringify({
          event: "llm_json_call_failed",
          model,
          error: callErr instanceof Error ? callErr.message : String(callErr),
        })
      );
      continue;
    }

    try {
      const obj = parseLlmJsonString(rawText);
      const data = schema.parse(obj);
      return { data, model };
    } catch (parseErr) {
      hadFormatFailure = true;
      console.error(
        JSON.stringify({
          event: "llm_json_attempt_failed",
          model,
          preview: rawText.slice(0, 300),
          error: parseErr instanceof Error ? parseErr.message : String(parseErr),
        })
      );
    }
  }

  if (hadFormatFailure) {
    throw new AiServiceError(
      "AI повернув некоректний формат відповіді. Спробуй ще раз.",
      502
    );
  }
  throw new AiServiceError(
    "Workers AI тимчасово недоступний. У локальному режимі увійди через `wrangler login` або задеплой на Cloudflare.",
    503
  );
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

function voiceToLang(): string {
  return "de-DE";
}

export type TtsResponse =
  | {
      mode: "audio";
      audio: ArrayBuffer;
      contentType: string;
      cached: boolean;
      provider: "google" | "azure";
    }
  | {
      mode: "limit_reached";
      text: string;
      lang: string;
      rate: number;
      messageUk: string;
      usage: TtsUsagePayload;
    }
  | { mode: "browser_tts"; text: string; lang: string; rate: number };

async function notifyOwnerTtsAlert(env: AppEnv, text: string): Promise<void> {
  if (!env.TELEGRAM_BOT_TOKEN) return;
  try {
    const owner = await env.DB.prepare(
      "SELECT telegram_chat_id, reminders_json FROM user_profile WHERE id = 'owner'"
    ).first<{ telegram_chat_id: string | null; reminders_json?: string }>();
    if (!owner?.telegram_chat_id) return;

    const reminders = normalizeReminderSettings(owner.reminders_json);
    if (!reminders.enabled || !reminders.tts_alerts_enabled) return;

    await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: owner.telegram_chat_id,
        text,
        parse_mode: "HTML",
      }),
    });
  } catch {
    // non-fatal alert failure
  }
}

export async function synthesizeSpeech(
  env: AppEnv,
  rawText: string,
  voice = "de-DE-Chirp3-HD-Aoede",
  rate = 0.95
): Promise<TtsResponse> {
  const text = formatTextForTtsSpeech(rawText);
  const safeRate = Math.min(1.4, Math.max(0.7, rate));
  const lang = voiceToLang();

  // 1) Google Cloud Chirp 3: HD with D1 shared cache & strict 900,000 chars/month guard
  if (env.GOOGLE_TTS_API_KEY) {
    const googleVoice = resolveGoogleChirpVoice(voice);
    const cacheKey = await buildTtsCacheKey("google", googleVoice, safeRate, text);

    // Cache hits consume 0 chars and keep working even if monthly free quota is reached
    const cached = await getCachedTtsAudio(env.DB, cacheKey);
    if (cached) {
      return {
        mode: "audio",
        audio: cached.data.buffer.slice(
          cached.data.byteOffset,
          cached.data.byteOffset + cached.data.byteLength
        ) as ArrayBuffer,
        contentType: cached.contentType,
        cached: true,
        provider: "google",
      };
    }

    const charCount = countTtsChars(text);
    const reservation = await reserveTtsChars(env.DB, charCount);

    if (!reservation.allowed) {
      if (reservation.crossed100) {
        await notifyOwnerTtsAlert(
          env,
          `⚠️ <b>Google TTS: місячний ліміт вичерпано</b>\n` +
            `Використано: <b>${reservation.usage.usedChars.toLocaleString("uk-UA")} / ${reservation.usage.limitChars.toLocaleString("uk-UA")}</b> символів.\n` +
            `Нові виклики Google API заблоковано до 1-го числа (0 списань). Увімкнено резервний Browser TTS; кешовані фрази продовжують працювати.`
        );
      }
      return {
        mode: "limit_reached",
        text,
        lang,
        rate: safeRate,
        messageUk:
          "Місячний безкоштовний ліміт Google TTS вичерпано (900 000 симв.). До 1-го числа працює резервне озвучення браузера.",
        usage: reservation.usage,
      };
    }

    if (reservation.crossed80) {
      await notifyOwnerTtsAlert(
        env,
        `ℹ️ <b>Google TTS: використано 80% місячного ліміту</b>\n` +
          `Поточно: <b>${reservation.usage.usedChars.toLocaleString("uk-UA")} / ${reservation.usage.limitChars.toLocaleString("uk-UA")}</b> символів (${reservation.usage.pct}%).\n` +
          `На 900 000 симв. Google API автоматично зупиниться (безкоштовний ліміт Google — 1 000 000).`
      );
    }

    const mp3Bytes = await callGoogleChirp3Api(
      env.GOOGLE_TTS_API_KEY,
      text,
      googleVoice,
      safeRate
    );

    if (mp3Bytes) {
      await putCachedTtsAudio(env.DB, {
        cacheKey,
        provider: "google",
        voiceName: googleVoice,
        speakingRate: safeRate,
        charCount,
        contentType: "audio/mpeg",
        data: mp3Bytes,
      });

      return {
        mode: "audio",
        audio: mp3Bytes.buffer.slice(
          mp3Bytes.byteOffset,
          mp3Bytes.byteOffset + mp3Bytes.byteLength
        ) as ArrayBuffer,
        contentType: "audio/mpeg",
        cached: false,
        provider: "google",
      };
    }

    // Google HTTP error: refund reserved chars immediately
    await refundTtsChars(env.DB, charCount);
  }

  // 2) Optional Azure TTS fallback
  if (!env.AZURE_SPEECH_KEY || !env.AZURE_SPEECH_REGION) {
    return { mode: "browser_tts", text, lang, rate: safeRate };
  }

  const azureVoice = voice.startsWith("de-DE-Chirp3-HD-")
    ? "de-DE-KatjaNeural"
    : voice;
  const ratePct = Math.round((safeRate - 1) * 100);
  const rateAttr = ratePct >= 0 ? `+${ratePct}%` : `${ratePct}%`;
  const cacheKey = `tts-cache/${await sha256Hex(`${azureVoice}|${rateAttr}|${text}`)}.mp3`;

  if (env.AUDIO_BUCKET) {
    const cached = await env.AUDIO_BUCKET.get(cacheKey);
    if (cached) {
      return {
        mode: "audio",
        audio: await cached.arrayBuffer(),
        contentType: "audio/mpeg",
        cached: true,
        provider: "azure",
      };
    }
  }

  const ssml = `<speak version="1.0" xml:lang="${lang}"><voice name="${escapeXml(
    azureVoice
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

  return {
    mode: "audio",
    audio,
    contentType: "audio/mpeg",
    cached: false,
    provider: "azure",
  };
}
