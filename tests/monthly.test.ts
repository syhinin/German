import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../src/worker/index";
import type { AppEnv } from "../src/worker/types";
import { createMigratedTestDb } from "./helpers/sqlite-d1";
import {
  buildMonthlyDrillItems,
  computeChunkCoverage,
  computeMonthlyMetrics,
  evaluateMonthlyDrillAnswer,
  getEndOfMonthInfo,
  getMonthRangeUtc,
} from "../src/worker/lib/monthly";
import { seedNewMember } from "../src/worker/lib/seed";

const TEST_PIN = "test-monthly-pin-8888";
const headers = {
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

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Monthly review pure helpers (unit)", () => {
  it("computes UTC month ranges and end-of-month window accurately", () => {
    const dec = getMonthRangeUtc("2026-12");
    expect(dec.startDate).toBe("2026-12-01");
    expect(dec.endDate).toBe("2026-12-31");
    expect(dec.daysInMonth).toBe(31);
    expect(dec.monthLabelUk).toBe("Грудень 2026");

    const febLeap = getMonthRangeUtc("2024-02");
    expect(febLeap.daysInMonth).toBe(29);

    expect(() => getMonthRangeUtc("2026-13")).toThrow();

    expect(getEndOfMonthInfo(new Date("2026-12-30T10:00:00Z"))).toEqual({
      currentMonthKey: "2026-12",
      daysLeftInMonth: 1,
      isEndOfMonthWindow: true,
    });
    expect(getEndOfMonthInfo(new Date("2026-12-10T10:00:00Z")).isEndOfMonthWindow).toBe(
      false
    );
  });

  it("computes speaking estimate, rhythm %, and resolve candidates", () => {
    const res = computeMonthlyMetrics({
      daysInMonth: 30,
      weeklyGoal: 6,
      activeDays: 18,
      dialogueSessions: 12,
      fluencyRecordingsCount: 4,
      cardsReviewed: 100,
      patterns: [
        {
          id: "p1",
          code: "satz",
          title_uk: "Weil",
          title_de: "Verbendstellung",
          status: "active",
          occurrences_30d: 8,
          self_repairs_30d: 7,
          correct_uses_30d: 10,
        },
        {
          id: "p2",
          code: "kasus",
          title_uk: "Kasus",
          title_de: "Kasus",
          status: "active",
          occurrences_30d: 10,
          self_repairs_30d: 2,
          correct_uses_30d: 1,
        },
      ],
    });

    expect(res.targetMonthlyDays).toBe(26);
    expect(res.rhythmPct).toBe(69);
    expect(res.estimatedSpeakingMinutes).toBe(152);
    expect(res.patternStats.find((p) => p.id === "p1")?.resolveCandidate).toBe(true);
    expect(res.patternStats.find((p) => p.id === "p2")?.resolveCandidate).toBe(false);
    expect(res.overallSelfRepairRate).toBe(50);
  });

  it("builds deduplicated drill items prioritizing real session repairs", () => {
    const items = buildMonthlyDrillItems(
      [
        {
          id: "c1",
          phrase_de: "warten auf (+ Akk)",
          translation_uk: "чекати на",
          article_or_pattern: "auf den Bus",
          context_sentence: "Ich warte auf den Bus.",
          lapses: 5,
          reps: 10,
          stability: 2,
        },
        {
          id: "c2",
          phrase_de: "Bescheid geben (+ Dat)",
          translation_uk: "дати знати",
          article_or_pattern: "jdm. Bescheid geben",
          context_sentence: "Ich gebe dir Bescheid.",
          lapses: 3,
          reps: 7,
          stability: 4,
        },
      ],
      [
        {
          wrongQuote: "weil ich habe einen Termin",
          promptUk: "Перевір позицію дієслова",
          grammarHint: "weil -> кінець",
          targetRight: "weil ich einen Termin habe",
        },
      ],
      5
    );

    expect(items).toHaveLength(3);
    expect(items[0].sourceType).toBe("repair");
    expect(items[1].sourceType).toBe("card");
  });

  it("evaluates drill answers and chunk coverage ignoring TTS grammar tags", () => {
    const pass = evaluateMonthlyDrillAnswer(
      {
        id: "d1",
        sourceType: "card",
        promptUk: "чекати на",
        hint: "auf + Akk",
        targetDe: "warten auf (+ Akk)",
        contextDe: "Ich warte auf den Bus.",
      },
      "warten auf"
    );
    expect(pass.passed).toBe(true);

    const fail = evaluateMonthlyDrillAnswer(
      {
        id: "d2",
        sourceType: "repair",
        promptUk: "weil",
        hint: "Verb ans Ende",
        targetDe: "weil ich einen Termin habe",
        contextDe: "weil ich habe einen Termin",
      },
      "deshalb habe ich keine Lust"
    );
    expect(fail.passed).toBe(false);

    const coverage = computeChunkCoverage(
      "Ich warte auf meinen Kollegen und gebe dir morgen Bescheid.",
      ["warten auf (+ Akk)", "Bescheid geben (+ Dat)", "eine Entscheidung treffen"]
    );
    expect(coverage.used).toContain("warten auf (+ Akk)");
    expect(coverage.used).toContain("Bescheid geben (+ Dat)");
    expect(coverage.missed).toEqual(["eine Entscheidung treffen"]);
  });
});

