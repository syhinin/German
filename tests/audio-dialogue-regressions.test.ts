import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../src/worker/index";
import type { AppEnv } from "../src/worker/types";
import { createMigratedTestDb } from "./helpers/sqlite-d1";
import { formatTextForTtsSpeech } from "../src/shared/tts-sanitize";
import { detectUsedConnectors } from "../src/shared/connector-match";
import { appendMp3SilenceTail } from "../src/worker/lib/tts-google";
import { ensureSeeded } from "../src/worker/lib/seed";
import {
  clearAudioCache,
  onAudioStateChange,
  preloadGermanAudio,
  resumeSpeaking,
  speakGerman,
  stopSpeaking,
  togglePauseSpeaking,
} from "../src/client/lib/audio";

const TEST_PIN = "test-deep-reg-1111";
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
  stopSpeaking();
  clearAudioCache();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("TTS speech formatting & MP3 silence tail (Bug 2)", () => {
  it("adds terminal period to bare short phrases so neural TTS finishes naturally", () => {
    expect(formatTextForTtsSpeech("warten auf (+ Akk)")).toBe("warten auf.");
    expect(formatTextForTtsSpeech("Lust haben auf (+ Akk)")).toBe("Lust haben auf.");
    expect(formatTextForTtsSpeech("Es kommt darauf an, ob ...")).toBe(
      "Es kommt darauf an, ob."
    );
    expect(formatTextForTtsSpeech("sich freuen auf / über (+ Akk)")).toBe(
      "sich freuen auf, über."
    );
    expect(formatTextForTtsSpeech("Hallo!")).toBe("Hallo!");
    expect(formatTextForTtsSpeech("Wie geht es dir?")).toBe("Wie geht es dir?");
  });

  it("appends valid MPEG-2 Layer III silent tail frames without mutating source audio", () => {
    const src = new Uint8Array([0x49, 0x44, 0x33, 0x01, 0x02]);
    const padded = appendMp3SilenceTail(src, 16);
    expect(padded.byteLength).toBe(src.byteLength + 16 * 96);
    expect(Array.from(padded.slice(0, src.byteLength))).toEqual([0x49, 0x44, 0x33, 0x01, 0x02]);
    // First appended silence frame header
    expect(Array.from(padded.slice(src.byteLength, src.byteLength + 4))).toEqual([
      0xff, 0xf3, 0x44, 0xc4,
    ]);
  });
});

describe("Client audio pause/resume & preload cache (Bugs 1 & 2)", () => {
  it("resumes the exact same Audio instance after pause and plays preloaded audio with 0 extra fetch calls", async () => {
    let fetchCount = 0;
    const instances: Array<{
      src: string;
      paused: boolean;
      playCalls: number;
      pauseCalls: number;
    }> = [];
    const states: string[] = [];
    const unsub = onAudioStateChange((s) => states.push(s));

    vi.stubGlobal("window", {
      speechSynthesis: { cancel: vi.fn(), speak: vi.fn(), pause: vi.fn(), resume: vi.fn(), getVoices: () => [] },
    });
    vi.stubGlobal("localStorage", { getItem: () => null });
    vi.stubGlobal("URL", {
      createObjectURL: vi.fn(() => "blob://cached-1"),
      revokeObjectURL: vi.fn(),
    });
    vi.stubGlobal(
      "Audio",
      class {
        src: string;
        paused = true;
        playCalls = 0;
        pauseCalls = 0;
        onended: (() => void) | null = null;
        onerror: (() => void) | null = null;
        constructor(src: string) {
          this.src = src;
          instances.push(this);
        }
        async play() {
          this.paused = false;
          this.playCalls++;
        }
        pause() {
          this.paused = true;
          this.pauseCalls++;
        }
      }
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        fetchCount++;
        return new Response(new Uint8Array([1, 2, 3]), {
          status: 200,
          headers: { "Content-Type": "audio/mpeg", "X-TTS-Mode": "google-live" },
        });
      })
    );

    await preloadGermanAudio("Lust haben auf (+ Akk)", { voice: "de-DE-Chirp3-HD-Aoede", rate: 1.0 });
    expect(fetchCount).toBe(1);

    // Subsequent speakGerman uses in-memory cache -> 0 extra fetches!
    const mode = await speakGerman("Lust haben auf (+ Akk)", {
      voice: "de-DE-Chirp3-HD-Aoede",
      rate: 1.0,
    });
    expect(mode).toBe("google");
    expect(fetchCount).toBe(1);
    expect(instances).toHaveLength(1);
    expect(states).toContain("playing");

    // Pause -> paused state, same instance
    await togglePauseSpeaking();
    expect(instances[0].paused).toBe(true);
    expect(states[states.length - 1]).toBe("paused");

    // Resume -> SAME instance resumed!
    await resumeSpeaking();
    expect(instances).toHaveLength(1);
    expect(instances[0].playCalls).toBe(2);
    expect(states[states.length - 1]).toBe("playing");

    unsub();
  });
});

