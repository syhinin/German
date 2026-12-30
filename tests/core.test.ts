import { describe, expect, it } from "vitest";
import { getIntervalPreviews, scheduleReview } from "../src/worker/lib/fsrs";
import { verifyTelegramInitData } from "../src/worker/middleware/auth";
import { parseContentPackJson } from "../src/worker/lib/bridge-schema";
import {
  analyzePcmSamples,
  countGermanSyllables,
} from "../src/client/lib/vad-metrics";
import {
  analyzeGermanText,
  interleaveByCategory,
} from "../src/worker/lib/german-nlp";
import {
  generateInviteCode,
  parseInviteCodeFromStart,
} from "../src/worker/routes/telegram";
import { estimateTimelineMonths } from "../src/client/lib/tutorial-data";
import type { FsrsCard } from "../src/shared/types";

function makeCard(overrides: Partial<FsrsCard> = {}): FsrsCard {
  const nowIso = "2026-12-29T10:00:00.000Z";
  return {
    id: "test-card-1",
    phrase_de: "warten auf (+ Akk)",
    article_or_pattern: "auf jdn./etw. (Akk)",
    translation_uk: "чекати на",
    context_sentence: "Ich warte auf den Bus.",
    register: "standard",
    phase: 0,
    source_session_id: null,
    due: nowIso,
    stability: 0,
    difficulty: 0,
    elapsed_days: 0,
    scheduled_days: 0,
    learning_steps: 0,
    reps: 0,
    lapses: 0,
    state: 0,
    last_review: null,
    created_at: nowIso,
    ...overrides,
  };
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

  const sp = new URLSearchParams({ ...paramsObj, hash });
  return sp.toString();
}

describe("FSRS-6 scheduling", () => {
  it("computes 4 interval previews and advances due date on Good/Easy", () => {
    const now = new Date("2026-12-29T10:00:00.000Z");
    const card = makeCard();
    const previews = getIntervalPreviews(card, now);

    expect(previews).toHaveLength(4);
    expect(previews.map((p) => p.rating)).toEqual([1, 2, 3, 4]);

    const { update: goodUpdate } = scheduleReview(card, 3, now);
    expect(goodUpdate.reps).toBe(1);
    expect(new Date(goodUpdate.due).getTime()).toBeGreaterThan(now.getTime());

    const { update: easyUpdate } = scheduleReview(card, 4, now);
    expect(new Date(easyUpdate.due).getTime()).toBeGreaterThan(
      new Date(goodUpdate.due).getTime()
    );

    const { update: againUpdate } = scheduleReview(card, 1, now);
    expect(againUpdate.reps).toBe(1);
    expect(new Date(againUpdate.due).getTime()).toBeLessThanOrEqual(
      new Date(goodUpdate.due).getTime()
    );
  });
});

describe("Telegram initData HMAC verification", () => {
  const botToken = "123456:TEST_BOT_TOKEN";
  const nowSec = 1798538400; // 2026-12-29

  it("accepts valid signature and allowed user", async () => {
    const initData = await signTelegramInitData(
      {
        auth_date: String(nowSec - 60),
        query_id: "AAHdF6IQAAAAAN0XohDhrOrc",
        user: JSON.stringify({ id: 424242, username: "tester" }),
      },
      botToken
    );

    const res = await verifyTelegramInitData(initData, botToken, {
      allowedUserId: "424242",
      nowSec,
    });
    expect(res.valid).toBe(true);
    expect(res.userId).toBe("424242");
  });

  it("rejects tampered signature", async () => {
    const initData = await signTelegramInitData(
      {
        auth_date: String(nowSec - 60),
        user: JSON.stringify({ id: 424242 }),
      },
      botToken
    );
    const tampered = initData.replace("424242", "999999");
    const res = await verifyTelegramInitData(tampered, botToken, { nowSec });
    expect(res.valid).toBe(false);
  });

  it("rejects expired auth_date", async () => {
    const initData = await signTelegramInitData(
      {
        auth_date: String(nowSec - 90000),
        user: JSON.stringify({ id: 424242 }),
      },
      botToken
    );
    const res = await verifyTelegramInitData(initData, botToken, { nowSec });
    expect(res.valid).toBe(false);
    expect(res.reason).toBe("expired");
  });
});

