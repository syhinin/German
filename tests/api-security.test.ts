import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../src/worker/index";
import type { AppEnv } from "../src/worker/types";
import { createMigratedTestDb } from "./helpers/sqlite-d1";
import {
  buildTtsCacheKey,
  getMonthKeyUtc,
  GOOGLE_TTS_MONTHLY_LIMIT,
} from "../src/worker/lib/tts-google";

const TEST_PIN = "test-owner-pin-9999";
const TEST_BOT_TOKEN = "999999:synthetic_test_token";
const TEST_WEBHOOK_SECRET = "synthetic-webhook-secret-123";
const TEST_OWNER_TG_ID = "100001";
const TEST_BROTHER_TG_ID = "200002";
const TEST_STRANGER_TG_ID = "300003";

async function signTelegramInitData(
  paramsObj: Record<string, string>,
  botToken: string
): Promise<string> {
  const encoder = new TextEncoder();
  const pairs = Object.entries(paramsObj)
    .map(([k, v]) => `${k}=${v}`)
    .sort()
    .join("\n");

  const secretKeyRaw = await crypto.subtle.importKey(
    "raw",
    encoder.encode("WebAppData"),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const secretKeyBytes = await crypto.subtle.sign(
    "HMAC",
    secretKeyRaw,
    encoder.encode(botToken)
  );
  const dataKey = await crypto.subtle.importKey(
    "raw",
    secretKeyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBytes = await crypto.subtle.sign("HMAC", dataKey, encoder.encode(pairs));
  const hash = Array.from(new Uint8Array(sigBytes))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  return new URLSearchParams({ ...paramsObj, hash }).toString();
}

function makeEnv(db: D1Database, overrides: Partial<AppEnv> = {}): AppEnv {
  return {
    DB: db,
    AI: undefined as unknown as Ai,
    APP_ACCESS_KEY: TEST_PIN,
    TELEGRAM_BOT_TOKEN: TEST_BOT_TOKEN,
    TELEGRAM_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
    ALLOWED_TELEGRAM_USER_ID: TEST_OWNER_TG_ID,
    APP_PUBLIC_URL: "https://example.test",
    ...overrides,
  } as AppEnv;
}

const dummyCtx = {
  waitUntil: () => {},
  passThroughOnException: () => {},
  props: {},
} as unknown as ExecutionContext;

function callWorker(
  env: AppEnv,
  urlPath: string,
  init?: RequestInit
): Promise<Response> {
  return Promise.resolve(
    worker.fetch(new Request(`https://example.test${urlPath}`, init), env, dummyCtx)
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("API Integration & Security (real SQLite with all migrations)", () => {
  it("applies all migrations cleanly and returns security headers on /api/health", async () => {
    const { db, sqlite } = createMigratedTestDb();
    try {
      const env = makeEnv(db);
      const res = await callWorker(env, "/api/health");
      expect(res.status).toBe(200);
      expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
      expect(res.headers.get("Referrer-Policy")).toBe("no-referrer");
      expect(res.headers.get("Content-Security-Policy")).toContain("frame-ancestors");
      expect(res.headers.get("Permissions-Policy")).toContain("microphone=(self)");

      const body = (await res.json()) as {
        ok: boolean;
        dbOk: boolean;
        ttsUsage?: { limitChars: number };
      };
      expect(body.ok).toBe(true);
      expect(body.dbOk).toBe(true);
      expect(body.ttsUsage?.limitChars).toBe(GOOGLE_TTS_MONTHLY_LIMIT);
    } finally {
      sqlite.close();
    }
  });

  it("blocks unauthenticated requests and enforces 5-failure IP lockout (429)", async () => {
    const { db, sqlite } = createMigratedTestDb();
    try {
      const env = makeEnv(db);

      for (const path of ["/api/today", "/api/fsrs/due", "/api/family"]) {
        const res = await callWorker(env, path);
        expect(res.status).toBe(401);
      }

      // 5 wrong PIN attempts from attacker IP
      for (let i = 0; i < 5; i++) {
        const bad = await callWorker(env, "/api/today", {
          headers: {
            "CF-Connecting-IP": "203.0.113.10",
            "X-App-Pin": `wrong-${i}`,
          },
        });
        expect(bad.status).toBe(401);
      }

      // 6th attempt from same IP -> 429 lockout even with valid PIN
      const locked = await callWorker(env, "/api/today", {
        headers: {
          "CF-Connecting-IP": "203.0.113.10",
          "X-App-Pin": TEST_PIN,
        },
      });
      expect(locked.status).toBe(429);
      expect(Number(locked.headers.get("Retry-After"))).toBeGreaterThan(0);

      // Legitimate owner from another IP succeeds
      const ok = await callWorker(env, "/api/today", {
        headers: {
          "CF-Connecting-IP": "198.51.100.5",
          "X-App-Pin": TEST_PIN,
        },
      });
      expect(ok.status).toBe(200);
    } finally {
      sqlite.close();
    }
  });

  it("fails closed on Telegram webhook without or with wrong secret", async () => {
    const { db, sqlite } = createMigratedTestDb();
    try {
      const resNoSecret = await callWorker(
        makeEnv(db, { TELEGRAM_WEBHOOK_SECRET: undefined }),
        "/webhook/telegram",
        { method: "POST", body: JSON.stringify({}) }
      );
      expect(resNoSecret.status).toBe(503);

      const resBadSecret = await callWorker(
        makeEnv(db),
        "/webhook/telegram",
        {
          method: "POST",
          headers: { "X-Telegram-Bot-Api-Secret-Token": "wrong-secret" },
          body: JSON.stringify({}),
        }
      );
      expect(resBadSecret.status).toBe(403);
    } finally {
      sqlite.close();
    }
  });

  it("enforces invite-only onboarding and strict per-user data isolation", async () => {
    const { db, sqlite } = createMigratedTestDb();
    const sentMessages: { chat_id: string | number; text: string }[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/getMe")) {
        return new Response(
          JSON.stringify({ ok: true, result: { username: "DeLern_bot" } }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("/sendMessage")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          chat_id: string | number;
          text: string;
        };
        sentMessages.push(body);
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("unexpected fetch", { status: 500 });
    });

    try {
      const env = makeEnv(db);
      const ownerHeaders = { "X-App-Pin": TEST_PIN, "Content-Type": "application/json" };

      // Ensure owner seeded and create single-use invite
      expect((await callWorker(env, "/api/today", { headers: ownerHeaders })).status).toBe(200);
      const inviteRes = await callWorker(env, "/api/family/invites", {
        method: "POST",
        headers: ownerHeaders,
        body: JSON.stringify({ label: "Брат 1", initialPhase: 1, maxUses: 1 }),
      });
      expect(inviteRes.status).toBe(201);
      const { invite } = (await inviteRes.json()) as {
        invite: { code: string; deep_link: string };
      };
      expect(invite.deep_link).toBe(`https://t.me/DeLern_bot?start=invite_${invite.code}`);

      // Brother joins via Telegram webhook deep link
      const joinRes = await callWorker(env, "/webhook/telegram", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Telegram-Bot-Api-Secret-Token": TEST_WEBHOOK_SECRET,
        },
        body: JSON.stringify({
          message: {
            chat: { id: Number(TEST_BROTHER_TG_ID) },
            from: { id: Number(TEST_BROTHER_TG_ID), first_name: "Brother" },
            text: `/start invite_${invite.code}`,
          },
        }),
      });
      expect(joinRes.status).toBe(200);

      // Stranger tries reusing the same single-use invite code
      await callWorker(env, "/webhook/telegram", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Telegram-Bot-Api-Secret-Token": TEST_WEBHOOK_SECRET,
        },
        body: JSON.stringify({
          message: {
            chat: { id: Number(TEST_STRANGER_TG_ID) },
            from: { id: Number(TEST_STRANGER_TG_ID), first_name: "Stranger" },
            text: `/start invite_${invite.code}`,
          },
        }),
      });
      expect(
        sentMessages.some(
          (m) => String(m.chat_id) === TEST_STRANGER_TG_ID && m.text.includes("використане")
        )
      ).toBe(true);

      // Stranger with valid Telegram initData still blocked (INVITE_REQUIRED)
      const nowSec = Math.floor(Date.now() / 1000);
      const strangerInitData = await signTelegramInitData(
        {
          auth_date: String(nowSec - 10),
          user: JSON.stringify({ id: Number(TEST_STRANGER_TG_ID), first_name: "Stranger" }),
        },
        TEST_BOT_TOKEN
      );
      const strangerToday = await callWorker(env, "/api/today", {
        headers: { "X-Telegram-Init-Data": strangerInitData },
      });
      expect(strangerToday.status).toBe(401);
      const strangerBody = (await strangerToday.json()) as { code: string };
      expect(strangerBody.code).toBe("INVITE_REQUIRED");

      // Brother with valid Telegram initData gets his own isolated profile & phase 1
      const brotherInitData = await signTelegramInitData(
        {
          auth_date: String(nowSec - 10),
          user: JSON.stringify({ id: Number(TEST_BROTHER_TG_ID), first_name: "Brother" }),
        },
        TEST_BOT_TOKEN
      );
      const brotherHeaders = {
        "X-Telegram-Init-Data": brotherInitData,
        "Content-Type": "application/json",
      };

      const brotherToday = await callWorker(env, "/api/today", { headers: brotherHeaders });
      expect(brotherToday.status).toBe(200);
      const brotherData = (await brotherToday.json()) as {
        profile: { id: string; role: string; phase: number };
      };
      expect(brotherData.profile.id).toBe(`tg_${TEST_BROTHER_TG_ID}`);
      expect(brotherData.profile.role).toBe("member");
      expect(brotherData.profile.phase).toBe(1);

      // Brother cannot access owner-only /api/family
      const brotherFamily = await callWorker(env, "/api/family", { headers: brotherHeaders });
      expect(brotherFamily.status).toBe(403);

      // Owner's /api/family no longer lists the exhausted single-use invite, only the joined member
      const ownerFamilyRes = await callWorker(env, "/api/family", { headers: ownerHeaders });
      expect(ownerFamilyRes.status).toBe(200);
      const ownerFamily = (await ownerFamilyRes.json()) as {
        invites: Array<{ code: string }>;
        members: Array<{ id: string }>;
      };
      expect(ownerFamily.invites.some((i) => i.code === invite.code)).toBe(false);
      expect(ownerFamily.members.some((m) => m.id === `tg_${TEST_BROTHER_TG_ID}`)).toBe(true);

      // Owner creates private card; brother cannot see or delete it
      const ownerCardRes = await callWorker(env, "/api/fsrs/cards", {
        method: "POST",
        headers: ownerHeaders,
        body: JSON.stringify({
          phrase_de: "die Geheimphrase",
          translation_uk: "секретна фраза власника",
          context_sentence: "Das ist nur für den Besitzer.",
        }),
      });
      expect(ownerCardRes.status).toBe(201);
      const { card: ownerCard } = (await ownerCardRes.json()) as { card: { id: string } };

      const brotherCardsRes = await callWorker(env, "/api/fsrs/cards", { headers: brotherHeaders });
      const { cards: brotherCards } = (await brotherCardsRes.json()) as {
        cards: { id: string; phrase_de: string }[];
      };
      expect(brotherCards.some((c) => c.phrase_de === "die Geheimphrase")).toBe(false);

      // Attempt cross-tenant deletion -> owner's card must remain intact
      await callWorker(env, `/api/fsrs/cards/${ownerCard.id}`, {
        method: "DELETE",
        headers: brotherHeaders,
      });
      const ownerCardsAfter = await callWorker(env, "/api/fsrs/cards", { headers: ownerHeaders });
      const { cards: ownerCards } = (await ownerCardsAfter.json()) as {
        cards: { id: string }[];
      };
      expect(ownerCards.some((c) => c.id === ownerCard.id)).toBe(true);

      // Owner adds private Radar pattern; brother cannot see it
      const ownerPatternRes = await callWorker(env, "/api/radar", {
        method: "POST",
        headers: ownerHeaders,
        body: JSON.stringify({
          title_uk: "Приватний патерн власника",
          title_de: "Private owner rule",
          example_wrong: "Ich gehen",
          example_right: "Ich gehe",
        }),
      });
      expect(ownerPatternRes.status).toBe(201);
      const brotherRadarRes = await callWorker(env, "/api/radar", { headers: brotherHeaders });
      const brotherRadar = (await brotherRadarRes.json()) as {
        watching: { title_uk: string }[];
      };
      expect(
        brotherRadar.watching.some((p) => p.title_uk === "Приватний патерн власника")
      ).toBe(false);
    } finally {
      sqlite.close();
    }
  });

  it("blocks Google TTS at 900k cap without external calls while still serving D1 cache", async () => {
    const { db, sqlite } = createMigratedTestDb();
    let googleCalls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("texttospeech.googleapis.com")) {
        googleCalls++;
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });

    try {
      const env = makeEnv(db, { GOOGLE_TTS_API_KEY: "synthetic-google-key" });
      const ownerHeaders = { "X-App-Pin": TEST_PIN, "Content-Type": "application/json" };

      // Ensure owner exists
      await callWorker(env, "/api/today", { headers: ownerHeaders });

      // Set monthly usage directly to hard cap (900,000)
      const monthKey = getMonthKeyUtc();
      const nowIso = new Date().toISOString();
      await db
        .prepare(
          `INSERT INTO tts_monthly_usage (month_key, chars_used, chars_limit, warned_80, warned_100, updated_at)
           VALUES (?, ?, ?, 1, 0, ?)`
        )
        .bind(monthKey, GOOGLE_TTS_MONTHLY_LIMIT, GOOGLE_TTS_MONTHLY_LIMIT, nowIso)
        .run();

      // Pre-populate D1 cache with one phrase
      const cachedPhrase = "Guten Tag!";
      const cacheKey = await buildTtsCacheKey(
        "google",
        "de-DE-Chirp3-HD-Aoede",
        0.95,
        cachedPhrase
      );
      await db
        .prepare(
          `INSERT INTO tts_cache (cache_key, provider, voice_name, speaking_rate, char_count, byte_size, content_type, data, created_at, last_used_at)
           VALUES (?, 'google', 'de-DE-Chirp3-HD-Aoede', 0.95, 10, 4, 'audio/mpeg', ?, ?, ?)`
        )
        .bind(cacheKey, new Uint8Array([1, 2, 3, 4]), nowIso, nowIso)
        .run();

      // 1) Uncached phrase MUST return limit_reached with 0 external Google calls
      const uncachedRes = await callWorker(env, "/api/voice/tts", {
        method: "POST",
        headers: ownerHeaders,
        body: JSON.stringify({
          text: "Dieser Satz ist nicht im Cache.",
          voice: "de-DE-Chirp3-HD-Aoede",
          rate: 0.95,
        }),
      });
      expect(uncachedRes.status).toBe(200);
      const uncachedJson = (await uncachedRes.json()) as { mode: string };
      expect(uncachedJson.mode).toBe("limit_reached");
      expect(googleCalls).toBe(0);

      // 2) Cached phrase MUST still return MP3 audio even at hard cap
      const cachedRes = await callWorker(env, "/api/voice/tts", {
        method: "POST",
        headers: ownerHeaders,
        body: JSON.stringify({
          text: cachedPhrase,
          voice: "de-DE-Chirp3-HD-Aoede",
          rate: 0.95,
        }),
      });
      expect(cachedRes.status).toBe(200);
      expect(cachedRes.headers.get("Content-Type")).toBe("audio/mpeg");
      expect(cachedRes.headers.get("X-TTS-Mode")).toBe("google-cached");
      expect(googleCalls).toBe(0);
    } finally {
      sqlite.close();
    }
  });

  it("scopes Stage 3 exam tasks to current phase and grades Lesen deterministically", async () => {
    const { db, sqlite } = createMigratedTestDb();
    try {
      const env = makeEnv(db);
      const headers = { "X-App-Pin": TEST_PIN, "Content-Type": "application/json" };

      // Phase 0 owner gets B1 tasks
      const tasksRes = await callWorker(env, "/api/exam/tasks", { headers });
      expect(tasksRes.status).toBe(200);
      const tasksData = (await tasksRes.json()) as {
        targetLevel: string;
        lesenTasks: { id: string; gaps: { gapNumber: number; correctIndex: number }[] }[];
      };
      expect(tasksData.targetLevel).toBe("B1");
      expect(tasksData.lesenTasks[0].id).toBe("lesen-goethe-b1-1");

      // Submit perfect answers -> deterministic 100%
      const answers: Record<string, number> = {};
      for (const g of tasksData.lesenTasks[0].gaps) {
        answers[String(g.gapNumber)] = g.correctIndex;
      }
      const simRes = await callWorker(env, "/api/exam/simulate", {
        method: "POST",
        headers,
        body: JSON.stringify({
          module: "lesen",
          taskId: tasksData.lesenTasks[0].id,
          answers,
        }),
      });
      expect(simRes.status).toBe(200);
      const simData = (await simRes.json()) as {
        simulation: { score_low: number; score_high: number; ready_buffer_met: boolean };
      };
      expect(simData.simulation.score_low).toBe(100);
      expect(simData.simulation.score_high).toBe(100);
      expect(simData.simulation.ready_buffer_met).toBe(true);
    } finally {
      sqlite.close();
    }
  });
});
