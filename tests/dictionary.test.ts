import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../src/worker/index";
import type { AppEnv } from "../src/worker/types";
import { createMigratedTestDb } from "./helpers/sqlite-d1";
import {
  normalizeLookupWord,
  tokenizeGermanText,
} from "../src/shared/german-tokenize";
import { buildLookupCacheKey } from "../src/worker/lib/dictionary";
import { seedNewMember } from "../src/worker/lib/seed";

const TEST_PIN = "test-dict-pin-5555";
const TEST_BOT_TOKEN = "555:SYNTHETIC_BOT";
const BROTHER_TG_ID = "333444";

const ownerHeaders = {
  "X-App-Pin": TEST_PIN,
  "Content-Type": "application/json",
};

const dummyCtx = {
  waitUntil: () => {},
  passThroughOnException: () => {},
  props: {},
} as unknown as ExecutionContext;

function makeEnv(db: D1Database, overrides: Partial<AppEnv> = {}): AppEnv {
  return {
    DB: db,
    AI: undefined as unknown as Ai,
    APP_ACCESS_KEY: TEST_PIN,
    TELEGRAM_BOT_TOKEN: TEST_BOT_TOKEN,
    APP_PUBLIC_URL: "https://example.test",
    ...overrides,
  } as AppEnv;
}

function callWorker(
  env: AppEnv,
  urlPath: string,
  init?: RequestInit
): Promise<Response> {
  return Promise.resolve(
    worker.fetch(new Request(`https://example.test${urlPath}`, init), env, dummyCtx)
  );
}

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

afterEach(() => {
  vi.restoreAllMocks();
});

describe("German word tokenizer & lookup cache helpers (unit)", () => {
  it("losslessly tokenizes German sentences with umlauts and extracts containing sentences", () => {
    const sample =
      "Wir müssen heute eine große Entscheidung treffen! Morgen gehen wir nach München, z.B. mit dem Zug.";
    const tokens = tokenizeGermanText(sample);

    expect(tokens.map((t) => t.text).join("")).toBe(sample);

    const entscheidung = tokens.find((t) => t.text === "Entscheidung");
    expect(entscheidung?.isWord).toBe(true);
    expect(entscheidung?.sentence).toBe(
      "Wir müssen heute eine große Entscheidung treffen!"
    );

    const muenchen = tokens.find((t) => t.text === "München");
    expect(muenchen?.isWord).toBe(true);
    expect(muenchen?.sentence).toContain("München");

    const grosse = tokens.find((t) => t.text === "große");
    expect(grosse?.isWord).toBe(true);

    // Pure punctuation/spaces are not tappable
    const punct = tokens.find((t) => t.text.includes("!"));
    expect(punct?.isWord).toBe(false);
  });

  it("normalizes words and produces deterministic lookup cache keys", async () => {
    expect(normalizeLookupWord("«Entscheidung,»")).toBe("entscheidung");
    expect(normalizeLookupWord("  Straße! ")).toBe("straße");

    const k1 = await buildLookupCacheKey(
      "Entscheidung",
      "Wir müssen eine   Entscheidung treffen."
    );
    const k2 = await buildLookupCacheKey(
      "entscheidung,",
      "wir müssen eine Entscheidung treffen."
    );
    const k3 = await buildLookupCacheKey(
      "Entscheidung",
      "Das ist eine andere Situation."
    );
    expect(k1).toBe(k2);
    expect(k1).not.toBe(k3);
  });
});