describe("Deterministic target connector matching (Bug 3)", () => {
  it("prevents false positives, ignores unfinished placeholders, and matches conjugated verb+prep chunks", () => {
    const targets = ["weil", "warten auf", "trotzdem"];

    // Screenshot 3 false positive case
    expect(
      detectUsedConnectors("Ich schicke dir das Ergebnis bis morgen Mittag.", targets)
    ).toEqual([]);

    // Unfinished hint placeholder should NOT count
    expect(detectUsedConnectors("Es dauert länger, weil ...", targets)).toEqual([]);

    // Real conjugated usage counts both!
    expect(
      detectUsedConnectors(
        "Ich warte auf die E-Mail, weil das System hängt.",
        targets
      )
    ).toEqual(["weil", "warten auf"]);

    expect(
      detectUsedConnectors("Trotzdem schaffen wir den Termin bis Freitag.", targets)
    ).toEqual(["trotzdem"]);
  });

  it("matches slash alternatives, pair connectors with ellipses, and Konjunktiv modal inflections", () => {
    expect(
      detectUsedConnectors("Der Wasserhahn im Bad tropft stark.", ["in der / im"])
    ).toEqual(["in der / im"]);
    expect(
      detectUsedConnectors("Die Heizung in der Wohnung ist kaputt.", ["in der / im"])
    ).toEqual(["in der / im"]);
    expect(
      detectUsedConnectors(
        "Einerseits bietet Homeoffice Ruhe, andererseits fehlt der Kontakt.",
        ["einerseits ... andererseits"]
      )
    ).toEqual(["einerseits ... andererseits"]);
    expect(
      detectUsedConnectors("Könnten Sie das bitte umtauschen?", ["könnte"])
    ).toEqual(["könnte"]);
    expect(
      detectUsedConnectors("Ich hätte gerne noch eine Frage.", ["hätte/könnte"])
    ).toEqual(["hätte/könnte"]);
  });

  it("covers 100% of target_connectors inside the first 3 hints of every built-in scenario", async () => {
    const { db, sqlite } = createMigratedTestDb();
    try {
      await ensureSeeded(db);
      const { results: scenarios } = await db
        .prepare(
          "SELECT id, target_connectors_json, hints_json FROM scenarios WHERE source = 'builtin' ORDER BY id ASC"
        )
        .all<{
          id: string;
          target_connectors_json: string;
          hints_json: string;
        }>();

      expect(scenarios.length).toBeGreaterThanOrEqual(9);
      for (const sc of scenarios) {
        const targets = JSON.parse(sc.target_connectors_json) as string[];
        const hints = JSON.parse(sc.hints_json) as string[];
        const firstThreeFilled = hints
          .slice(0, 3)
          .map((h) => h.replace(/\.{3,}|…/g, "gut arbeiten"))
          .join(" ");
        const matched = detectUsedConnectors(firstThreeFilled, targets);
        expect(matched, `Scenario ${sc.id} missing connector coverage in first 3 hints`).toEqual(
          targets
        );
      }
    } finally {
      sqlite.close();
    }
  });
});

