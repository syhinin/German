import { apiFetch, getAuthHeaders } from "./api";
import { sanitizeTextForTts } from "../../shared/tts-sanitize";
import type { TtsVoice } from "../../shared/types";

function pickRecorderMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return undefined;
}

export class AudioRecorder {
  private mediaRecorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: Blob[] = [];
  private startedAt = 0;

  async start(options?: { bitsPerSecond?: number }): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("Цей браузер не підтримує запис з мікрофона.");
    }
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mimeType = pickRecorderMimeType();
    const audioBitsPerSecond = options?.bitsPerSecond ?? 16000; // ~120 KB/min, ideal for D1 BLOBs
    this.chunks = [];
    this.startedAt = Date.now();
    this.mediaRecorder = mimeType
      ? new MediaRecorder(this.stream, { mimeType, audioBitsPerSecond })
      : new MediaRecorder(this.stream, { audioBitsPerSecond });

    this.mediaRecorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        this.chunks.push(ev.data);
      }
    };
    this.mediaRecorder.start(250);
  }

  async stop(): Promise<{ blob: Blob; durationMs: number }> {
    return new Promise((resolve, reject) => {
      const rec = this.mediaRecorder;
      if (!rec) {
        reject(new Error("Запис не активний."));
        return;
      }

      rec.onstop = () => {
        const type = rec.mimeType || "audio/webm";
        const blob = new Blob(this.chunks, { type });
        const durationMs = Date.now() - this.startedAt;
        this.cleanup();
        resolve({ blob, durationMs });
      };

      rec.onerror = () => {
        this.cleanup();
        reject(new Error("Помилка запису аудіо."));
      };

      rec.stop();
    });
  }

  cancel(): void {
    try {
      if (this.mediaRecorder && this.mediaRecorder.state !== "inactive") {
        this.mediaRecorder.stop();
      }
    } catch {
      // ignore
    }
    this.cleanup();
  }

  private cleanup(): void {
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    this.mediaRecorder = null;
    this.chunks = [];
  }
}

export async function transcribeBlob(
  blob: Blob
): Promise<{ text: string; wordCount: number }> {
  const ext = blob.type.includes("mp4") ? "mp4" : blob.type.includes("ogg") ? "ogg" : "webm";
  const form = new FormData();
  form.append("audio", blob, `recording.${ext}`);
  return apiFetch<{ text: string; wordCount: number }>("/api/voice/stt", {
    method: "POST",
    body: form,
  });
}

export type AudioPlaybackState = "idle" | "loading" | "playing" | "paused";

let currentAudio: HTMLAudioElement | null = null;
let currentAudioUrl: string | null = null;
let activeTtsAbort: AbortController | null = null;
let speakSeq = 0;

// In-memory LRU Blob cache so repeated/preloaded phrases play instantly (<10ms, 0 extra requests)
const MAX_AUDIO_CACHE_ENTRIES = 60;
const ttsBlobCache = new Map<string, Blob>();
const pendingPreloads = new Map<string, Promise<Blob | null>>();

function buildClientTtsKey(text: string, voice?: TtsVoice, rate?: number): string {
  const safeRate = Math.min(1.4, Math.max(0.7, rate ?? 0.92)).toFixed(2);
  return `${voice ?? "default"}|${safeRate}|${text}`;
}

function storeBlobInCache(key: string, blob: Blob): void {
  if (ttsBlobCache.has(key)) {
    ttsBlobCache.delete(key);
  }
  ttsBlobCache.set(key, blob);
  while (ttsBlobCache.size > MAX_AUDIO_CACHE_ENTRIES) {
    const oldestKey = ttsBlobCache.keys().next().value;
    if (oldestKey !== undefined) {
      ttsBlobCache.delete(oldestKey);
    } else {
      break;
    }
  }
}

export function clearAudioCache(): void {
  ttsBlobCache.clear();
  pendingPreloads.clear();
}

const audioStateListeners = new Set<(state: AudioPlaybackState) => void>();
let lastAudioState: AudioPlaybackState = "idle";

function emitAudioState(state: AudioPlaybackState): void {
  if (lastAudioState === state) return;
  lastAudioState = state;
  audioStateListeners.forEach((cb) => cb(state));
}

export function onAudioStateChange(cb: (state: AudioPlaybackState) => void): () => void {
  audioStateListeners.add(cb);
  cb(lastAudioState);
  return () => {
    audioStateListeners.delete(cb);
  };
}