describe("Dictionary lookup API, shared D1 cache & Sleep-Sandwich save (SQLite D1)", () => {
  it("caches AI lookup globally across users while keeping deck status strictly per-user", async () => {
    const { db, sqlite } = createMigratedTestDb();
    let aiCalls = 0;

    try {
      const env = makeEnv(db, {
        AI: {
          async run() {
            aiCalls++;
            return {
              response: JSON.stringify({
                lemma_de: "treffen",
                article_or_pattern: "eine Entscheidung treffen",
                translation_uk: "ухвалити (у складі фрази)",
                chunk_de: "eine Entscheidung treffen",
                chunk_translation_uk: "ухвалити рішення",
                register: "standard",
              }),
            };
          },
        } as unknown as Ai,
      });

      // Seed owner + brother
      await callWorker(env, "/api/today", { headers: ownerHeaders });
      await seedNewMember(db, {
        userId: `tg_${BROTHER_TG_ID}`,
        displayName: "Брат",
        phase: 1,
        telegramUserId: BROTHER_TG_ID,
        telegramChatId: BROTHER_TG_ID,
      });

      const nowSec = Math.floor(Date.now() / 1000);
      const brotherInitData = await signTelegramInitData(
        {
          auth_date: String(nowSec - 10),
          user: JSON.stringify({ id: Number(BROTHER_TG_ID), first_name: "Брат" }),
        },
        TEST_BOT_TOKEN
      );
      const brotherHeaders = {
        "X-Telegram-Init-Data": brotherInitData,
        "Content-Type": "application/json",
      };

      const payload = {
        word: "treffen",
        sentence: "Wir müssen bald eine Entscheidung treffen.",
      };

      // 1) First lookup hits AI and stores in shared D1 cache
      const r1 = await callWorker(env, "/api/dictionary/lookup", {
        method: "POST",
        headers: ownerHeaders,
        body: JSON.stringify(payload),
      });
      expect(r1.status).toBe(200);
      const d1 = (await r1.json()) as {
        cached: boolean;
        lemma_de: string;
        chunk_de: string;
        already_in_deck: boolean;
      };
      expect(d1.cached).toBe(false);
      expect(d1.lemma_de).toBe("treffen");
      expect(d1.chunk_de).toBe("eine Entscheidung treffen");
      expect(aiCalls).toBe(1);

      // 2) Repeat lookup by owner hits cache (0 AI calls)
      const r2 = await callWorker(env, "/api/dictionary/lookup", {
        method: "POST",
        headers: ownerHeaders,
        body: JSON.stringify(payload),
      });
      expect(r2.status).toBe(200);
      expect(((await r2.json()) as { cached: boolean }).cached).toBe(true);
      expect(aiCalls).toBe(1);

      // 3) Save new word with schedule_after_sleep=true -> due ~12h ahead, dedup on repeat
      const beforeMs = Date.now();
      const save1 = await callWorker(env, "/api/fsrs/cards", {
        method: "POST",
        headers: ownerHeaders,
        body: JSON.stringify({
          phrase_de: "die Geduld verlieren",
          article_or_pattern: "die Geduld (f)",
          translation_uk: "втратити терпіння",
          context_sentence: "Bitte verliere nicht die Geduld.",
          schedule_after_sleep: true,
        }),
      });
      expect(save1.status).toBe(201);
      const savedCard = (await save1.json()) as {
        card: { due: string };
        alreadyExisted: boolean;
      };
      expect(savedCard.alreadyExisted).toBe(false);
      const dueDiffHours =
        (new Date(savedCard.card.due).getTime() - beforeMs) / (3600 * 1000);
      expect(dueDiffHours).toBeGreaterThanOrEqual(11.9);
      expect(dueDiffHours).toBeLessThanOrEqual(12.2);

      const save2 = await callWorker(env, "/api/fsrs/cards", {
        method: "POST",
        headers: ownerHeaders,
        body: JSON.stringify({
          phrase_de: "die Geduld verlieren",
          translation_uk: "втратити терпіння",
          context_sentence: "Bitte verliere nicht die Geduld.",
          schedule_after_sleep: true,
        }),
      });
      expect(save2.status).toBe(200);
      expect(((await save2.json()) as { alreadyExisted: boolean }).alreadyExisted).toBe(
        true
      );

      // 4) Brother hits shared cache (0 extra AI calls) yet sees his own deck status
      const bLookup = await callWorker(env, "/api/dictionary/lookup", {
        method: "POST",
        headers: brotherHeaders,
        body: JSON.stringify(payload),
      });
      expect(bLookup.status).toBe(200);
      const bData = (await bLookup.json()) as {
        cached: boolean;
        already_in_deck: boolean;
      };
      expect(bData.cached).toBe(true);
      expect(aiCalls).toBe(1);

      // Owner saved a card today, brother did not
      const oCheck = (await (
        await callWorker(env, "/api/dictionary/lookup", {
          method: "POST",
          headers: ownerHeaders,
          body: JSON.stringify(payload),
        })
      ).json()) as { already_in_deck: boolean; saved_today_count: number };
      expect(oCheck.already_in_deck).toBe(true);
      expect(oCheck.saved_today_count).toBeGreaterThanOrEqual(9); // 8 seeded + 1 saved
    } finally {
      sqlite.close();
    }
  });
});
