import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { sanitizeTextForTts } from "../src/shared/tts-sanitize";
import { AiServiceError, parseLlmJsonString, runLlmJson } from "../src/worker/lib/ai";
import {
  clearAudioCache,
  onAudioStateChange,
  speakGerman,
  stopSpeaking,
} from "../src/client/lib/audio";
import type { AppEnv } from "../src/worker/types";

afterEach(() => {
  stopSpeaking();
  clearAudioCache();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("TTS text sanitizer (Bug 3 regression)", () => {
  it("strips grammatical case, gender, placeholder annotations and ellipses", () => {
    expect(sanitizeTextForTts("warten auf (+ Akk)")).toBe("warten auf");
    expect(sanitizeTextForTts("Bescheid geben (+ Dat)")).toBe("Bescheid geben");
    expect(sanitizeTextForTts("sich freuen auf / über (+ Akk)")).toBe(
      "sich freuen auf, über"
    );
    expect(sanitizeTextForTts("Es kommt darauf an, ob ...")).toBe(
      "Es kommt darauf an, ob"
    );
    expect(sanitizeTextForTts("die Entscheidung (f)")).toBe("die Entscheidung");
    expect(sanitizeTextForTts("der Termin (m)")).toBe("der Termin");
    expect(sanitizeTextForTts("das Problem (n)")).toBe("das Problem");
    expect(sanitizeTextForTts("die Daten (Pl.)")).toBe("die Daten");
    expect(sanitizeTextForTts("teilnehmen an + Dat")).toBe("teilnehmen an");
    expect(sanitizeTextForTts("sich verlassen auf [Akk]")).toBe(
      "sich verlassen auf"
    );
    expect(sanitizeTextForTts("helfen (jdm.)")).toBe("helfen");
    expect(sanitizeTextForTts("sprechen über (jdn./etw.)")).toBe(
      "sprechen über"
    );
    expect(sanitizeTextForTts("abhängen von (+ Dat.)")).toBe("abhängen von");
  });

  it("preserves clean German sentences and compact numeric ratios", () => {
    expect(
      sanitizeTextForTts("Ich warte schon seit zehn Minuten auf den Bus.")
    ).toBe("Ich warte schon seit zehn Minuten auf den Bus.");
    expect(sanitizeTextForTts("Die Technik 4/3/2 hilft beim Sprechen.")).toBe(
      "Die Technik 4/3/2 hilft beim Sprechen."
    );
    expect(sanitizeTextForTts("")).toBe("");
  });
});

describe("Resilient LLM JSON parsing & cross-model fallback (Bugs 1 & 4)", () => {
  it("strips <thought>/<think> tags, markdown fences, and prose wrappers", () => {
    const raw =
      "<thought>Need to reply in German JSON.</thought>\nHere you go:\n```json\n{\"replyDe\":\"Hallo!\",\"targetConnectorUsed\":false}\n```\nDone.";
    const parsed = parseLlmJsonString(raw) as {
      replyDe: string;
      targetConnectorUsed: boolean;
    };
    expect(parsed.replyDe).toBe("Hallo!");
    expect(parsed.targetConnectorUsed).toBe(false);
  });

  it("repairs raw unescaped newlines and tabs inside JSON string literals (podcast scriptDe)", () => {
    const raw =
      '{"title":"Kaffeepause","summaryUk":"Короткий опис","scriptDe":"Hallo zusammen!\n\nHeute sprechen wir\tüber Arbeit.\nBis bald!"}';
    const parsed = parseLlmJsonString(raw) as {
      title: string;
      scriptDe: string;
    };
    expect(parsed.title).toBe("Kaffeepause");
    expect(parsed.scriptDe).toContain("Hallo zusammen!\n\nHeute sprechen wir\tüber Arbeit.");
  });

  it("requests json_object mode and falls back to secondary model when primary fails JSON validation", async () => {
    const calls: Array<{ model: string; payload: Record<string, unknown> }> = [];
    const env = {
      AI: {
        async run(model: string, payload: Record<string, unknown>) {
          calls.push({ model, payload });
          if (model.includes("llama-3.3")) {
            return { response: "<think>hmm</think> not valid json at all" };
          }
          return {
            choices: [
              {
                message: {
                  content:
                    '{"replyDe":"Kein Problem, lass uns das auf Deutsch probieren!","recastNoteUk":null,"hints":["Ich denke, dass..."],"targetConnectorUsed":false}',
                },
              },
            ],
          };
        },
      },
    } as unknown as AppEnv;

    const schema = z.object({
      replyDe: z.string().min(1),
      recastNoteUk: z.string().nullable().optional(),
      hints: z.array(z.string()),
      targetConnectorUsed: z.boolean(),
    });

    const res = await runLlmJson(
      env,
      [{ role: "user", content: "There is some test about AI." }],
      schema,
      { maxTokens: 800 }
    );

    expect(res.data.replyDe).toContain("Kein Problem");
    expect(res.model).toContain("gemma-4");
    expect(calls[0].model).toContain("llama-3.3");
    expect(calls[0].payload.response_format).toEqual({ type: "json_object" });
    expect(Number(calls[1].payload.max_completion_tokens)).toBeGreaterThanOrEqual(2048);
  });

  it("retries without response_format if the model rejects response_format", async () => {
    let attempt = 0;
    const env = {
      AI: {
        async run(_model: string, payload: Record<string, unknown>) {
          attempt++;
          if (payload.response_format) {
            throw new Error("response_format not supported");
          }
          return { response: '{"ok":true}' };
        },
      },
    } as unknown as AppEnv;

    const res = await runLlmJson(
      env,
      [{ role: "user", content: "hi" }],
      z.object({ ok: z.boolean() })
    );
    expect(res.data.ok).toBe(true);
    expect(attempt).toBe(2);
  });

  it("throws AiServiceError(502) when both models return invalid JSON", async () => {
    const env = {
      AI: {
        async run() {
          return { response: "{broken" };
        },
      },
    } as unknown as AppEnv;

    await expect(
      runLlmJson(env, [{ role: "user", content: "hi" }], z.object({ ok: z.boolean() }))
    ).rejects.toMatchObject({ name: "AiServiceError", status: 502 } satisfies Partial<AiServiceError>);
  });
});

describe("Client speakGerman anti-overlap & sanitization (Bugs 2 & 3)", () => {
  it("aborts superseded in-flight TTS request, plays only latest audio, and skips spurious browser TTS fallback", async () => {
    const signals: AbortSignal[] = [];
    const sentTexts: string[] = [];
    const playedUrls: string[] = [];
    const pausedUrls: string[] = [];
    const stateHistory: string[] = [];
    const unsub = onAudioStateChange((s) => stateHistory.push(s));

    let resolveFirst!: (res: Response) => void;
    let callNum = 0;

    vi.stubGlobal("window", {
      speechSynthesis: {
        cancel: vi.fn(),
        speak: vi.fn(),
        getVoices: () => [],
      },
    });
    vi.stubGlobal("localStorage", { getItem: () => null });
    vi.stubGlobal("SpeechSynthesisUtterance", class {
      text: string;
      lang = "";
      rate = 1;
      onstart: (() => void) | null = null;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(t: string) {
        this.text = t;
      }
    });
    vi.stubGlobal("URL", {
      createObjectURL: vi.fn((blob: Blob) => `blob://audio-${blob.size}`),
      revokeObjectURL: vi.fn(),
    });
    vi.stubGlobal(
      "Audio",
      class {
        src: string;
        onended: (() => void) | null = null;
        onerror: (() => void) | null = null;
        constructor(src: string) {
          this.src = src;
        }
        async play() {
          playedUrls.push(this.src);
        }
        pause() {
          pausedUrls.push(this.src);
        }
      }
    );

    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init?: RequestInit) => {
        callNum++;
        const body = JSON.parse(String(init?.body ?? "{}")) as { text: string };
        sentTexts.push(body.text);
        if (init?.signal) signals.push(init.signal);

        if (callNum === 1) {
          return new Promise<Response>((resolve, reject) => {
            resolveFirst = resolve;
            init?.signal?.addEventListener("abort", () => {
              reject(new DOMException("Aborted", "AbortError"));
            });
          });
        }
        return Promise.resolve(
          new Response(new Uint8Array([1, 2, 3, 4, 5]), {
            status: 200,
            headers: { "Content-Type": "audio/mpeg", "X-TTS-Mode": "google-live" },
          })
        );
      })
    );

    const p1 = speakGerman("warten auf (+ Akk)");
    const p2 = speakGerman("Guten Tag, wie geht es Ihnen?");

    const [r1, r2] = await Promise.all([p1, p2]);
    // Resolve guard unused warning if needed
    expect(typeof resolveFirst).toBe("function");

    expect(sentTexts).toEqual(["warten auf", "Guten Tag, wie geht es Ihnen?"]);
    expect(signals[0].aborted).toBe(true);
    expect(r1).toBe("cancelled");
    expect(r2).toBe("google");
    expect(playedUrls).toEqual(["blob://audio-5"]);
    expect((globalThis.window.speechSynthesis.speak as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(0);
    expect(stateHistory).toContain("loading");
    expect(stateHistory).toContain("playing");

    stopSpeaking();
    expect(pausedUrls).toContain("blob://audio-5");
    expect(stateHistory[stateHistory.length - 1]).toBe("idle");
    unsub();
  });
});
