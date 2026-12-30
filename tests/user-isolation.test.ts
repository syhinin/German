import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../src/worker/index";
import type { AppEnv } from "../src/worker/types";
import { createMigratedTestDb } from "./helpers/sqlite-d1";

const TEST_PIN = "test-owner-pin-isolation";
const TEST_BOT_TOKEN = "999999:synthetic_isolation_token";
const TEST_WEBHOOK_SECRET = "synthetic-webhook-secret-iso";
const TEST_OWNER_TG_ID = "100001";
const MEMBER_A_TG_ID = "422631994"; // Жека
const MEMBER_B_TG_ID = "6516892530"; // Діма
const STRANGER_TG_ID = "999888777";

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

async function setupUsers(env: AppEnv) {
  const ownerHeaders = {
    "X-App-Pin": TEST_PIN,
    "Content-Type": "application/json",
  };
  await callWorker(env, "/api/today", { headers: ownerHeaders });

  const createAndJoin = async (label: string, tgId: string) => {
    const invRes = await callWorker(env, "/api/family/invites", {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({ label, initialPhase: 0, maxUses: 1 }),
    });
    expect(invRes.status).toBe(201);
    const { invite } = (await invRes.json()) as { invite: { code: string } };

    const whRes = await callWorker(env, "/webhook/telegram", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Telegram-Bot-Api-Secret-Token": TEST_WEBHOOK_SECRET,
      },
      body: JSON.stringify({
        message: {
          chat: { id: Number(tgId) },
          from: { id: Number(tgId), first_name: label },
          text: `/start invite_${invite.code}`,
        },
      }),
    });
    expect(whRes.status).toBe(200);

    const nowSec = Math.floor(Date.now() / 1000);
    const initData = await signTelegramInitData(
      {
        auth_date: String(nowSec - 10),
        user: JSON.stringify({ id: Number(tgId), first_name: label }),
      },
      TEST_BOT_TOKEN
    );
    return {
      userId: `tg_${tgId}`,
      headers: {
        "X-Telegram-Init-Data": initData,
        "Content-Type": "application/json",
      },
    };
  };

  const memberA = await createAndJoin("Жека", MEMBER_A_TG_ID);
  const memberB = await createAndJoin("Діма", MEMBER_B_TG_ID);
  return { ownerHeaders, memberA, memberB };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Strict Per-User Data Isolation & Auth Hardening", () => {
  it("isolates listening, interleaving, scenario usage, bridge imports, audio stats, and cascade delete", async () => {
    const { db, sqlite } = createMigratedTestDb();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/getMe")) {
        return new Response(
          JSON.stringify({ ok: true, result: { username: "DeLern_bot" } }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    try {
      const env = makeEnv(db);
      const { ownerHeaders, memberA, memberB } = await setupUsers(env);

      // 1) Cache-Control & Vary headers on protected API responses
      const todayRes = await callWorker(env, "/api/today", { headers: memberA.headers });
      expect(todayRes.status).toBe(200);
      expect(todayRes.headers.get("Cache-Control")).toBe("no-store, private");
      expect(todayRes.headers.get("Vary")).toContain("X-Telegram-Init-Data");

      // 2) Listening progress isolation (built-in clip lc-p0-de)
      const completeRes = await callWorker(env, "/api/listening/clips/lc-p0-de/complete", {
        method: "POST",
        headers: memberA.headers,
        body: JSON.stringify({ singlePassScore: 100, incrementShadowing: true }),
      });
      expect(completeRes.status).toBe(200);
      const completeJson = (await completeRes.json()) as {
        clip: { single_pass_score: number | null; shadowing_runs: number };
      };
      expect(completeJson.clip.single_pass_score).toBe(100);
      expect(completeJson.clip.shadowing_runs).toBe(1);

      for (const h of [ownerHeaders, memberB.headers]) {
        const listRes = await callWorker(env, "/api/listening/clips", { headers: h });
        const { clips } = (await listRes.json()) as {
          clips: { id: string; single_pass_score: number | null; shadowing_runs: number }[];
        };
        const clip = clips.find((c) => c.id === "lc-p0-de");
        expect(clip?.single_pass_score).toBeNull();
        expect(clip?.shadowing_runs).toBe(0);
      }

      // 3) Interleaving progress isolation (built-in item il-p0-3)
      const ilAnsRes = await callWorker(env, "/api/interleaving/answer", {
        method: "POST",
        headers: memberA.headers,
        body: JSON.stringify({ itemId: "il-p0-3", answerText: "completely wrong answer" }),
      });
      expect(ilAnsRes.status).toBe(200);

      const deckA = (await (
        await callWorker(env, "/api/interleaving/deck", { headers: memberA.headers })
      ).json()) as { stats: { totalAttempts: number; accuracyPct: number | null } };
      expect(deckA.stats.totalAttempts).toBe(1);
      expect(deckA.stats.accuracyPct).toBe(0);

      for (const h of [ownerHeaders, memberB.headers]) {
        const deckOther = (await (
          await callWorker(env, "/api/interleaving/deck", { headers: h })
        ).json()) as { stats: { totalAttempts: number; accuracyPct: number | null } };
        expect(deckOther.stats.totalAttempts).toBe(0);
        expect(deckOther.stats.accuracyPct).toBeNull();
      }

      // 4) Scenario usage isolation (sc-p0-d3)
      const sessRes = await callWorker(env, "/api/sessions", {
        method: "POST",
        headers: memberA.headers,
        body: JSON.stringify({ scenarioId: "sc-p0-d3", forceNew: true }),
      });
      expect(sessRes.status).toBe(201);

      const scA = (await (
        await callWorker(env, "/api/scenarios?phase=0", { headers: memberA.headers })
      ).json()) as { scenarios: { id: string; used_count: number }[] };
      expect(scA.scenarios.find((s) => s.id === "sc-p0-d3")?.used_count).toBe(1);

      for (const h of [ownerHeaders, memberB.headers]) {
        const scOther = (await (
          await callWorker(env, "/api/scenarios?phase=0", { headers: h })
        ).json()) as { scenarios: { id: string; used_count: number }[] };
        expect(scOther.scenarios.find((s) => s.id === "sc-p0-d3")?.used_count).toBe(0);
      }

      // 5) Gemini Bridge pack isolation (packs, scenarios, clips, interleaving items, cards)
      const bridgePack = {
        title: "Приватний пакет Жеки",
        phase: 0,
        scenarios: [
          {
            day_of_week: 1,
            title: "Приватний сценарій Жеки",
            ai_role: "Kollege Test",
            situation_uk: "Це приватна ситуація лише для одного учасника.",
            situation_de: "Das ist eine private Situation nur für einen Nutzer.",
            system_prompt: "Sprich klar und freundlich auf A2+/B1 Niveau.",
          },
        ],
        cards: [
          {
            phrase_de: "die Privatsache",
            translation_uk: "приватна справа",
            context_sentence: "Das ist meine Privatsache.",
          },
        ],
        listening_clips: [
          {
            title: "Приватний кліп Жеки",
            transcript_clean: "Hallo, das ist mein privater Hörtext für das Training heute.",
          },
        ],
        interleaving_items: [
          {
            category: "connector",
            prompt_uk: "Приватне завдання Жеки",
            source_sentence_de: "Ich lerne Deutsch, ___ es mir Spaß macht.",
            target_structure: "weil",
            answer_de: "Ich lerne Deutsch, weil es mir Spaß macht.",
            contrast_note_uk: "Після weil дієслово стоїть у кінці.",
          },
        ],
      };

      const importRes = await callWorker(env, "/api/bridge/import", {
        method: "POST",
        headers: memberA.headers,
        body: JSON.stringify({ rawJson: JSON.stringify(bridgePack) }),
      });
      expect(importRes.status).toBe(201);

      const packsA = (await (
        await callWorker(env, "/api/bridge/packs", { headers: memberA.headers })
      ).json()) as { packs: { title: string }[] };
      expect(packsA.packs.some((p) => p.title === "Приватний пакет Жеки")).toBe(true);

      const clipsA = (await (
        await callWorker(env, "/api/listening/clips", { headers: memberA.headers })
      ).json()) as { clips: { id: string; title: string }[] };
      const privateClip = clipsA.clips.find((c) => c.title === "Приватний кліп Жеки");
      expect(privateClip).toBeTruthy();

      const deckAAfter = (await (
        await callWorker(env, "/api/interleaving/deck", { headers: memberA.headers })
      ).json()) as { deck: { id: string; prompt_uk: string }[] };
      const privateItem = deckAAfter.deck.find((i) => i.prompt_uk === "Приватне завдання Жеки");
      expect(privateItem).toBeTruthy();

      for (const h of [ownerHeaders, memberB.headers]) {
        const packsOther = (await (
          await callWorker(env, "/api/bridge/packs", { headers: h })
        ).json()) as { packs: { title: string }[] };
        expect(packsOther.packs.some((p) => p.title === "Приватний пакет Жеки")).toBe(false);

        const scOther = (await (
          await callWorker(env, "/api/scenarios?phase=0", { headers: h })
        ).json()) as { scenarios: { title: string }[] };
        expect(scOther.scenarios.some((s) => s.title === "Приватний сценарій Жеки")).toBe(false);

        const clipsOther = (await (
          await callWorker(env, "/api/listening/clips", { headers: h })
        ).json()) as { clips: { title: string }[] };
        expect(clipsOther.clips.some((c) => c.title === "Приватний кліп Жеки")).toBe(false);

        const deckOther = (await (
          await callWorker(env, "/api/interleaving/deck", { headers: h })
        ).json()) as { deck: { prompt_uk: string }[] };
        expect(deckOther.deck.some((i) => i.prompt_uk === "Приватне завдання Жеки")).toBe(false);

        const cardsOther = (await (
          await callWorker(env, "/api/fsrs/cards", { headers: h })
        ).json()) as { cards: { phrase_de: string }[] };
        expect(cardsOther.cards.some((c) => c.phrase_de === "die Privatsache")).toBe(false);

        // Cross-user write attempts to private imported content -> 404
        const clipMutate = await callWorker(
          env,
          `/api/listening/clips/${privateClip!.id}/complete`,
          {
            method: "POST",
            headers: h,
            body: JSON.stringify({ singlePassScore: 50 }),
          }
        );
        expect(clipMutate.status).toBe(404);

        const itemMutate = await callWorker(env, "/api/interleaving/answer", {
          method: "POST",
          headers: h,
          body: JSON.stringify({ itemId: privateItem!.id, answerText: "weil" }),
        });
        expect(itemMutate.status).toBe(404);
      }

      // 6) Audio storage stats & cross-user blob access isolation
      const form = new FormData();
      form.append(
        "meta",
        JSON.stringify({
          topicKey: "iso-topic",
          topicTitle: "Isolation Test",
          roundNumber: 3,
          transcript: "Ich spreche heute über meinen Tag.",
          isCheckpoint: true,
        })
      );
      form.append("audio", new File([new Uint8Array([1, 2, 3, 4, 5])], "r3.webm", { type: "audio/webm" }));

      const uploadRes = await callWorker(env, "/api/fluency/recordings", {
        method: "POST",
        headers: { "X-Telegram-Init-Data": memberA.headers["X-Telegram-Init-Data"] },
        body: form,
      });
      expect(uploadRes.status).toBe(201);
      const uploaded = (await uploadRes.json()) as {
        recording: { audio_id: string };
      };
      expect(uploaded.recording.audio_id).toBeTruthy();

      const recA = (await (
        await callWorker(env, "/api/fluency/recordings", { headers: memberA.headers })
      ).json()) as { storageStats: { count: number; totalBytes: number } };
      expect(recA.storageStats.count).toBe(1);
      expect(recA.storageStats.totalBytes).toBe(5);

      const recOwner = (await (
        await callWorker(env, "/api/fluency/recordings", { headers: ownerHeaders })
      ).json()) as { storageStats: { count: number; totalBytes: number } };
      expect(recOwner.storageStats.count).toBe(0);
      expect(recOwner.storageStats.totalBytes).toBe(0);

      const ownerAudioRes = await callWorker(
        env,
        `/api/audio/${uploaded.recording.audio_id}`,
        { headers: ownerHeaders }
      );
      expect(ownerAudioRes.status).toBe(404);

      const ownAudioRes = await callWorker(
        env,
        `/api/audio/${uploaded.recording.audio_id}`,
        { headers: memberA.headers }
      );
      expect(ownAudioRes.status).toBe(200);
      expect(ownAudioRes.headers.get("Vary")).toContain("X-Telegram-Init-Data");

      // 7) Session / FSRS / Radar / Exam isolation
      const lesenRes = await callWorker(env, "/api/exam/tasks", { headers: memberA.headers });
      const lesenData = (await lesenRes.json()) as {
        lesenTasks: { id: string; gaps: { gapNumber: number; correctIndex: number }[] }[];
      };
      const answers: Record<string, number> = {};
      for (const g of lesenData.lesenTasks[0].gaps) {
        answers[String(g.gapNumber)] = g.correctIndex;
      }
      await callWorker(env, "/api/exam/simulate", {
        method: "POST",
        headers: memberA.headers,
        body: JSON.stringify({
          module: "lesen",
          taskId: lesenData.lesenTasks[0].id,
          answers,
        }),
      });

      const ownerExam = (await (
        await callWorker(env, "/api/exam/tasks", { headers: ownerHeaders })
      ).json()) as { history: unknown[] };
      expect(ownerExam.history.length).toBe(0);

      const ownerRadar = (await (
        await callWorker(env, "/api/radar", { headers: ownerHeaders })
      ).json()) as { summary: { activeDaysLast28: number } };
      expect(ownerRadar.summary.activeDaysLast28).toBe(0);

      // 8) Member cascade deletion purges new per-user tables & imported catalog rows
      const delRes = await callWorker(env, `/api/family/members/${memberA.userId}`, {
        method: "DELETE",
        headers: ownerHeaders,
      });
      expect(delRes.status).toBe(200);

      const countFor = async (sql: string) => {
        const row = await db.prepare(sql).bind(memberA.userId).first<{ cnt: number }>();
        return row?.cnt ?? 0;
      };
      expect(await countFor("SELECT COUNT(*) as cnt FROM user_listening_progress WHERE user_id = ?")).toBe(0);
      expect(await countFor("SELECT COUNT(*) as cnt FROM user_interleaving_progress WHERE user_id = ?")).toBe(0);
      expect(await countFor("SELECT COUNT(*) as cnt FROM user_scenario_usage WHERE user_id = ?")).toBe(0);
      expect(await countFor("SELECT COUNT(*) as cnt FROM content_packs WHERE user_id = ?")).toBe(0);
      expect(await countFor("SELECT COUNT(*) as cnt FROM scenarios WHERE user_id = ?")).toBe(0);
      expect(await countFor("SELECT COUNT(*) as cnt FROM listening_clips WHERE user_id = ?")).toBe(0);
      expect(await countFor("SELECT COUNT(*) as cnt FROM interleaving_items WHERE user_id = ?")).toBe(0);

      // Owner and memberB profiles remain intact
      const membersAfter = (await (
        await callWorker(env, "/api/family", { headers: ownerHeaders })
      ).json()) as { members: { id: string }[] };
      expect(membersAfter.members.map((m) => m.id).sort()).toEqual(
        ["owner", memberB.userId].sort()
      );
    } finally {
      sqlite.close();
    }
  });

  it("never falls back from Telegram initData to owner X-App-Pin", async () => {
    const { db, sqlite } = createMigratedTestDb();
    try {
      const env = makeEnv(db);
      const nowSec = Math.floor(Date.now() / 1000);

      // Valid uninvited Telegram initData + valid owner PIN -> MUST return 401 INVITE_REQUIRED
      const strangerInitData = await signTelegramInitData(
        {
          auth_date: String(nowSec - 10),
          user: JSON.stringify({ id: Number(STRANGER_TG_ID), first_name: "Stranger" }),
        },
        TEST_BOT_TOKEN
      );
      const uninvitedRes = await callWorker(env, "/api/today", {
        headers: {
          "X-Telegram-Init-Data": strangerInitData,
          "X-App-Pin": TEST_PIN,
        },
      });
      expect(uninvitedRes.status).toBe(401);
      const uninvitedBody = (await uninvitedRes.json()) as { code: string };
      expect(uninvitedBody.code).toBe("INVITE_REQUIRED");

      // Expired Telegram initData + valid owner PIN -> MUST return 401 TELEGRAM_EXPIRED
      const expiredInitData = await signTelegramInitData(
        {
          auth_date: String(nowSec - 90000),
          user: JSON.stringify({ id: Number(TEST_OWNER_TG_ID), first_name: "Owner" }),
        },
        TEST_BOT_TOKEN
      );
      const expiredRes = await callWorker(env, "/api/today", {
        headers: {
          "X-Telegram-Init-Data": expiredInitData,
          "X-App-Pin": TEST_PIN,
        },
      });
      expect(expiredRes.status).toBe(401);
      const expiredBody = (await expiredRes.json()) as { code: string };
      expect(expiredBody.code).toBe("TELEGRAM_EXPIRED");
    } finally {
      sqlite.close();
    }
  });
});