describe("Gemini Pro Content Bridge parser", () => {
  it("strips markdown fences and validates scenarios + cards", () => {
    const raw = [
      "```json",
      JSON.stringify({
        title: "Тестовий тиждень A2->B1",
        phase: 0,
        scenarios: [
          {
            day_of_week: 1,
            kind: "dialogue",
            title: "Розмова про відпустку",
            topic_tag: "Reisen",
            ai_role: "Kollege Max",
            situation_uk: "Розкажи колезі Максу, куди ти плануєш поїхати у відпустку.",
            situation_de: "Erzähle deinem Kollegen Max von deinen Urlaubsplänen.",
            system_prompt: "Stelle Fragen mit weil und wann.",
            target_connectors: ["weil", "obwohl"],
            hints: ["Ich fahre nach ..., weil ..."],
          },
        ],
        cards: [
          {
            phrase_de: "sich erholen von (+ Dat)",
            article_or_pattern: "von der Arbeit",
            translation_uk: "відпочити від",
            context_sentence: "Im Urlaub möchte ich mich von der Arbeit erholen.",
            register: "standard",
          },
        ],
      }),
      "```",
    ].join("\n");

    const parsed = parseContentPackJson(raw);
    expect(parsed.scenarios).toHaveLength(1);
    expect(parsed.cards).toHaveLength(1);
    expect(parsed.title).toBe("Тестовий тиждень A2->B1");
  });

  it("rejects empty packs", () => {
    expect(() =>
      parseContentPackJson(
        JSON.stringify({ title: "Empty", phase: 0, scenarios: [], cards: [] })
      )
    ).toThrow();
  });

  it("validates listening_clips in imported packs", () => {
    const parsed = parseContentPackJson(
      JSON.stringify({
        title: "Listening Pack",
        phase: 1,
        listening_clips: [
          {
            accent: "de-CH",
            title: "Zug nach Bern",
            transcript_clean: "Grüezi! Das Billett nach Bern kostet dreißig Franken.",
            reductions: [
              { spoken: "Billett", standard: "Fahrkarte", noteUk: "Швейцарський стандарт" },
            ],
            questions: [
              {
                questionUk: "Що таке Billett?",
                options: ["Квиток", "Перон"],
                correctIndex: 0,
              },
            ],
          },
        ],
      })
    );
    expect(parsed.listening_clips).toHaveLength(1);
    expect(parsed.listening_clips[0].accent).toBe("de-CH");
  });
});

describe("Client-side VAD fluency metrics", () => {
  it("counts German syllables with diphthongs accurately", () => {
    expect(countGermanSyllables("Entscheidung")).toBe(3); // Ent-schei-dung
    expect(countGermanSyllables("Hallo Welt")).toBe(3); // Hal-lo Welt
    expect(countGermanSyllables("Hausfreund")).toBe(2); // Haus-freund
  });

  it("detects >= 250 ms pauses and computes speech vs articulation rate", () => {
    const sampleRate = 1000; // 1 kHz synthetic signal (20 ms = 20 samples)
    const totalSamples = 2500; // 2.5 seconds
    const pcm = new Float32Array(totalSamples);

    // Speech burst 1: 0.2s - 0.8s (0.6s)
    for (let i = 200; i < 800; i++) pcm[i] = Math.sin(i * 0.5) * 0.3;
    // Silence gap: 0.8s - 1.2s (400 ms >= 250 ms -> 1 pause!)
    // Speech burst 2: 1.2s - 1.8s (0.6s)
    for (let i = 1200; i < 1800; i++) pcm[i] = Math.sin(i * 0.5) * 0.3;
    // Silence gap: 1.8s - 2.1s (300 ms >= 250 ms -> 2nd pause!)
    // Speech burst 3: 2.1s - 2.4s (0.3s)
    for (let i = 2100; i < 2400; i++) pcm[i] = Math.sin(i * 0.5) * 0.3;

    const metrics = analyzePcmSamples(
      pcm,
      sampleRate,
      "Ich habe heute ein sehr wichtiges Buch gelesen"
    );

    expect(metrics.pauseCount).toBe(2);
    expect(metrics.avgPauseMs).toBeGreaterThanOrEqual(280);
    expect(metrics.articulationRateSpm).toBeGreaterThan(metrics.speechRateSpm);
    expect(metrics.meanLengthRun).toBeGreaterThan(1);
  });
});

