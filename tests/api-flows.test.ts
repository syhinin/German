import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../src/worker/index";
import type { AppEnv } from "../src/worker/types";
import { createMigratedTestDb } from "./helpers/sqlite-d1";

const TEST_PIN = "test-flows-pin-4321";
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
    AI: {
      async run() {
        return { response: '{"ok":true}' };
      },
    } as unknown as Ai,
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

describe("Full Backend Feature & Bug Regression Flows (SQLite D1)", () => {
  it("supports profile updates reflected in /api/today", async () => {
    const { db, sqlite } = createMigratedTestDb();
    try {
      const env = makeEnv(db);
      const patchRes = await callWorker(env, "/api/profile", {
        method: "PATCH",
        headers,
        body: JSON.stringify({
          phase: 1,
          session_mode: "15+15",
          target_exam: "goethe",
          tts_voice: "de-DE-Chirp3-HD-Fenrir",
          speech_rate: 1.05,
          weekly_goal: 5,
          interests: ["AI", "Finanzen"],
        }),
      });
      expect(patchRes.status).toBe(200);

      const todayRes = await callWorker(env, "/api/today", { headers });
      expect(todayRes.status).toBe(200);
      const today = (await todayRes.json()) as {
        profile: {
          phase: number;
          session_mode: string;
          target_exam: string;
          tts_voice: string;
          speech_rate: number;
          weekly_goal: number;
          interests: string[];
        };
      };
      expect(today.profile.phase).toBe(1);
      expect(today.profile.session_mode).toBe("15+15");
      expect(today.profile.target_exam).toBe("goethe");
      expect(today.profile.tts_voice).toBe("de-DE-Chirp3-HD-Fenrir");
      expect(today.profile.speech_rate).toBe(1.05);
      expect(today.profile.weekly_goal).toBe(5);
      expect(today.profile.interests).toEqual(["AI", "Finanzen"]);
    } finally {
      sqlite.close();
    }
  });

  it("runs complete dialogue lifecycle and falls back cleanly on bad primary LLM JSON (Bug 1)", async () => {
    const { db, sqlite } = createMigratedTestDb();
    try {
      let aiCall = 0;
      const env = makeEnv(db, {
        AI: {
          async run(model: string, payload: Record<string, unknown>) {
            aiCall++;
            const sys = String(
              ((payload.messages as Array<{ content: string }>)?.[0]?.content ?? "")
            );
            // Turn reply: simulate primary returning invalid truncated thought output
            if (sys.includes("roleplaying a realistic German")) {
              if (model.includes("llama-3.3")) {
                return { response: "<thought>truncated reasoning..." };
              }
              return {
                response: JSON.stringify({
                  replyDe: "Kein Problem! Kannst du das bitte noch einmal kurz auf Deutsch erklären?",
                  recastNoteUk: "Спробуй сформулювати цю думку німецькою.",
                  hints: ["Ich warte noch auf ..."],
                  targetConnectorUsed: false,
                }),
              };
            }
            if (sys.includes("DaF diagnostician")) {
              return {
                response: JSON.stringify({
                  repairs: [
                    {
                      wrongQuote: "weil ich habe einen Termin",
                      promptUk: "Перевір позицію дієслова після weil.",
                      grammarHint: "weil -> Verb ans Ende",
                      targetRight: "weil ich einen Termin habe",
                      patternCode: "satzklammer_nebensatz",
                    },
                  ],
                  upgrades: [
                    {
                      originalPhrase: "Es dauert länger.",
                      noteUk: "Природніша бізнес-фраза",
                      naturalVersion: "Das zieht sich leider noch etwas.",
                      formalVersion: "Die Fertigstellung verzögert sich geringfügig.",
                      chunks: [
                        {
                          phraseDe: "sich verzögern",
                          articleOrPattern: "Verb",
                          translationUk: "затримуватися",
                          contextSentence: "Der Termin verzögert sich leider um zwei Tage.",
                          register: "bildungssprache",
                        },
                      ],
                    },
                  ],
                  patternStats: [
                    { patternCode: "satzklammer_nebensatz", occurrences: 1, correctUses: 0 },
                  ],
                }),
              };
            }
            if (sys.includes("self-repair attempt")) {
              return {
                response: JSON.stringify({
                  passed: true,
                  feedbackUk: "Чудово! Дієслово тепер у кінці.",
                  canonicalDe: "weil ich einen Termin habe",
                }),
              };
            }
            return { response: '{"ok":true}' };
          },
        } as unknown as Ai,
      });

      // 1) Start session
      const startRes = await callWorker(env, "/api/sessions", {
        method: "POST",
        headers,
        body: JSON.stringify({ splitPart: "evening" }),
      });
      expect(startRes.status).toBe(201);
      const { session } = (await startRes.json()) as { session: { id: string } };

      // 2) Resume same-day session
      const resumeRes = await callWorker(env, "/api/sessions", {
        method: "POST",
        headers,
        body: JSON.stringify({ splitPart: "evening" }),
      });
      const resumed = (await resumeRes.json()) as { resumed: boolean; session: { id: string } };
      expect(resumed.resumed).toBe(true);
      expect(resumed.session.id).toBe(session.id);

      // 3) Send English dictation -> primary fails format, fallback returns valid German reply
      const turnRes = await callWorker(env, `/api/sessions/${session.id}/turn`, {
        method: "POST",
        headers,
        body: JSON.stringify({ userText: "There is some test about AI, understanding what I have said." }),
      });
      expect(turnRes.status).toBe(200);
      const turnJson = (await turnRes.json()) as {
        assistantTurn: { text: string };
        model: string;
      };
      expect(turnJson.assistantTurn.text).toContain("auf Deutsch");
      expect(turnJson.model).toContain("gemma-4");
      expect(aiCall).toBeGreaterThanOrEqual(2);

      // 4) Analyze session
      const analyzeRes = await callWorker(env, `/api/sessions/${session.id}/analyze`, {
        method: "POST",
        headers,
      });
      expect(analyzeRes.status).toBe(200);
      const analyzeJson = (await analyzeRes.json()) as {
        session: {
          review_items: { id: string }[];
          upgrades: { id: string; chunks: { phraseDe: string }[] }[];
        };
      };
      expect(analyzeJson.session.review_items).toHaveLength(1);
      expect(analyzeJson.session.upgrades).toHaveLength(1);

      // 5) Submit self-repair
      const repairId = analyzeJson.session.review_items[0].id;
      const repairRes = await callWorker(
        env,
        `/api/sessions/${session.id}/repair/${repairId}`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({ attemptText: "weil ich einen Termin habe" }),
        }
      );
      expect(repairRes.status).toBe(200);
      const repairJson = (await repairRes.json()) as { allRepaired: boolean; item: { repaired: boolean } };
      expect(repairJson.item.repaired).toBe(true);
      expect(repairJson.allRepaired).toBe(true);

      // 6) Save upgrade chunk to FSRS (dedup on repeat)
      const upgradeId = analyzeJson.session.upgrades[0].id;
      const save1 = await callWorker(env, `/api/sessions/${session.id}/upgrade-save`, {
        method: "POST",
        headers,
        body: JSON.stringify({ upgradeId, chunkIndex: 0 }),
      });
      expect(save1.status).toBe(200);
      expect(((await save1.json()) as { alreadyExisted: boolean }).alreadyExisted).toBe(false);

      const save2 = await callWorker(env, `/api/sessions/${session.id}/upgrade-save`, {
        method: "POST",
        headers,
        body: JSON.stringify({ upgradeId, chunkIndex: 0 }),
      });
      expect(((await save2.json()) as { alreadyExisted: boolean }).alreadyExisted).toBe(true);

      // 7) Complete session & verify weeklyCompleted updates in /api/today
      const patchRes = await callWorker(env, `/api/sessions/${session.id}/blocks`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({ complete: true, fsrs_done: true }),
      });
      expect(patchRes.status).toBe(200);
      const todayAfter = (await (await callWorker(env, "/api/today", { headers })).json()) as {
        weeklyCompleted: number;
      };
      expect(todayAfter.weeklyCompleted).toBe(1);
    } finally {
      sqlite.close();
    }
  });

  it("handles voice STT (base64 & FormData) and sanitizes TTS input (Bug 3)", async () => {
    const { db, sqlite } = createMigratedTestDb();
    let capturedGoogleText = "";
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("texttospeech.googleapis.com")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as { input: { text: string } };
        capturedGoogleText = body.input.text;
        return new Response(
          JSON.stringify({ audioContent: btoa("FAKE-MP3-BYTES") }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response("unexpected", { status: 500 });
    });

    try {
      const env = makeEnv(db, {
        GOOGLE_TTS_API_KEY: "synthetic-google-key",
        AI: {
          async run() {
            return { text: "Guten Tag aus Berlin", word_count: 4 };
          },
        } as unknown as Ai,
      });

      // STT base64
      const sttRes = await callWorker(env, "/api/voice/stt", {
        method: "POST",
        headers,
        body: JSON.stringify({ audioBase64: btoa("audio-bytes") }),
      });
      expect(sttRes.status).toBe(200);
      const sttJson = (await sttRes.json()) as { text: string; wordCount: number };
      expect(sttJson.text).toBe("Guten Tag aus Berlin");
      expect(sttJson.wordCount).toBe(4);

      // STT empty rejected
      const badStt = await callWorker(env, "/api/voice/stt", {
        method: "POST",
        headers,
        body: JSON.stringify({}),
      });
      expect(badStt.status).toBe(400);

      // TTS strips (+ Akk) before hitting Google API
      const ttsRes = await callWorker(env, "/api/voice/tts", {
        method: "POST",
        headers,
        body: JSON.stringify({ text: "warten auf (+ Akk)" }),
      });
      expect(ttsRes.status).toBe(200);
      expect(capturedGoogleText).toBe("warten auf.");

      // Usage endpoint reflects charged chars
      const usageRes = await callWorker(env, "/api/voice/usage", { headers });
      expect(usageRes.status).toBe(200);
      const usageJson = (await usageRes.json()) as { usage: { usedChars: number } };
      expect(usageJson.usage.usedChars).toBe("warten auf.".length);
    } finally {
      sqlite.close();
    }
  });

  it("handles FSRS review queue, search, create, and delete", async () => {
    const { db, sqlite } = createMigratedTestDb();
    try {
      const env = makeEnv(db);
      const dueRes = await callWorker(env, "/api/fsrs/due", { headers });
      expect(dueRes.status).toBe(200);
      const due = (await dueRes.json()) as { cards: { id: string; previews: unknown[] }[] };
      expect(due.cards.length).toBeGreaterThanOrEqual(8);
      expect(due.cards[0].previews).toHaveLength(4);

      const revRes = await callWorker(env, "/api/fsrs/review", {
        method: "POST",
        headers,
        body: JSON.stringify({ cardId: due.cards[0].id, rating: 3 }),
      });
      expect(revRes.status).toBe(200);

      const createRes = await callWorker(env, "/api/fsrs/cards", {
        method: "POST",
        headers,
        body: JSON.stringify({
          phrase_de: "Abhilfe schaffen",
          translation_uk: "усунути проблему",
          context_sentence: "Wir müssen zeitnah Abhilfe schaffen.",
        }),
      });
      expect(createRes.status).toBe(201);
      const { card } = (await createRes.json()) as { card: { id: string } };

      const searchRes = await callWorker(env, "/api/fsrs/cards?q=Abhilfe", { headers });
      const searchJson = (await searchRes.json()) as { cards: { id: string }[] };
      expect(searchJson.cards.some((c) => c.id === card.id)).toBe(true);

      const delRes = await callWorker(env, `/api/fsrs/cards/${card.id}`, {
        method: "DELETE",
        headers,
      });
      expect(delRes.status).toBe(200);
    } finally {
      sqlite.close();
    }
  });

  it("handles monologue recordings, D1 audio serving, pitstop, and Time Machine compare", async () => {
    const { db, sqlite } = createMigratedTestDb();
    try {
      const env = makeEnv(db, {
        AI: {
          async run(_m: string, payload: Record<string, unknown>) {
            const prompt = String(
              ((payload.messages as Array<{ content: string }>)?.[1]?.content ?? "")
            );
            if (prompt.includes("Pit-Stop")) {
              return {
                response: JSON.stringify({
                  grammarFixUk: "Зверни увагу на порядок слів після weil.",
                  wrongQuote: "weil ich habe Zeit",
                  rightQuote: "weil ich Zeit habe",
                  patternCode: "satzklammer_nebensatz",
                  upgrades: [
                    {
                      phraseDe: "darüber hinaus",
                      translationUk: "крім того",
                      exampleDe: "Darüber hinaus spare ich viel Zeit.",
                    },
                  ],
                }),
              };
            }
            return {
              response: JSON.stringify({
                summaryUk: "Темп зріс і пауз стало менше.",
                improvementsUk: ["Швидше формулювання"],
                nextFocusUk: "Додай більше конекторів.",
                progressVerdict: "improved",
              }),
            };
          },
        } as unknown as Ai,
      });

      const topicsRes = await callWorker(env, "/api/fluency/topics", { headers });
      expect(topicsRes.status).toBe(200);

      // Upload Round 1
      const form1 = new FormData();
      form1.append(
        "meta",
        JSON.stringify({
          topicKey: "daily-routine",
          topicTitle: "Мій день",
          roundNumber: 1,
          transcript: "Ich arbeite viel weil ich habe Termine.",
          speechRateSpm: 120,
          articulationRateSpm: 160,
          meanLengthRun: 5.2,
          pauseCount: 8,
          isCheckpoint: true,
        })
      );
      const r1Res = await callWorker(env, "/api/fluency/recordings", {
        method: "POST",
        headers: { "X-App-Pin": TEST_PIN },
        body: form1,
      });
      expect(r1Res.status).toBe(201);
      const r1 = (await r1Res.json()) as { recording: { id: string } };

      // Pitstop
      const psRes = await callWorker(env, "/api/fluency/pitstop", {
        method: "POST",
        headers,
        body: JSON.stringify({ recordingId: r1.recording.id }),
      });
      expect(psRes.status).toBe(200);

      // Upload Round 3 checkpoint WITH audio BLOB
      const form3 = new FormData();
      form3.append(
        "meta",
        JSON.stringify({
          topicKey: "daily-routine",
          topicTitle: "Мій день",
          roundNumber: 3,
          transcript: "Ich arbeite strukturiert, weil ich viele Termine habe.",
          speechRateSpm: 150,
          articulationRateSpm: 180,
          meanLengthRun: 7.4,
          pauseCount: 4,
          isCheckpoint: true,
        })
      );
      form3.append(
        "audio",
        new File([new Uint8Array([10, 20, 30, 40])], "round3.webm", { type: "audio/webm" })
      );
      const r3Res = await callWorker(env, "/api/fluency/recordings", {
        method: "POST",
        headers: { "X-App-Pin": TEST_PIN },
        body: form3,
      });
      expect(r3Res.status).toBe(201);
      const r3 = (await r3Res.json()) as { recording: { id: string; audio_id: string } };
      expect(r3.recording.audio_id).toBeTruthy();

      // Serve audio BLOB
      const audioRes = await callWorker(env, `/api/audio/${r3.recording.audio_id}`, {
        headers: { "X-App-Pin": TEST_PIN },
      });
      expect(audioRes.status).toBe(200);
      expect(audioRes.headers.get("Content-Type")).toBe("audio/webm");

      // Compare Time Machine
      const cmpRes = await callWorker(env, "/api/fluency/compare", {
        method: "POST",
        headers,
        body: JSON.stringify({ olderId: r1.recording.id, newerId: r3.recording.id }),
      });
      expect(cmpRes.status).toBe(200);
      const cmp = (await cmpRes.json()) as { deltas: { speechRateSpm: number } };
      expect(cmp.deltas.speechRateSpm).toBe(30);
    } finally {
      sqlite.close();
    }
  });

  it("handles listening clips (de-DE only) and podcast generation with raw newlines in LLM JSON (Bug 4)", async () => {
    const { db, sqlite } = createMigratedTestDb();
    try {
      const env = makeEnv(db, {
        TELEGRAM_BOT_TOKEN: "999:SYNTHETIC",
        AI: {
          async run() {
            // Simulate raw unescaped newlines inside scriptDe string (common LLM podcast bug!)
            return {
              response:
                '{"title":"Ein Tag in Berlin","summaryUk":"Короткий дайджест про побут у Берліні.","scriptDe":"Hallo zusammen!\n\nHeute sprechen wir über den Alltag in Deutschland. Ich warte auf den Bus und treffe eine Entscheidung.\nBis morgen!","featuredChunks":[{"phraseDe":"eine Entscheidung treffen","translationUk":"ухвалити рішення"}]}',
            };
          },
        } as unknown as Ai,
      });

      const clipsRes = await callWorker(env, "/api/listening/clips", { headers });
      expect(clipsRes.status).toBe(200);
      const { clips } = (await clipsRes.json()) as { clips: { id: string; accent: string }[] };
      expect(clips.length).toBeGreaterThanOrEqual(1);
      expect(clips.every((c) => c.accent === "de-DE")).toBe(true);

      const doneRes = await callWorker(env, `/api/listening/clips/${clips[0].id}/complete`, {
        method: "POST",
        headers,
        body: JSON.stringify({ singlePassScore: 80, incrementShadowing: true }),
      });
      expect(doneRes.status).toBe(200);

      // Generate podcast (Bug 4 regression)
      const podRes = await callWorker(env, "/api/podcasts/generate", {
        method: "POST",
        headers,
        body: JSON.stringify({ sendToTelegram: false }),
      });
      expect(podRes.status).toBe(201);
      const podJson = (await podRes.json()) as {
        podcast: { id: string; title: string; featured_chunks: unknown[] };
      };
      expect(podJson.podcast.title).toBe("Ein Tag in Berlin");
      expect(podJson.podcast.featured_chunks).toHaveLength(1);

      const listRes = await callWorker(env, "/api/podcasts", { headers });
      const listJson = (await listRes.json()) as { podcasts: { id: string }[] };
      expect(listJson.podcasts.some((p) => p.id === podJson.podcast.id)).toBe(true);
    } finally {
      sqlite.close();
    }
  });

  it("handles Stage 3 interleaving, register-flip, writing knockout, and multi-judge exam arbitrator", async () => {
    const { db, sqlite } = createMigratedTestDb();
    try {
      let judgeCalls = 0;
      const env = makeEnv(db, {
        AI: {
          async run(_m: string, payload: Record<string, unknown>) {
            const prompt = String(
              ((payload.messages as Array<{ content: string }>)?.[1]?.content ?? "")
            );
            if (prompt.includes("Register-Flip")) {
              return {
                response: JSON.stringify({
                  informalScore: 85,
                  formalScore: 80,
                  informalFeedbackUk: "Природно для колеги!",
                  formalFeedbackUk: "Добре для керівництва.",
                  violationsUk: [],
                  idealInformalDe: "Sag mal, können wir das kurz verschieben?",
                  idealFormalDe: "Wäre es möglich, die Frist zu verlängern?",
                  chunks: [],
                }),
              };
            }
            if (prompt.includes("Dual-Mode Syntax Feedback")) {
              return {
                response: JSON.stringify({
                  scorePct: 68,
                  knockoutTriggered: true,
                  satzklammerCheckUk: "Рамка речення в цілому коректна.",
                  registerCheckUk: "Замало слів для повного обсягу.",
                  corrections: [],
                  upgrades: [],
                }),
              };
            }
            if (prompt.includes("Judge 1")) {
              judgeCalls++;
              return {
                response: JSON.stringify({
                  totalPct: 50,
                  criteria: [{ name: "Erfüllung", score: 50, maxScore: 100, noteUk: "ok" }],
                  summaryUk: "Сувора оцінка.",
                }),
              };
            }
            if (prompt.includes("Judge 2")) {
              judgeCalls++;
              return {
                response: JSON.stringify({
                  totalPct: 75,
                  criteria: [{ name: "Erfüllung", score: 75, maxScore: 100, noteUk: "ok" }],
                  summaryUk: "Комунікативна оцінка.",
                }),
              };
            }
            if (prompt.includes("Judge 3")) {
              judgeCalls++;
              return {
                response: JSON.stringify({
                  totalPct: 63,
                  criteria: [{ name: "Erfüllung", score: 63, maxScore: 100, noteUk: "ok" }],
                  summaryUk: "Арбітраж.",
                }),
              };
            }
            return {
              response: JSON.stringify({ correct: true, noteUk: "Правильно!" }),
            };
          },
        } as unknown as Ai,
      });

      // Interleaving
      const deckRes = await callWorker(env, "/api/interleaving/deck", { headers });
      expect(deckRes.status).toBe(200);
      const { deck } = (await deckRes.json()) as {
        deck: { id: string; answer_de: string }[];
      };
      expect(deck.length).toBeGreaterThan(0);

      const ilAnsRes = await callWorker(env, "/api/interleaving/answer", {
        method: "POST",
        headers,
        body: JSON.stringify({ itemId: deck[0].id, answerText: deck[0].answer_de }),
      });
      expect(ilAnsRes.status).toBe(200);

      // Register-Flip
      const rfTasks = await callWorker(env, "/api/register-flip/tasks", { headers });
      expect(rfTasks.status).toBe(200);
      const rfEval = await callWorker(env, "/api/register-flip/evaluate", {
        method: "POST",
        headers,
        body: JSON.stringify({
          taskId: "rf-p0-deadline",
          informalText: "Hey, ich brauche halt noch ein paar Tage.",
          formalText: "Ich bitte um Verständnis, dass sich die Abgabe verzögert.",
        }),
      });
      expect(rfEval.status).toBe(200);

      // Writing sprint (knockout <50% words)
      const wTasks = await callWorker(env, "/api/writing/tasks", { headers });
      expect(wTasks.status).toBe(200);
      const wSub = await callWorker(env, "/api/writing/submit", {
        method: "POST",
        headers,
        body: JSON.stringify({
          taskId: "ws-b1-email",
          text: "Sehr geehrte Damen und Herren, ich schreibe Ihnen kurz.",
        }),
      });
      expect(wSub.status).toBe(200);
      const wJson = (await wSub.json()) as {
        submission: { feedback: { knockoutTriggered: boolean } };
      };
      expect(wJson.submission.feedback.knockoutTriggered).toBe(true);

      // Multi-judge Schreiben simulation with >15% divergence -> triggers Judge 3 arbitrator!
      const simRes = await callWorker(env, "/api/exam/simulate", {
        method: "POST",
        headers,
        body: JSON.stringify({
          module: "schreiben",
          taskId: "ex-goethe-b1-schreiben",
          text:
            "Lieber Max, danke für deine Einladung zum Abendessen. Leider kann ich am Freitag nicht kommen, weil ich lange arbeiten muss.",
        }),
      });
      expect(simRes.status).toBe(200);
      const simJson = (await simRes.json()) as {
        simulation: {
          judge1: { totalPct: number };
          judge2: { totalPct: number };
          judge3: { totalPct: number } | null;
          score_low: number;
          score_high: number;
        };
      };
      expect(judgeCalls).toBe(3);
      expect(simJson.simulation.judge3).toBeTruthy();
      expect(simJson.simulation.score_low).toBeLessThanOrEqual(simJson.simulation.score_high);
    } finally {
      sqlite.close();
    }
  });

  it("handles Radar CRUD, Gemini Content Bridge import, and Family invite cleanup", async () => {
    const { db, sqlite } = createMigratedTestDb();
    try {
      const env = makeEnv(db);

      // Radar add -> active -> resolved
      const rAdd = await callWorker(env, "/api/radar", {
        method: "POST",
        headers,
        body: JSON.stringify({
          title_uk: "Тестовий патерн",
          title_de: "Test Pattern",
          example_wrong: "Ich gehen",
          example_right: "Ich gehe",
        }),
      });
      expect(rAdd.status).toBe(201);
      const { pattern } = (await rAdd.json()) as { pattern: { id: string } };
      expect(
        (
          await callWorker(env, `/api/radar/${pattern.id}`, {
            method: "PATCH",
            headers,
            body: JSON.stringify({ status: "resolved" }),
          })
        ).status
      ).toBe(200);

      // Bridge prompt + import + packs
      const pRes = await callWorker(env, "/api/bridge/prompt?type=weekly_pack", { headers });
      expect(pRes.status).toBe(200);
      const prRes = await callWorker(env, "/api/bridge/prompt?type=weekly_review", { headers });
      expect(prRes.status).toBe(200);

      const impRes = await callWorker(env, "/api/bridge/import", {
        method: "POST",
        headers,
        body: JSON.stringify({
          rawJson: JSON.stringify({
            title: "Integration Pack",
            phase: 0,
            scenarios: [],
            cards: [
              {
                phrase_de: "in Anspruch nehmen",
                article_or_pattern: "etw. (Akk)",
                translation_uk: "скористатися чимось",
                context_sentence: "Ich nehme das Angebot gerne in Anspruch.",
                register: "bildungssprache",
              },
            ],
            listening_clips: [
              {
                accent: "de-DE",
                title: "Test Clip",
                transcript_clean: "Hallo aus Hamburg, das ist ein kurzer Testclip.",
                reductions: [],
                questions: [],
              },
            ],
          }),
        }),
      });
      expect(impRes.status).toBe(201);
      const packsRes = await callWorker(env, "/api/bridge/packs", { headers });
      expect(packsRes.status).toBe(200);
      const { packs } = (await packsRes.json()) as { packs: { title: string }[] };
      expect(packs.some((p) => p.title === "Integration Pack")).toBe(true);

      // Family create & delete invite
      const invRes = await callWorker(env, "/api/family/invites", {
        method: "POST",
        headers,
        body: JSON.stringify({ label: "Test Invite", initialPhase: 0, maxUses: 1 }),
      });
      expect(invRes.status).toBe(201);
      const { invite } = (await invRes.json()) as { invite: { code: string } };
      const delInvRes = await callWorker(env, `/api/family/invites/${invite.code}`, {
        method: "DELETE",
        headers,
      });
      expect(delInvRes.status).toBe(200);
    } finally {
      sqlite.close();
    }
  });
});