export function stopSpeaking(): void {
  speakSeq++;
  if (activeTtsAbort) {
    activeTtsAbort.abort();
    activeTtsAbort = null;
  }
  if (currentAudio) {
    currentAudio.onended = null;
    currentAudio.onerror = null;
    currentAudio.pause();
    currentAudio = null;
  }
  if (currentAudioUrl) {
    URL.revokeObjectURL(currentAudioUrl);
    currentAudioUrl = null;
  }
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
  emitAudioState("idle");
}

export function pauseSpeaking(): void {
  if (currentAudio && !currentAudio.paused) {
    currentAudio.pause();
    emitAudioState("paused");
    return;
  }
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    if (window.speechSynthesis.speaking && !window.speechSynthesis.paused) {
      window.speechSynthesis.pause();
      emitAudioState("paused");
    }
  }
}

export async function resumeSpeaking(): Promise<void> {
  if (currentAudio && currentAudio.paused) {
    emitAudioState("playing");
    try {
      await currentAudio.play();
    } catch {
      emitAudioState("paused");
    }
    return;
  }
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    if (window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
      emitAudioState("playing");
    }
  }
}

export async function togglePauseSpeaking(): Promise<void> {
  if (lastAudioState === "playing") {
    pauseSpeaking();
  } else if (lastAudioState === "paused") {
    await resumeSpeaking();
  }
}

let ttsNoticeListener: ((message: string) => void) | null = null;
export function onTtsNotice(cb: (message: string) => void): () => void {
  ttsNoticeListener = cb;
  return () => {
    if (ttsNoticeListener === cb) ttsNoticeListener = null;
  };
}

function scoreGermanBrowserVoice(voice: SpeechSynthesisVoice, targetLang: string): number {
  const lang = voice.lang.toLowerCase();
  if (!lang.startsWith("de")) return -1;
  let score = lang === targetLang.toLowerCase() ? 10 : 5;
  const name = voice.name.toLowerCase();
  if (name.includes("natural")) score += 40;
  if (name.includes("online")) score += 30;
  if (name.includes("google deutsch")) score += 28;
  if (name.includes("enhanced") || name.includes("premium")) score += 25;
  if (name.includes("siri")) score += 20;
  if (name.includes("anna") || name.includes("helena") || name.includes("katja") || name.includes("conrad")) {
    score += 12;
  }
  if (!voice.localService) score += 8;
  return score;
}

function speakWithBrowser(
  text: string,
  lang: string,
  rate: number,
  mySeq: number
): void {
  if (mySeq !== speakSeq) return;
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    emitAudioState("idle");
    return;
  }
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = lang;
  utter.rate = Math.min(1.3, Math.max(0.7, rate));

  const voices = window.speechSynthesis.getVoices();
  const best = voices
    .map((v) => ({ v, score: scoreGermanBrowserVoice(v, lang) }))
    .filter((item) => item.score >= 0)
    .sort((a, b) => b.score - a.score)[0]?.v;

  if (best) utter.voice = best;

  utter.onstart = () => {
    if (mySeq === speakSeq) emitAudioState("playing");
  };
  utter.onend = () => {
    if (mySeq === speakSeq) emitAudioState("idle");
  };
  utter.onerror = () => {
    if (mySeq === speakSeq) emitAudioState("idle");
  };

  window.speechSynthesis.speak(utter);
  emitAudioState("playing");
}

async function playAudioBlob(
  blob: Blob,
  mySeq: number,
  controller: AbortController | null
): Promise<boolean> {
  if (mySeq !== speakSeq || controller?.signal.aborted) {
    return false;
  }

  if (currentAudioUrl) {
    URL.revokeObjectURL(currentAudioUrl);
    currentAudioUrl = null;
  }

  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  currentAudio = audio;
  currentAudioUrl = url;
  if (controller && activeTtsAbort === controller) {
    activeTtsAbort = null;
  }

  const cleanup = (delayRevoke: boolean) => {
    if (currentAudio === audio) {
      currentAudio = null;
      if (currentAudioUrl === url) {
        currentAudioUrl = null;
      }
      emitAudioState("idle");
    }
    if (delayRevoke) {
      setTimeout(() => URL.revokeObjectURL(url), 200);
    } else {
      URL.revokeObjectURL(url);
    }
  };

  audio.onended = () => cleanup(true);
  audio.onerror = () => cleanup(false);
  emitAudioState("playing");
  try {
    await audio.play();
  } catch (err) {
    // Pausing or switching tracks immediately after play() throws AbortError; ignore cleanly.
    if (
      mySeq !== speakSeq ||
      audio.paused ||
      (err instanceof DOMException && err.name === "AbortError")
    ) {
      return mySeq === speakSeq;
    }
    throw err;
  }
  if (mySeq !== speakSeq) {
    audio.pause();
    cleanup(false);
    return false;
  }
  return true;
}

