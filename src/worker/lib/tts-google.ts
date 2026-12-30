import type { TtsUsagePayload } from "../../shared/types";
import { sha256Hex } from "../middleware/auth";

// Strict 10% safety buffer below Google Cloud Chirp 3: HD's 1,000,000 free chars/month
export const GOOGLE_TTS_MONTHLY_LIMIT = 900_000;
// Soft budget for shared MP3 cache inside D1 Free's 500 MB database limit
export const TTS_CACHE_BUDGET_BYTES = 60 * 1024 * 1024;
// Safe margin under D1's 2 MB max BLOB per row
export const MAX_TTS_CACHE_ROW_BYTES = 1_500_000;
// EU regional endpoint for lower latency from WEUR Workers
export const GOOGLE_TTS_ENDPOINT =
  "https://eu-texttospeech.googleapis.com/v1/text:synthesize";

export function getMonthKeyUtc(date: Date = new Date()): string {
  return date.toISOString().slice(0, 7);
}

/**
 * Counts logical Unicode characters (matching Google Cloud TTS billing rules).
 */
export function countTtsChars(text: string): number {
  return Array.from(text).length;
}

/**
 * Resolves any stored voice ID (including legacy de-DE-KatjaNeural) to a
 * Google Cloud Chirp 3: HD Germany German voice.
 */
export function resolveGoogleChirpVoice(voice: string): string {
  if (voice.startsWith("de-DE-Chirp3-HD-")) {
    return voice;
  }
  return "de-DE-Chirp3-HD-Aoede";
}

export async function buildTtsCacheKey(
  provider: string,
  voice: string,
  rate: number,
  text: string
): Promise<string> {
  const normalized = text.trim().replace(/\s+/g, " ");
  return sha256Hex(`${provider}|${voice}|${rate.toFixed(2)}|${normalized}`);
}

export function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.includes(",") ? b64.split(",")[1] : b64;
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function getTtsUsage(
  db: D1Database,
  now: Date = new Date()
): Promise<TtsUsagePayload> {
  const month = getMonthKeyUtc(now);
  try {
    const [usageRow, cacheRow] = await Promise.all([
      db
        .prepare(
          "SELECT chars_used, chars_limit FROM tts_monthly_usage WHERE month_key = ?"
        )
        .bind(month)
        .first<{ chars_used: number; chars_limit: number }>(),
      db
        .prepare(
          "SELECT COUNT(*) as cnt, COALESCE(SUM(byte_size), 0) as total FROM tts_cache"
        )
        .first<{ cnt: number; total: number }>(),
    ]);

    const usedChars = usageRow?.chars_used ?? 0;
    const limitChars = usageRow?.chars_limit ?? GOOGLE_TTS_MONTHLY_LIMIT;
    const pct =
      limitChars > 0
        ? Math.min(100, Number(((usedChars / limitChars) * 100).toFixed(1)))
        : 0;

    return {
      month,
      usedChars,
      limitChars,
      pct,
      limitReached: usedChars >= limitChars,
      cachedItems: cacheRow?.cnt ?? 0,
      cacheBytes: cacheRow?.total ?? 0,
    };
  } catch {
    return {
      month,
      usedChars: 0,
      limitChars: GOOGLE_TTS_MONTHLY_LIMIT,
      pct: 0,
      limitReached: false,
      cachedItems: 0,
      cacheBytes: 0,
    };
  }
}

export interface ReserveResult {
  allowed: boolean;
  crossed80: boolean;
  crossed100: boolean;
  usage: TtsUsagePayload;
}

/**
 * Atomically reserves `charCount` characters against the monthly hard cap in D1.
 * Prevents concurrent requests from ever racing past the 900,000-character free-tier guard.
 */
