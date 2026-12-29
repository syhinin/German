import type { MiddlewareHandler } from "hono";
import type { AppEnv, AppVariables } from "../types";

const encoder = new TextEncoder();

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

export const authMiddleware: MiddlewareHandler<{
  Bindings: AppEnv;
  Variables: AppVariables;
}> = async (c, next) => {
  const mode = getAuthMode(c.env);
  c.set("authMode", mode);

  if (mode === "open-dev") {
    c.set("authenticatedVia", "open-dev");
    await next();
    return;
  }

  // 1) Try Telegram Mini App initData
  const initData = c.req.header("X-Telegram-Init-Data");
  if (initData && c.env.TELEGRAM_BOT_TOKEN) {
    const result = await verifyTelegramInitData(initData, c.env.TELEGRAM_BOT_TOKEN, {
      allowedUserId: c.env.ALLOWED_TELEGRAM_USER_ID || undefined,
    });
    if (result.valid) {
      c.set("authenticatedVia", "telegram");
      c.set("telegramUserId", result.userId);
      await next();
      return;
    }
  }

  // 2) Try personal Web PIN / Bearer token
  if (c.env.APP_ACCESS_KEY) {
    const headerPin = c.req.header("X-App-Pin");
    const authHeader = c.req.header("Authorization");
    const bearerToken = authHeader?.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : undefined;
    const candidate = headerPin || bearerToken;
    if (candidate && (await timingSafeEqual(candidate, c.env.APP_ACCESS_KEY))) {
      c.set("authenticatedVia", "pin");
      await next();
      return;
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
