import type { MiddlewareHandler } from "hono";
import type { AppEnv, AppVariables } from "../types";

const encoder = new TextEncoder();
const MAX_AUTH_FAILURES = 5;
const LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes

export async function sha256Bytes(input: string): Promise<Uint8Array> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(input));
  return new Uint8Array(digest);
}

export async function sha256Hex(input: string): Promise<string> {
  const bytes = await sha256Bytes(input);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Constant-time string comparison by hashing both inputs with SHA-256
 * and comparing every byte without early return.
 */
export async function timingSafeEqual(a: string, b: string): Promise<boolean> {
  const [hashA, hashB] = await Promise.all([sha256Bytes(a), sha256Bytes(b)]);
  let diff = 0;
  for (let i = 0; i < hashA.length; i++) {
    diff |= hashA[i] ^ hashB[i];
  }
  return diff === 0;
}

async function hmacSha256(
  keyData: BufferSource,
  message: string
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    keyData,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return new Uint8Array(sig);
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export interface TelegramVerifyResult {
  valid: boolean;
  userId?: string;
  username?: string;
  reason?: string;
}

/**
 * Verifies Telegram Mini App initData per official Telegram WebApp spec:
 * secret_key = HMAC-SHA256("WebAppData", bot_token)
 * signature  = HMAC-SHA256(secret_key, sorted_data_check_string)
 */
export async function verifyTelegramInitData(
  initData: string,
  botToken: string,
  options?: { maxAgeSec?: number; allowedUserId?: string; nowSec?: number }
): Promise<TelegramVerifyResult> {
  if (!initData || !botToken) {
    return { valid: false, reason: "missing_data" };
  }

  const params = new URLSearchParams(initData);
  const providedHash = params.get("hash");
  if (!providedHash) {
    return { valid: false, reason: "missing_hash" };
  }

  const authDateRaw = params.get("auth_date");
  if (!authDateRaw) {
    return { valid: false, reason: "missing_auth_date" };
  }
  const authDate = Number(authDateRaw);
  const nowSec = options?.nowSec ?? Math.floor(Date.now() / 1000);
  const maxAgeSec = options?.maxAgeSec ?? 86400; // 24 hours
  if (!Number.isFinite(authDate) || nowSec - authDate > maxAgeSec || authDate - nowSec > 300) {
    return { valid: false, reason: "expired" };
  }

  const pairs: string[] = [];
  for (const [key, value] of params.entries()) {
    if (key !== "hash") {
      pairs.push(`${key}=${value}`);
    }
  }
  pairs.sort();
  const dataCheckString = pairs.join("\n");

  const secretKeyBytes = await hmacSha256(encoder.encode("WebAppData"), botToken);
  const computedBytes = await hmacSha256(secretKeyBytes.buffer as ArrayBuffer, dataCheckString);
  const computedHex = toHex(computedBytes);

  const hashMatch = await timingSafeEqual(computedHex, providedHash.toLowerCase());
  if (!hashMatch) {
    return { valid: false, reason: "invalid_signature" };
  }

  let userId: string | undefined;
  let username: string | undefined;
  const userRaw = params.get("user");
  if (userRaw) {
    try {
      const parsed = JSON.parse(userRaw) as { id?: number | string; username?: string };
      if (parsed.id !== undefined) {
        userId = String(parsed.id);
      }
      username = parsed.username;
    } catch {
      return { valid: false, reason: "invalid_user_json" };
    }
  }

  if (options?.allowedUserId && userId !== options.allowedUserId) {
    return { valid: false, reason: "user_not_allowed" };
  }

  return { valid: true, userId, username };
}

export function getAuthMode(env: AppEnv): AppVariables["authMode"] {
  const hasPin = Boolean(env.APP_ACCESS_KEY);
  const hasTg = Boolean(env.TELEGRAM_BOT_TOKEN);
  if (hasPin && hasTg) return "telegram-or-pin";
  if (hasPin) return "pin";
  if (hasTg) return "telegram";
  return "open-dev";
}

async function checkLockout(
  db: D1Database,
  ipHash: string
): Promise<{ locked: boolean; retryAfterSec: number }> {
  try {
    const row = await db
      .prepare("SELECT locked_until FROM auth_lockouts WHERE ip_hash = ?")
      .bind(ipHash)
      .first<{ locked_until: string | null }>();
    if (!row?.locked_until) return { locked: false, retryAfterSec: 0 };
    const lockedMs = new Date(row.locked_until).getTime() - Date.now();
    if (lockedMs > 0) {
      return { locked: true, retryAfterSec: Math.ceil(lockedMs / 1000) };
    }
    return { locked: false, retryAfterSec: 0 };
  } catch {
    return { locked: false, retryAfterSec: 0 };
  }
}

async function recordFailure(db: D1Database, ipHash: string): Promise<void> {
  try {
    const row = await db
      .prepare("SELECT failures, locked_until FROM auth_lockouts WHERE ip_hash = ?")
      .bind(ipHash)
      .first<{ failures: number; locked_until: string | null }>();

    const expired =
      row?.locked_until && new Date(row.locked_until).getTime() <= Date.now();
    const failures = (expired ? 0 : row?.failures ?? 0) + 1;
    const lockedUntil =
      failures >= MAX_AUTH_FAILURES
        ? new Date(Date.now() + LOCKOUT_MS).toISOString()
        : null;
    const nowIso = new Date().toISOString();

    await db
      .prepare(
        `INSERT INTO auth_lockouts (ip_hash, failures, locked_until, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(ip_hash) DO UPDATE SET
           failures = excluded.failures,
           locked_until = excluded.locked_until,
           updated_at = excluded.updated_at`
      )
      .bind(ipHash, failures, lockedUntil, nowIso)
      .run();
  } catch {
    // Do not crash auth handler if table is missing in isolated unit tests
  }
}

async function clearLockout(db: D1Database, ipHash: string): Promise<void> {
  try {
    await db
      .prepare("DELETE FROM auth_lockouts WHERE ip_hash = ?")
      .bind(ipHash)
      .run();
  } catch {
    // ignore
  }
}

export const authMiddleware: MiddlewareHandler<{
  Bindings: AppEnv;
  Variables: AppVariables;
}> = async (c, next) => {
  const mode = getAuthMode(c.env);
  c.set("authMode", mode);

  if (mode === "open-dev") {
    c.set("authenticatedVia", "open-dev");
    c.set("userId", "owner");
    c.set("userRole", "owner");
    await next();
    return;
  }

  const clientIp =
    c.req.header("CF-Connecting-IP") ??
    c.req.header("X-Forwarded-For")?.split(",")[0]?.trim() ??
    "unknown";
  const ipHash = await sha256Hex(clientIp);

  // Check D1 brute-force lockout before validating credentials
  const lock = await checkLockout(c.env.DB, ipHash);
  if (lock.locked) {
    c.header("Retry-After", String(lock.retryAfterSec));
    return c.json(
      {
        error: `Забагато невдалих спроб входу. Повтори через ${Math.ceil(
          lock.retryAfterSec / 60
        )} хв.`,
        code: "TOO_MANY_ATTEMPTS",
      },
      429
    );
  }

  // 1) Try Telegram Mini App initData (multi-user: verify HMAC without single allowedUserId)
  // NEVER fall back from Telegram initData to X-App-Pin (prevents owner escalation / account mixing).
  const initData = c.req.header("X-Telegram-Init-Data");
  if (initData && c.env.TELEGRAM_BOT_TOKEN) {
    const result = await verifyTelegramInitData(initData, c.env.TELEGRAM_BOT_TOKEN);
    if (result.valid && result.userId) {
      if (
        c.env.ALLOWED_TELEGRAM_USER_ID &&
        result.userId === c.env.ALLOWED_TELEGRAM_USER_ID
      ) {
        await clearLockout(c.env.DB, ipHash);
        c.set("authenticatedVia", "telegram");
        c.set("telegramUserId", result.userId);
        c.set("userId", "owner");
        c.set("userRole", "owner");
        try {
          await c.env.DB.prepare(
            "UPDATE user_profile SET telegram_user_id = ? WHERE id = 'owner' AND telegram_user_id IS NULL"
          )
            .bind(result.userId)
            .run();
        } catch {
          // ignore if profile not yet seeded or unique conflict
        }
        await next();
        return;
      }

      try {
        const member = await c.env.DB.prepare(
          "SELECT id, role FROM user_profile WHERE telegram_user_id = ?"
        )
          .bind(result.userId)
          .first<{ id: string; role: string }>();
        if (member) {
          await clearLockout(c.env.DB, ipHash);
          c.set("authenticatedVia", "telegram");
          c.set("telegramUserId", result.userId);
          c.set("userId", member.id);
          c.set("userRole", member.role === "owner" ? "owner" : "member");
          await next();
          return;
        }
      } catch {
        // fall through to invite required response
      }

      return c.json(
        {
          error:
            "Доступ лише за запрошенням. Перейди за посиланням-запрошенням від власника у Telegram-боті.",
          code: "INVITE_REQUIRED",
          authMode: mode,
        },
        401
      );
    }

    if (result.reason !== "expired") {
      await recordFailure(c.env.DB, ipHash);
    }

    return c.json(
      {
        error:
          "Сесія Telegram застаріла або недійсна. Закрий і відкрий застосунок ще раз із бота.",
        code: result.reason === "expired" ? "TELEGRAM_EXPIRED" : "UNAUTHORIZED",
        authMode: mode,
      },
      401
    );
  }

  // 2) Try personal Web PIN / Bearer token (only outside Telegram; always maps to owner)
  if (c.env.APP_ACCESS_KEY) {
    const headerPin = c.req.header("X-App-Pin");
    const authHeader = c.req.header("Authorization");
    const bearerToken = authHeader?.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : undefined;
    const candidate = headerPin || bearerToken;
    if (candidate && (await timingSafeEqual(candidate, c.env.APP_ACCESS_KEY))) {
      await clearLockout(c.env.DB, ipHash);
      c.set("authenticatedVia", "pin");
      c.set("userId", "owner");
      c.set("userRole", "owner");
      await next();
      return;
    }

    // Only count failed attempts when credentials were actually supplied
    if (candidate) {
      await recordFailure(c.env.DB, ipHash);
    }
  }

  return c.json(
    {
      error: "Потрібна авторизація (Telegram Mini App або особистий PIN-код).",
      code: "UNAUTHORIZED",
      authMode: mode,
    },
    401
  );
};
