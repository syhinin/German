import type { AppEnv } from "../types";
import type { AudioStorageStats } from "../../shared/types";

// Safe margin under Cloudflare D1's 2 MB max BLOB/row limit
export const MAX_D1_AUDIO_BYTES = 1_500_000;
// Soft budget inside D1 Free's 500 MB per-database limit
export const D1_AUDIO_BUDGET_BYTES = 200 * 1024 * 1024;

export async function saveAudioBlob(
  env: AppEnv,
  userId: string,
  buffer: ArrayBuffer,
  contentType: string,
  isCheckpoint: boolean
): Promise<string> {
  if (buffer.byteLength === 0) {
    throw new Error("Порожній аудіофайл.");
  }

  const id = crypto.randomUUID();
  const nowIso = new Date().toISOString();

  // Optional R2 passthrough if user ever enables R2 later
  if (env.AUDIO_BUCKET) {
    await env.AUDIO_BUCKET.put(`audio/${userId}/${id}`, buffer, {
      httpMetadata: { contentType },
    });
    return `r2:${userId}:${id}`;
  }

  if (buffer.byteLength > MAX_D1_AUDIO_BYTES) {
    throw new Error(
      `Аудіо перевищує безпечний ліміт D1 (1.5 МБ). Поточний розмір: ${(
        buffer.byteLength / 1024 / 1024
      ).toFixed(2)} МБ.`
    );
  }

  // Soft auto-pruning: if nearing global 200 MB D1 budget, prune current user's oldest non-checkpoint blobs first
  const globalBytes = await getGlobalAudioBytes(env.DB);
  if (globalBytes + buffer.byteLength > D1_AUDIO_BUDGET_BYTES) {
    const targetBytes = D1_AUDIO_BUDGET_BYTES * 0.9;
    let freed = 0;
    const toDelete: string[] = [];

    const { results: userOldest } = await env.DB.prepare(
      `SELECT id, byte_size FROM audio_blobs
       WHERE user_id = ? AND is_checkpoint = 0
       ORDER BY created_at ASC
       LIMIT 20`
    )
      .bind(userId)
      .all<{ id: string; byte_size: number }>();

    for (const row of userOldest) {
      toDelete.push(row.id);
      freed += row.byte_size;
      if (globalBytes - freed + buffer.byteLength <= targetBytes) {
        break;
      }
    }

    if (globalBytes - freed + buffer.byteLength > targetBytes) {
      const { results: oldestGlobal } = await env.DB.prepare(
        `SELECT id, byte_size FROM audio_blobs
         WHERE user_id != ? AND is_checkpoint = 0
         ORDER BY created_at ASC
         LIMIT 20`
      )
        .bind(userId)
        .all<{ id: string; byte_size: number }>();

      for (const row of oldestGlobal) {
        toDelete.push(row.id);
        freed += row.byte_size;
        if (globalBytes - freed + buffer.byteLength <= targetBytes) {
          break;
        }
      }
    }

    if (toDelete.length > 0) {
      const statements = toDelete.map((blobId) =>
        env.DB.prepare("DELETE FROM audio_blobs WHERE id = ?").bind(blobId)
      );
      await env.DB.batch(statements);
    }
  }

  await env.DB.prepare(
    `INSERT INTO audio_blobs (id, user_id, content_type, byte_size, data, is_checkpoint, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      id,
      userId,
      contentType || "audio/webm",
      buffer.byteLength,
      new Uint8Array(buffer),
      isCheckpoint ? 1 : 0,
      nowIso
    )
    .run();

  return id;
}

export async function getAudioBlob(
  env: AppEnv,
  id: string,
  userId: string
): Promise<{ data: Uint8Array; contentType: string } | null> {
  if (id.startsWith("r2:") && env.AUDIO_BUCKET) {
    const parts = id.split(":");
    if (parts.length === 3 && parts[1] !== userId) {
      return null;
    }
    const key =
      parts.length === 3 ? `audio/${parts[1]}/${parts[2]}` : `audio/${id.slice(3)}`;
    const obj = await env.AUDIO_BUCKET.get(key);
    if (!obj) return null;
    const ab = await obj.arrayBuffer();
    return {
      data: new Uint8Array(ab),
      contentType: obj.httpMetadata?.contentType ?? "audio/webm",
    };
  }

  const row = await env.DB.prepare(
    "SELECT content_type, data FROM audio_blobs WHERE id = ? AND user_id = ?"
  )
    .bind(id, userId)
    .first<{ content_type: string; data: ArrayBuffer | Uint8Array | number[] }>();

  if (!row) return null;

  let bytes: Uint8Array;
  if (row.data instanceof Uint8Array) {
    bytes = row.data;
  } else if (row.data instanceof ArrayBuffer) {
    bytes = new Uint8Array(row.data);
  } else if (Array.isArray(row.data)) {
    bytes = new Uint8Array(row.data);
  } else {
    bytes = new Uint8Array();
  }

  return { data: bytes, contentType: row.content_type || "audio/webm" };
}

async function getGlobalAudioBytes(db: D1Database): Promise<number> {
  const row = await db
    .prepare("SELECT COALESCE(SUM(byte_size), 0) as total FROM audio_blobs")
    .first<{ total: number }>();
  return row?.total ?? 0;
}

export async function getAudioStorageStats(
  db: D1Database,
  userId: string,
  hasR2 = false
): Promise<AudioStorageStats> {
  const row = await db
    .prepare(
      "SELECT COUNT(*) as cnt, COALESCE(SUM(byte_size), 0) as total FROM audio_blobs WHERE user_id = ?"
    )
    .bind(userId)
    .first<{ cnt: number; total: number }>();

  return {
    count: row?.cnt ?? 0,
    totalBytes: row?.total ?? 0,
    budgetBytes: D1_AUDIO_BUDGET_BYTES,
    backend: hasR2 ? "r2" : "d1",
  };
}