export async function preloadGermanAudio(
  text: string,
  options?: { voice?: TtsVoice; rate?: number }
): Promise<void> {
  const spokenText = sanitizeTextForTts(text);
  if (!spokenText) return;
  const cacheKey = buildClientTtsKey(spokenText, options?.voice, options?.rate);
  if (ttsBlobCache.has(cacheKey) || pendingPreloads.has(cacheKey)) {
    return;
  }

  const task = (async (): Promise<Blob | null> => {
    try {
      const res = await fetch("/api/voice/tts", {
        method: "POST",
        headers: {
          ...getAuthHeaders(),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          text: spokenText,
          voice: options?.voice,
          rate: options?.rate,
        }),
      });
      const contentType = res.headers.get("content-type") ?? "";
      if (res.ok && contentType.includes("audio/")) {
        const blob = await res.blob();
        storeBlobInCache(cacheKey, blob);
        return blob;
      }
      return null;
    } catch {
      return null;
    } finally {
      pendingPreloads.delete(cacheKey);
    }
  })();

  pendingPreloads.set(cacheKey, task);
  await task;
}

export async function speakGerman(
  text: string,
  options?: { voice?: TtsVoice; rate?: number }
): Promise<"google" | "azure" | "browser" | "limit_reached" | "cancelled"> {
  stopSpeaking();
  const mySeq = speakSeq;
  const spokenText = sanitizeTextForTts(text);
  if (!spokenText) {
    return "cancelled";
  }

  const cacheKey = buildClientTtsKey(spokenText, options?.voice, options?.rate);

  // 1) Instant playback from in-memory Blob cache (0 network latency!)
  const cachedBlob = ttsBlobCache.get(cacheKey);
  if (cachedBlob) {
    const played = await playAudioBlob(cachedBlob, mySeq, null);
    return played ? "google" : "cancelled";
  }

  // 2) Reuse an in-flight preload request if one exists
  const inflight = pendingPreloads.get(cacheKey);
  if (inflight) {
    emitAudioState("loading");
    const preloadedBlob = await inflight;
    if (mySeq !== speakSeq) return "cancelled";
    if (preloadedBlob) {
      const played = await playAudioBlob(preloadedBlob, mySeq, null);
      return played ? "google" : "cancelled";
    }
  }

  const controller = new AbortController();
  activeTtsAbort = controller;
  emitAudioState("loading");

  try {
    const res = await fetch("/api/voice/tts", {
      method: "POST",
      headers: {
        ...getAuthHeaders(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        text: spokenText,
        voice: options?.voice,
        rate: options?.rate,
      }),
      signal: controller.signal,
    });

    if (mySeq !== speakSeq || controller.signal.aborted) {
      return "cancelled";
    }

    const contentType = res.headers.get("content-type") ?? "";
    const ttsModeHeader = res.headers.get("x-tts-mode") ?? "";
    if (res.ok && contentType.includes("audio/")) {
      const blob = await res.blob();
      if (mySeq !== speakSeq || controller.signal.aborted) {
        return "cancelled";
      }
      storeBlobInCache(cacheKey, blob);
      const played = await playAudioBlob(blob, mySeq, controller);
      if (!played) return "cancelled";
      return ttsModeHeader.startsWith("google") ? "google" : "azure";
    }

    if (res.ok) {
      const data = (await res.json()) as
        | { mode: "browser_tts"; text: string; lang: string; rate: number }
        | { mode: "limit_reached"; text: string; lang: string; rate: number; messageUk: string };
      if (mySeq !== speakSeq || controller.signal.aborted) {
        return "cancelled";
      }
      if (activeTtsAbort === controller) {
        activeTtsAbort = null;
      }
      if (data.mode === "limit_reached") {
        ttsNoticeListener?.(data.messageUk);
        speakWithBrowser(sanitizeTextForTts(data.text), data.lang, data.rate, mySeq);
        return "limit_reached";
      }
      speakWithBrowser(sanitizeTextForTts(data.text), data.lang, data.rate, mySeq);
      return "browser";
    }
  } catch {
    if (mySeq !== speakSeq || controller.signal.aborted) {
      return "cancelled";
    }
    // Graceful fallback to browser TTS only if not superseded/aborted
  }

  if (mySeq !== speakSeq || controller.signal.aborted) {
    return "cancelled";
  }
  if (activeTtsAbort === controller) {
    activeTtsAbort = null;
  }
  speakWithBrowser(spokenText, options?.voice?.slice(0, 5) ?? "de-DE", options?.rate ?? 0.92, mySeq);
  return "browser";
}
