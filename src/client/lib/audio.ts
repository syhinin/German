import { apiFetch, getAuthHeaders } from "./api";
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

let currentAudio: HTMLAudioElement | null = null;

export function stopSpeaking(): void {
  if (currentAudio) {
    currentAudio.pause();
    currentAudio = null;
  }
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    window.speechSynthesis.cancel();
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

function speakWithBrowser(text: string, lang: string, rate: number): void {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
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

  window.speechSynthesis.speak(utter);
}

export async function speakGerman(
  text: string,
  options?: { voice?: TtsVoice; rate?: number }
): Promise<"google" | "azure" | "browser" | "limit_reached"> {
  stopSpeaking();
  try {
    const res = await fetch("/api/voice/tts", {
      method: "POST",
      headers: {
        ...getAuthHeaders(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        text,
        voice: options?.voice,
        rate: options?.rate,
      }),
    });

    const contentType = res.headers.get("content-type") ?? "";
    const ttsModeHeader = res.headers.get("x-tts-mode") ?? "";
    if (res.ok && contentType.includes("audio/")) {
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      currentAudio = audio;
      audio.onended = () => URL.revokeObjectURL(url);
      audio.onerror = () => URL.revokeObjectURL(url);
      await audio.play();
      return ttsModeHeader.startsWith("google") ? "google" : "azure";
    }

    if (res.ok) {
      const data = (await res.json()) as
        | { mode: "browser_tts"; text: string; lang: string; rate: number }
        | { mode: "limit_reached"; text: string; lang: string; rate: number; messageUk: string };
      if (data.mode === "limit_reached") {
        ttsNoticeListener?.(data.messageUk);
        speakWithBrowser(data.text, data.lang, data.rate);
        return "limit_reached";
      }
      speakWithBrowser(data.text, data.lang, data.rate);
      return "browser";
    }
  } catch {
    // Graceful fallback to browser TTS
  }

  speakWithBrowser(text, options?.voice?.slice(0, 5) ?? "de-DE", options?.rate ?? 0.92);
  return "browser";
}