describe("Stage 3 German NLP & Interleaving", () => {
  it("detects NVV, C1 connectors, Modalpartikeln, Nominalisierung, and Passiv-Ersatz", () => {
    const sample =
      "Es lässt sich kaum leugnen, dass wir diesem Problem Rechnung tragen müssen, zumal die Umsetzung eine wichtige Entscheidung erfordert. Das ist doch eigentlich klar, oder?";
    const nlp = analyzeGermanText(sample);

    expect(nlp.wordCount).toBeGreaterThan(20);
    expect(nlp.nvvMatches).toContain("Rechnung tragen");
    expect(nlp.connectorMatches).toContain("zumal");
    expect(nlp.modalPartikelnMatches).toContain("doch");
    expect(nlp.modalPartikelnMatches).toContain("eigentlich");
    expect(nlp.nominalisierungCount).toBeGreaterThanOrEqual(2);
    expect(nlp.passivErsatzCount).toBeGreaterThanOrEqual(1);
  });

  it("interleaves items so adjacent categories differ", () => {
    const raw = [
      { id: "1", category: "a" },
      { id: "2", category: "a" },
      { id: "3", category: "a" },
      { id: "4", category: "b" },
      { id: "5", category: "b" },
      { id: "6", category: "c" },
    ];
    const mixed = interleaveByCategory(raw);
    expect(mixed).toHaveLength(6);
    for (let i = 1; i < mixed.length; i++) {
      expect(mixed[i].category).not.toBe(mixed[i - 1].category);
    }
  });
});

describe("Multi-user Telegram invites", () => {
  it("parses invite deep links from /start payloads", () => {
    expect(parseInviteCodeFromStart("/start invite_INV-ABCD-2345")).toBe(
      "INV-ABCD-2345"
    );
    expect(parseInviteCodeFromStart("/start@DeLern_bot invite_inv-wxyz-6789")).toBe(
      "INV-WXYZ-6789"
    );
    expect(parseInviteCodeFromStart("/start INV-QWER-5678")).toBe(
      "INV-QWER-5678"
    );
    expect(parseInviteCodeFromStart("/start")).toBeNull();
    expect(parseInviteCodeFromStart("/today")).toBeNull();
    expect(parseInviteCodeFromStart("/start hello")).toBeNull();
  });

  it("generates unique INV-XXXX-XXXX codes", () => {
    const c1 = generateInviteCode();
    const c2 = generateInviteCode();
    expect(c1).toMatch(/^INV-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(c2).toMatch(/^INV-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(c1).not.toBe(c2);
  });

  it("verifies invited brother initData without single allowedUserId restriction", async () => {
    const botToken = "123456:TEST_BOT_TOKEN";
    const nowSec = 1798538400;
    const initData = await signTelegramInitData(
      {
        auth_date: String(nowSec - 30),
        user: JSON.stringify({ id: 777888999, first_name: "Brother" }),
      },
      botToken
    );

    const res = await verifyTelegramInitData(initData, botToken, { nowSec });
    expect(res.valid).toBe(true);
    expect(res.userId).toBe("777888999");
  });
});

describe("Interactive tutorial timeline estimator", () => {
  it("rewards regularity and background i+1 audio with shorter timelines", () => {
    const est6Audio = estimateTimelineMonths(6, true, 0);
    const est6NoAudio = estimateTimelineMonths(6, false, 0);
    const est4NoAudio = estimateTimelineMonths(4, false, 0);

    expect(est6Audio.nextMilestoneLabel).toBe("B1");
    expect(est6Audio.monthsToC1).toBeLessThan(est6NoAudio.monthsToC1);
    expect(est6NoAudio.monthsToC1).toBeLessThan(est4NoAudio.monthsToC1);
    expect(est6Audio.annualSpeakingHours).toBe(52);
    expect(est4NoAudio.annualSpeakingHours).toBe(35);
  });

  it("adapts milestone label to current phase", () => {
    expect(estimateTimelineMonths(6, true, 1).nextMilestoneLabel).toBe("B2");
    expect(estimateTimelineMonths(6, true, 2).nextMilestoneLabel).toBe("C1");
  });
});