describe("Monthly Review API & Integration (real SQLite D1)", () => {
  it("aggregates monthly stats, runs full checkpoint lifecycle with fallback and AI, and sends Telegram summary", async () => {
    const { db, sqlite } = createMigratedTestDb();
    let tgMessage = "";
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/sendMessage")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as { text: string };
        tgMessage = body.text;
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response("unexpected", { status: 500 });
    });

    try {
      const env = makeEnv(db, { TELEGRAM_BOT_TOKEN: "123:SYNTHETIC" });
      // Seed owner
      await callWorker(env, "/api/today", { headers });

      const monthKey = getEndOfMonthInfo().currentMonthKey;
      const d1 = `${monthKey}-05`;
      const d2 = `${monthKey}-12`;

      // Add real monthly activity for owner
      await db
        .prepare(
          `INSERT INTO sessions (id, user_id, session_date, split_part, phase, day_of_week, status, dialogue_done, repair_done, fsrs_done, review_items_json, started_at)
           VALUES ('s1', 'owner', ?, 'evening', 0, 1, 'completed', 1, 1, 1, ?, ?)`
        )
        .bind(
          d1,
          JSON.stringify([
            {
              id: "r1",
              wrongQuote: "weil ich habe Zeit",
              promptUk: "Перевір позицію дієслова",
              grammarHint: "weil -> кінець",
              targetRight: "weil ich Zeit habe",
              patternCode: "satzklammer_nebensatz",
              repaired: true,
            },
          ]),
          `${d1}T18:00:00.000Z`
        )
        .run();

      await db
        .prepare(
          `INSERT INTO fluency_recordings (id, user_id, session_date, topic_key, topic_title, round_number, phase, transcript, speech_rate_spm, pause_count, created_at)
           VALUES ('f1', 'owner', ?, 'daily', 'День', 3, 0, 'Hallo', 110, 8, ?),
                  ('f2', 'owner', ?, 'daily', 'День', 3, 0, 'Hallo Welt', 140, 4, ?)`
        )
        .bind(d1, `${d1}T19:00:00.000Z`, d2, `${d2}T19:00:00.000Z`)
        .run();

      await db
        .prepare(
          `UPDATE user_profile SET telegram_chat_id = '55555' WHERE id = 'owner'`
        )
        .run();
      await db
        .prepare(
          `UPDATE fsrs_cards SET lapses = 4, reps = 9 WHERE user_id = 'owner' AND phrase_de = 'warten auf (+ Akk)'`
        )
        .run();

      // 1) Overview (0 AI tokens)
      const ovRes = await callWorker(env, `/api/monthly/overview?month=${monthKey}`, {
        headers,
      });
      expect(ovRes.status).toBe(200);
      const ov = (await ovRes.json()) as {
        stats: {
          activeDays: number;
          dialogueSessions: number;
          fluency: { speechRateDelta: number };
          hardestCards: { phrase_de: string; lapses: number }[];
        };
      };
      expect(ov.stats.activeDays).toBeGreaterThanOrEqual(1);
      expect(ov.stats.dialogueSessions).toBe(1);
      expect(ov.stats.fluency.speechRateDelta).toBe(30);
      expect(ov.stats.hardestCards[0].phrase_de).toBe("warten auf (+ Akk)");

      // 2) Start checkpoint WITHOUT AI -> uses deterministic fallback prompt
      const startRes = await callWorker(env, "/api/monthly/checkpoint/start", {
        method: "POST",
        headers,
        body: JSON.stringify({ monthKey }),
      });
      expect(startRes.status).toBe(201);
      const started = (await startRes.json()) as {
        review: {
          status: string;
          drill_items: { id: string; targetDe: string }[];
          production_prompt: { targetChunks: string[] };
        };
      };
      expect(started.review.status).toBe("in_progress");
      expect(started.review.drill_items.length).toBeGreaterThanOrEqual(2);
      expect(started.review.production_prompt.targetChunks.length).toBeGreaterThanOrEqual(2);

      // 3) Answer drill item (correct)
      const firstDrill = started.review.drill_items[0];
      const drillRes = await callWorker(env, "/api/monthly/checkpoint/drill", {
        method: "POST",
        headers,
        body: JSON.stringify({
          monthKey,
          itemId: firstDrill.id,
          answerText: firstDrill.targetDe,
        }),
      });
      expect(drillRes.status).toBe(200);
      const drillJson = (await drillRes.json()) as {
        item: { passed: boolean };
        drillScorePct: number;
      };
      expect(drillJson.item.passed).toBe(true);
      expect(drillJson.drillScorePct).toBeGreaterThan(0);

      // 4) Complete checkpoint with mocked AI verdict
      const envWithAi = makeEnv(db, {
        TELEGRAM_BOT_TOKEN: "123:SYNTHETIC",
        AI: {
          async run() {
            return {
              response: JSON.stringify({
                summaryUk: "Дуже сильний місяць, стабільний прогрес!",
                strengthsUk: ["Впевнене використання чанків"],
                nextMonthFocusUk: ["Тримати темп мовлення"],
                phaseRecommendation: "consider_next",
                phaseNoteUk: "Ще 2–3 тижні і можна переходити на B1 → B2.",
                productionScorePct: 82,
              }),
            };
          },
        } as unknown as Ai,
      });

      const compRes = await callWorker(envWithAi, "/api/monthly/checkpoint/complete", {
        method: "POST",
        headers,
        body: JSON.stringify({
          monthKey,
          responseText:
            "Diesen Monat habe ich viel geübt. Ich warte auf einen Termin und gebe dir morgen Bescheid, weil wir eine Entscheidung treffen müssen.",
        }),
      });
      expect(compRes.status).toBe(200);
      const compJson = (await compRes.json()) as {
        review: { status: string; overall_score_pct: number; verdict: { summaryUk: string } };
      };
      expect(compJson.review.status).toBe("completed");
      expect(compJson.review.overall_score_pct).toBeGreaterThan(0);
      expect(compJson.review.verdict.summaryUk).toContain("сильний місяць");

      // 5) Send Telegram summary
      const tgRes = await callWorker(envWithAi, "/api/monthly/checkpoint/send-telegram", {
        method: "POST",
        headers,
        body: JSON.stringify({ monthKey }),
      });
      expect(tgRes.status).toBe(200);
      expect(((await tgRes.json()) as { sent: boolean }).sent).toBe(true);
      expect(tgMessage).toContain("Підсумок місяця");

      // 6) Verify cascade cleanup when deleting a member
      await seedNewMember(db, {
        userId: "tg_999",
        displayName: "Brother",
        phase: 1,
        telegramUserId: "999",
        telegramChatId: "999",
      });
      await db
        .prepare(
          `INSERT INTO monthly_reviews (id, user_id, month_key, phase, updated_at)
           VALUES ('mr-b1', 'tg_999', ?, 1, ?)`
        )
        .bind(monthKey, new Date().toISOString())
        .run();

      await callWorker(envWithAi, "/api/family/members/tg_999", {
        method: "DELETE",
        headers,
      });
      const left = await db
        .prepare("SELECT COUNT(*) as cnt FROM monthly_reviews WHERE user_id = 'tg_999'")
        .first<{ cnt: number }>();
      expect(left?.cnt).toBe(0);
    } finally {
      sqlite.close();
    }
  });
});
