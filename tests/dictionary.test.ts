import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../src/worker/index";
import type { AppEnv } from "../src/worker/types";
import { createMigratedTestDb } from "./helpers/sqlite-d1";
import {
  normalizeLookupWord,
  tokenizeGermanText,
} from "../src/shared/german-tokenize";
import { detectSeparableVerbInSentence } from "../src/shared/german-separable";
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

describe("German word tokenizer & separable verb detector (unit)", () => {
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

    const punct = tokens.find((t) => t.text.includes("!"));
    expect(punct?.isWord).toBe(false);
  });

  it("detects split separable verbs from EITHER verb part OR trailing particle", () => {
    // 1) anfangen ("womit fangen wir an?")
    const s1 = "Wie geht es dir damit — womit fangen wir an?";
    const m1a = detectSeparableVerbInSentence("fangen", s1);
    const m1b = detectSeparableVerbInSentence("an", s1);
    expect(m1a?.infinitive).toBe("anfangen");
    expect(m1b?.infinitive).toBe("anfangen");
    expect(m1a?.splitParts).toEqual(["fangen", "an"]);
    expect(m1b?.splitParts).toEqual(["fangen", "an"]);
    expect(m1b?.grammar_note_uk).toContain("an-");
    expect(m1b?.grammar_note_uk).toContain("дієслівна рамка");

    // 2) ankommen with "darauf" contextual chunk
    const s2 = "Es kommt darauf an, ob Lukas schon die Datei geschickt hat.";
    const m2a = detectSeparableVerbInSentence("kommt", s2);
    const m2b = detectSeparableVerbInSentence("an", s2);
    expect(m2a?.infinitive).toBe("ankommen");
    expect(m2b?.infinitive).toBe("ankommen");
    expect(m2a?.splitParts).toEqual(["kommt", "an"]);
    expect(m2b?.chunk_de).toBe("auf etwas ankommen");

    // 3) abholen
    const s3 = "Ich hole dich dann direkt am Bahnhof ab.";
    expect(detectSeparableVerbInSentence("hole", s3)?.infinitive).toBe("abholen");
    expect(detectSeparableVerbInSentence("ab", s3)?.infinitive).toBe("abholen");

    // 4) einwenden
    const s4 = "Kritiker wenden hingegen ein, übermäßige Pflichten bremsen.";
    expect(detectSeparableVerbInSentence("wenden", s4)?.infinitive).toBe("einwenden");
    expect(detectSeparableVerbInSentence("ein", s4)?.infinitive).toBe("einwenden");
  });

  it("detects fused separable verb forms and avoids false positives on prepositions/nouns", () => {
    const zuMatch = detectSeparableVerbInSentence(
      "anzufangen",
      "Es ist Zeit, endlich anzufangen."
    );
    expect(zuMatch?.infinitive).toBe("anfangen");
    expect(zuMatch?.isFused).toBe(true);
    expect(zuMatch?.grammar_note_uk).toContain("zu");

    const ppMatch = detectSeparableVerbInSentence(
      "angefangen",
      "Wir haben schon angefangen."
    );
    expect(ppMatch?.infinitive).toBe("anfangen");
    expect(ppMatch?.isFused).toBe(true);
    expect(ppMatch?.grammar_note_uk).toContain("Partizip II");

    // Preposition "auf" NOT clause-final -> MUST return null
    expect(
      detectSeparableVerbInSentence(
        "auf",
        "Ich warte schon seit zehn Minuten auf den Bus."
      )
    ).toBeNull();

    // Capitalized noun "Aufgabe" must NOT be mistaken for separable verb "aufgeben"
    expect(
      detectSeparableVerbInSentence(
        "Aufgabe",
        "Diese Aufgabe ist sehr wichtig."
      )
    ).toBeNull();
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

describe("Instant D1 lexicon, prefetch & dictionary API (SQLite D1)", () => {
  it("serves preloaded D1 lexicon, resolves separable verbs with 0 AI calls, and caches rare AI lookups", async () => {
    const { db, sqlite } = createMigratedTestDb();
    let aiCalls = 0;

    try {
      const env = makeEnv(db, {
        AI: {
          async run(_model: string, input: { messages?: Array<{ content: string }> }) {
            aiCalls++;
            const userMsg = input.messages?.[1]?.content ?? "";
            if (userMsg.includes("WORDS:")) {
              return {
                response: JSON.stringify({
                  items: [
                    {
                      word: "Krankenversicherungsbeitrag",
                      lemma_de: "der Krankenversicherungsbeitrag",
                      article_or_pattern: "der Beitrag (m)",
                      translation_uk: "внесок на медичне страхування",
                      chunk_de: null,
                      chunk_translation_uk: null,
                      grammar_note_uk: null,
                      register: "bildungssprache",
                    },
                  ],
                }),
              };
            }
            return {
              response: JSON.stringify({
                lemma_de: "der Mietvertrag",
                article_or_pattern: "der Mietvertrag (m)",
                translation_uk: "договір оренди",
                chunk_de: "einen Mietvertrag kündigen",
                chunk_translation_uk: "розірвати договір оренди",
                grammar_note_uk: "Складний іменник: рід завжди визначає останнє слово (der Vertrag).",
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

      // 1) Preloaded lexicon endpoint returns >= 200 entries
      const lexRes = await callWorker(env, "/api/dictionary/lexicon", {
        headers: ownerHeaders,
      });
      expect(lexRes.status).toBe(200);
      const lexData = (await lexRes.json()) as {
        entries: Record<string, { lemma_de: string; grammar_note_uk: string | null }>;
        deckPhrases: string[];
      };
      expect(Object.keys(lexData.entries).length).toBeGreaterThanOrEqual(200);
      expect(lexData.entries.entscheidung?.lemma_de).toBe("die Entscheidung");
      expect(lexData.entries.kaffee?.grammar_note_uk).toBeNull();
      expect(lexData.deckPhrases.length).toBeGreaterThanOrEqual(8);

      // 2) Built-in words & separable verbs resolve with 0 AI calls
      const builtInRes = await callWorker(env, "/api/dictionary/lookup", {
        method: "POST",
        headers: ownerHeaders,
        body: JSON.stringify({
          word: "Kaffee",
          sentence: "Ich trinke gerne Kaffee im Büro.",
        }),
      });
      expect(builtInRes.status).toBe(200);
      const coffee = (await builtInRes.json()) as {
        cached: boolean;
        lemma_de: string;
        grammar_note_uk: string | null;
      };
      expect(coffee.cached).toBe(true);
      expect(coffee.lemma_de).toBe("der Kaffee");
      expect(coffee.grammar_note_uk).toBeNull();
      expect(aiCalls).toBe(0);

      const sepRes = await callWorker(env, "/api/dictionary/lookup", {
        method: "POST",
        headers: ownerHeaders,
        body: JSON.stringify({
          word: "an",
          sentence: "Wie geht es dir damit — womit fangen wir an?",
        }),
      });
      expect(sepRes.status).toBe(200);
      const sepJson = (await sepRes.json()) as {
        cached: boolean;
        lemma_de: string;
        split_parts: [string, string] | null;
        grammar_note_uk: string | null;
      };
      expect(sepJson.cached).toBe(true);
      expect(sepJson.lemma_de).toBe("anfangen");
      expect(sepJson.split_parts).toEqual(["fangen", "an"]);
      expect(sepJson.grammar_note_uk).toContain("an-");
      expect(aiCalls).toBe(0);

      // 3) Rare unseen word hits AI once and caches globally with grammar_note_uk
      const rarePayload = {
        word: "Mietvertrag",
        sentence: "Ich muss meinen Mietvertrag fristgerecht kündigen.",
      };
      const r1 = await callWorker(env, "/api/dictionary/lookup", {
        method: "POST",
        headers: ownerHeaders,
        body: JSON.stringify(rarePayload),
      });
      expect(r1.status).toBe(200);
      const d1 = (await r1.json()) as {
        cached: boolean;
        lemma_de: string;
        grammar_note_uk: string | null;
      };
      expect(d1.cached).toBe(false);
      expect(d1.lemma_de).toBe("der Mietvertrag");
      expect(d1.grammar_note_uk).toContain("Складний іменник");
      expect(aiCalls).toBe(1);

      // Brother hits shared cache (0 extra AI calls)
      const bRes = await callWorker(env, "/api/dictionary/lookup", {
        method: "POST",
        headers: brotherHeaders,
        body: JSON.stringify(rarePayload),
      });
      expect(bRes.status).toBe(200);
      expect(((await bRes.json()) as { cached: boolean }).cached).toBe(true);
      expect(aiCalls).toBe(1);

      // 4) Prefetch batches unseen words in 1 single AI call and persists them in D1 cache
      const prefetchRes = await callWorker(env, "/api/dictionary/prefetch", {
        method: "POST",
        headers: ownerHeaders,
        body: JSON.stringify({
          text: "Es kommt darauf an, wie hoch der Krankenversicherungsbeitrag ist.",
        }),
      });
      expect(prefetchRes.status).toBe(200);
      const prefetchData = (await prefetchRes.json()) as {
        entries: Record<string, { lemma_de: string; split_parts?: [string, string] | null }>;
      };
      expect(aiCalls).toBe(2);
      const hasRare = Object.values(prefetchData.entries).some(
        (e) => e.lemma_de === "der Krankenversicherungsbeitrag"
      );
      expect(hasRare).toBe(true);
      const hasSep = Object.values(prefetchData.entries).some(
        (e) => e.lemma_de === "ankommen" && e.split_parts?.[1] === "an"
      );
      expect(hasSep).toBe(true);

      // 5) Sleep-Sandwich save schedules due ~12h ahead and deduplicates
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
    } finally {
      sqlite.close();
    }
  });
});