export async function reserveTtsChars(
  db: D1Database,
  charCount: number,
  now: Date = new Date(),
  limitOverride = GOOGLE_TTS_MONTHLY_LIMIT
): Promise<ReserveResult> {
  const month = getMonthKeyUtc(now);
  const nowIso = now.toISOString();

  await db
    .prepare(
      `INSERT OR IGNORE INTO tts_monthly_usage
       (month_key, chars_used, chars_limit, warned_80, warned_100, updated_at)
       VALUES (?, 0, ?, 0, 0, ?)`
    )
    .bind(month, limitOverride, nowIso)
    .run();

  const reserveRes = await db
    .prepare(
      `UPDATE tts_monthly_usage
       SET chars_used = chars_used + ?, updated_at = ?
       WHERE month_key = ? AND chars_used + ? <= chars_limit`
    )
    .bind(charCount, nowIso, month, charCount)
    .run();

  const changes = reserveRes.meta?.changes ?? 0;

  if (changes === 0) {
    const warn100Res = await db
      .prepare(
        `UPDATE tts_monthly_usage
         SET warned_100 = 1, updated_at = ?
         WHERE month_key = ? AND warned_100 = 0`
      )
      .bind(nowIso, month)
      .run();
    const usage = await getTtsUsage(db, now);
    return {
      allowed: false,
      crossed80: false,
      crossed100: (warn100Res.meta?.changes ?? 0) > 0,
      usage: { ...usage, limitReached: true },
    };
  }

  const usage = await getTtsUsage(db, now);
  let crossed80 = false;
  if (usage.usedChars >= Math.floor(usage.limitChars * 0.8)) {
    const warn80Res = await db
      .prepare(
        `UPDATE tts_monthly_usage
         SET warned_80 = 1, updated_at = ?
         WHERE month_key = ? AND warned_80 = 0`
      )
      .bind(nowIso, month)
      .run();
    crossed80 = (warn80Res.meta?.changes ?? 0) > 0;
  }

  return {
    allowed: true,
    crossed80,
    crossed100: false,
    usage,
  };
}

export async function refundTtsChars(
  db: D1Database,
  charCount: number,
  now: Date = new Date()
): Promise<void> {
  const month = getMonthKeyUtc(now);
  try {
    await db
      .prepare(
        `UPDATE tts_monthly_usage
         SET chars_used = MAX(0, chars_used - ?), updated_at = ?
         WHERE month_key = ?`
      )
      .bind(charCount, now.toISOString(), month)
      .run();
  } catch {
    // ignore refund errors
  }
}

export async function getCachedTtsAudio(
  db: D1Database,
  cacheKey: string
): Promise<{ data: Uint8Array; contentType: string; provider: string } | null> {
  try {
    const row = await db
      .prepare(
        "SELECT provider, content_type, data FROM tts_cache WHERE cache_key = ?"
      )
      .bind(cacheKey)
      .first<{
        provider: string;
        content_type: string;
        data: ArrayBuffer | Uint8Array | number[];
      }>();
    if (!row) return null;

    let bytes: Uint8Array;
    if (row.data instanceof Uint8Array) {
      bytes = row.data;
    } else if (row.data instanceof ArrayBuffer) {
      bytes = new Uint8Array(row.data);
    } else if (Array.isArray(row.data)) {
      bytes = new Uint8Array(row.data);
    } else {
      return null;
    }

    // Touch LRU timestamp (best-effort)
    await db
      .prepare("UPDATE tts_cache SET last_used_at = ? WHERE cache_key = ?")
      .bind(new Date().toISOString(), cacheKey)
      .run()
      .catch(() => null);

    return {
      data: bytes,
      contentType: row.content_type || "audio/mpeg",
      provider: row.provider || "google",
    };
  } catch {
    return null;
  }
}