describe("Backend regressions: deterministic connectors, resilient analyze & padded TTS (SQLite D1)", () => {
  it("overrides hallucinated LLM targetConnectorUsed and guarantees non-empty Upgrade tab", async () => {
    const { db, sqlite } = createMigratedTestDb();
    try {
      const env = makeEnv(db, {
        AI: {
          async run(_m: string, payload: Record<string, unknown>) {
            const sys = String(
              ((payload.messages as Array<{ content: string }>)?.[0]?.content ?? "")
            );
            if (sys.includes("roleplaying a realistic German")) {
              // Hallucinate targetConnectorUsed: true even when user didn't use any!
              return {
                response: JSON.stringify({
                  replyDe: "Verstanden! Wann bist du fertig?",
                  recastNoteUk: null,
                  hints: ["Ich warte auf ..."],
                  targetConnectorUsed: true,
                }),
              };
            }
            // Analyze returns empty arrays -> server MUST synthesize fallback upgrade!
            return {
              response: JSON.stringify({
                repairs: [],
                upgrades: [],
                patternStats: [],
              }),
            };
          },
        } as unknown as Ai,
      });

      const startRes = await callWorker(env, "/api/sessions", {
        method: "POST",
        headers,
        body: JSON.stringify({ splitPart: "evening" }),
      });
      const { session } = (await startRes.json()) as { session: { id: string } };

      // 1) Message WITHOUT target connectors -> must be false despite LLM hallucination
      const t1 = (await (
        await callWorker(env, `/api/sessions/${session.id}/turn`, {
          method: "POST",
          headers,
          body: JSON.stringify({ userText: "Ich schicke dir das Ergebnis morgen." }),
        })
      ).json()) as { assistantTurn: { targetConnectorUsed: boolean; matchedConnectors: string[] } };
      expect(t1.assistantTurn.targetConnectorUsed).toBe(false);
      expect(t1.assistantTurn.matchedConnectors).toEqual([]);

      // 2) Send unfinished "..." turn -> analyze catches it AND synthesizes Upgrade fallback
      await callWorker(env, `/api/sessions/${session.id}/turn`, {
        method: "POST",
        headers,
        body: JSON.stringify({ userText: "Es dauert länger, weil ..." }),
      });

      const analyzeRes = await callWorker(env, `/api/sessions/${session.id}/analyze`, {
        method: "POST",
        headers,
      });
      expect(analyzeRes.status).toBe(200);
      const analyzed = (await analyzeRes.json()) as {
        session: {
          review_items: unknown[];
          upgrades: unknown[];
        };
      };
      expect(analyzed.session.review_items.length).toBeGreaterThanOrEqual(1);
      expect(analyzed.session.upgrades.length).toBeGreaterThanOrEqual(1);
    } finally {
      sqlite.close();
    }
  });

  it("handles oversized analyze arrays & non-standard register strings cleanly", async () => {
    const { db, sqlite } = createMigratedTestDb();
    try {
      const env = makeEnv(db, {
        AI: {
          async run(_m: string, payload: Record<string, unknown>) {
            const sys = String(
              ((payload.messages as Array<{ content: string }>)?.[0]?.content ?? "")
            );
            if (sys.includes("roleplaying a realistic German")) {
              return {
                response: JSON.stringify({
                  replyDe: "Alles klar!",
                  targetConnectorUsed: false,
                }),
              };
            }
            return {
              response: JSON.stringify({
                repairs: Array.from({ length: 6 }, (_, i) => ({
                  wrongQuote: `wrong ${i}`,
                  promptUk: `prompt ${i}`,
                  grammarHint: null,
                  targetRight: `right ${i}`,
                  patternCode: null,
                })),
                upgrades: Array.from({ length: 5 }, (_, i) => ({
                  originalPhrase: `orig ${i}`,
                  noteUk: null,
                  naturalVersion: `nat ${i}`,
                  formalVersion: `form ${i}`,
                  chunks: [
                    {
                      phraseDe: `chunk ${i}`,
                      articleOrPattern: null,
                      translationUk: `trans ${i}`,
                      contextSentence: `ctx ${i}`,
                      register: i % 2 === 0 ? "formal" : "informal",
                    },
                  ],
                })),
                patternStats: [],
              }),
            };
          },
        } as unknown as Ai,
      });

      const { session } = (await (
        await callWorker(env, "/api/sessions", {
          method: "POST",
          headers,
          body: JSON.stringify({ splitPart: "evening" }),
        })
      ).json()) as { session: { id: string } };

      await callWorker(env, `/api/sessions/${session.id}/turn`, {
        method: "POST",
        headers,
        body: JSON.stringify({ userText: "Ich brauche Hilfe bei dem Projekt." }),
      });

      const res = await callWorker(env, `/api/sessions/${session.id}/analyze`, {
        method: "POST",
        headers,
      });
      expect(res.status).toBe(200);
      const data = (await res.json()) as {
        session: {
          review_items: unknown[];
          upgrades: Array<{ chunks: Array<{ register: string }> }>;
        };
      };
      expect(data.session.review_items).toHaveLength(3);
      expect(data.session.upgrades).toHaveLength(3);
      expect(data.session.upgrades[0].chunks[0].register).toBe("bildungssprache");
      expect(data.session.upgrades[1].chunks[0].register).toBe("umgangssprache");
    } finally {
      sqlite.close();
    }
  });

  it("sends terminal-punctuated German phrase to Google TTS and returns MP3 with silence tail", async () => {
    const { db, sqlite } = createMigratedTestDb();
    let capturedText = "";
    const fakeMp3 = new Uint8Array([0x49, 0x44, 0x33, 0x04, 0x00, 0x00]);
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("texttospeech.googleapis.com")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as { input: { text: string } };
        capturedText = body.input.text;
        return new Response(
          JSON.stringify({ audioContent: btoa(String.fromCharCode(...fakeMp3)) }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response("unexpected", { status: 500 });
    });

    try {
      const env = makeEnv(db, { GOOGLE_TTS_API_KEY: "synthetic-google-key" });
      await callWorker(env, "/api/today", { headers });

      const res = await callWorker(env, "/api/voice/tts", {
        method: "POST",
        headers,
        body: JSON.stringify({ text: "Lust haben auf (+ Akk)" }),
      });
      expect(res.status).toBe(200);
      expect(capturedText).toBe("Lust haben auf.");
      const bytes = new Uint8Array(await res.arrayBuffer());
      expect(bytes.byteLength).toBe(fakeMp3.byteLength + 16 * 96);
    } finally {
      sqlite.close();
    }
  });
});