export async function putCachedTtsAudio(
  db: D1Database,
  entry: {
    cacheKey: string;
    provider: string;
    voiceName: string;
    speakingRate: number;
    charCount: number;
    contentType: string;
    data: Uint8Array;
  }
): Promise<void> {
  if (entry.data.byteLength === 0 || entry.data.byteLength > MAX_TTS_CACHE_ROW_BYTES) {
    return;
  }

  try {
    const stats = await db
      .prepare("SELECT COALESCE(SUM(byte_size), 0) as total FROM tts_cache")
      .first<{ total: number }>();

    const currentBytes = stats?.total ?? 0;
    if (currentBytes + entry.data.byteLength > TTS_CACHE_BUDGET_BYTES) {
      const { results: oldest } = await db
        .prepare(
          `SELECT cache_key, byte_size FROM tts_cache
           ORDER BY last_used_at ASC
           LIMIT 40`
        )
        .all<{ cache_key: string; byte_size: number }>();

      let freed = 0;
      const toDelete: string[] = [];
      for (const row of oldest) {
        toDelete.push(row.cache_key);
        freed += row.byte_size;
        if (currentBytes - freed + entry.data.byteLength <= TTS_CACHE_BUDGET_BYTES * 0.85) {
          break;
        }
      }
      if (toDelete.length > 0) {
        await db.batch(
          toDelete.map((key) =>
            db.prepare("DELETE FROM tts_cache WHERE cache_key = ?").bind(key)
          )
        );
      }
    }

    const nowIso = new Date().toISOString();
    await db
      .prepare(
        `INSERT OR REPLACE INTO tts_cache
         (cache_key, provider, voice_name, speaking_rate, char_count, byte_size, content_type, data, created_at, last_used_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        entry.cacheKey,
        entry.provider,
        entry.voiceName,
        entry.speakingRate,
        entry.charCount,
        entry.data.byteLength,
        entry.contentType,
        entry.data,
        nowIso,
        nowIso
      )
      .run();
  } catch {
    // Non-fatal: playback still succeeds even if cache write fails
  }
}

/**
 * Appends MPEG-2 Layer III (24kHz, 32kbps, mono) silent frames (96 bytes / 24ms each)
 * so mobile/Bluetooth audio stacks never chop off short trailing German words.
 */
export function appendMp3SilenceTail(
  mp3Bytes: Uint8Array,
  frameCount = 16
): Uint8Array {
  const FRAME_SIZE = 96;
  const tailLength = frameCount * FRAME_SIZE;
  const out = new Uint8Array(mp3Bytes.byteLength + tailLength);
  out.set(mp3Bytes, 0);

  for (let i = 0; i < frameCount; i++) {
    const offset = mp3Bytes.byteLength + i * FRAME_SIZE;
    // MPEG-2 Layer III, no CRC, 32 kbps, 24000 Hz, mono
    out[offset] = 0xff;
    out[offset + 1] = 0xf3;
    out[offset + 2] = 0x44;
    out[offset + 3] = 0xc4;
    // Remaining 92 bytes are already zero-filled digital silence
  }
  return out;
}

export async function callGoogleChirp3Api(
  apiKey: string,
  text: string,
  voiceName: string,
  rate: number
): Promise<Uint8Array | null> {
  try {
    const res = await fetch(GOOGLE_TTS_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "X-Goog-Api-Key": apiKey,
      },
      body: JSON.stringify({
        input: { text },
        voice: {
          languageCode: "de-DE",
          name: voiceName,
        },
        audioConfig: {
          audioEncoding: "MP3",
          sampleRateHertz: 24000,
          speakingRate: Math.min(1.5, Math.max(0.65, rate)),
        },
      }),
    });

    if (!res.ok) {
      console.error(
        JSON.stringify({
          event: "google_tts_failed",
          status: res.status,
          voiceName,
        })
      );
      return null;
    }

    const json = (await res.json()) as { audioContent?: string };
    if (!json.audioContent) {
      console.error(JSON.stringify({ event: "google_tts_empty_audio" }));
      return null;
    }

    return appendMp3SilenceTail(base64ToBytes(json.audioContent));
  } catch (err) {
    console.error(
      JSON.stringify({
        event: "google_tts_network_error",
        error: err instanceof Error ? err.message : String(err),
      })
    );
    return null;
  }
}
