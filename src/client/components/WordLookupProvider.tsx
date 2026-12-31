import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  BookmarkPlus,
  BookOpen,
  CheckCircle2,
  Loader2,
  Moon,
  Volume2,
  X,
} from "lucide-react";
import { apiFetch } from "../lib/api";
import { speakGerman } from "../lib/audio";
import { hapticNotify, hapticTap } from "../lib/telegram";
import { WordLookupContext } from "../lib/word-lookup-context";
import {
  normalizeLookupWord,
  tokenizeGermanText,
} from "../../shared/german-tokenize";
import {
  detectSeparableVerbInSentence,
  lookupInLexiconMap,
} from "../../shared/german-separable";
import { decomposeGermanCompound } from "../../shared/german-compounds";
import type {
  InlineGlossItem,
  LexiconEntry,
  LexiconPayload,
  UserProfile,
  WordLookupResult,
} from "../../shared/types";

const LEXICON_CACHE_STORAGE_KEY = "deutsch_sprint_lexicon_cache";

interface WordLookupProviderProps {
  profile: UserProfile | null;
  onCardSaved?: () => void;
  children: ReactNode;
}

type CachedLookupEntry = Omit<
  WordLookupResult,
  "already_in_deck" | "saved_today_count"
>;

function normSentenceKey(sentence: string): string {
  return sentence.trim().replace(/\s+/g, " ").toLowerCase();
}

function renderHighlightedSentence(
  sentence: string,
  splitParts?: [string, string] | null
): ReactNode {
  if (!splitParts) {
    return <>«{sentence}»</>;
  }
  const partA = splitParts[0].toLowerCase();
  const partB = splitParts[1].toLowerCase();
  const tokens = tokenizeGermanText(sentence);
  return (
    <>
      «
      {tokens.map((tok, idx) => {
        const norm = tok.isWord ? normalizeLookupWord(tok.text) : "";
        const isHit = norm && (norm === partA.toLowerCase() || norm === partB.toLowerCase());
        return isHit ? (
          <mark
            key={idx}
            className="rounded px-1 font-semibold not-italic"
            style={{
              backgroundColor: "var(--accent-soft)",
              color: "var(--accent-text)",
            }}
          >
            {tok.text}
          </mark>
        ) : (
          <span key={idx}>{tok.text}</span>
        );
      })}
      »
    </>
  );
}

export function WordLookupProvider({
  profile,
  onCardSaved,
  children,
}: WordLookupProviderProps) {
  const [open, setOpen] = useState(false);
  const [activeWord, setActiveWord] = useState("");
  const [activeSentence, setActiveSentence] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<WordLookupResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<"chunk" | "word" | null>(null);
  const [savedLabel, setSavedLabel] = useState<string | null>(null);

  const lexiconMapRef = useRef<Map<string, LexiconEntry>>(new Map());
  const lexiconVersionRef = useRef<string | null>(null);
  const lexiconLoadedRef = useRef(false);
  const deckPhrasesRef = useRef<Set<string>>(new Set());
  const savedTodayRef = useRef(0);
  const contextCacheRef = useRef<Map<string, CachedLookupEntry>>(new Map());
  const prefetchedTextsRef = useRef<Set<string>>(new Set());
  const pendingPrefetchQueueRef = useRef<string[]>([]);
  const inFlightPrefetchRef = useRef<Map<string, Promise<void>>>(new Map());
  const inFlightLookupRef = useRef<Map<string, Promise<WordLookupResult>>>(
    new Map()
  );
  const activeCtxKeyRef = useRef<string | null>(null);

  const isInDeck = useCallback((lemmaDe: string, chunkDe: string | null) => {
    const deck = deckPhrasesRef.current;
    if (deck.has(lemmaDe.toLowerCase())) return true;
    if (chunkDe && deck.has(chunkDe.toLowerCase())) return true;
    return false;
  }, []);

  const fetchLookupDeduplicated = useCallback(
    (ctxKey: string, word: string, sentence: string): Promise<WordLookupResult> => {
      const existing = inFlightLookupRef.current.get(ctxKey);
      if (existing) return existing;

      const promise = apiFetch<WordLookupResult>("/api/dictionary/lookup", {
        method: "POST",
        body: JSON.stringify({ word, sentence }),
      })
        .then((res) => {
          contextCacheRef.current.set(ctxKey, res);
          savedTodayRef.current = res.saved_today_count;
          return res;
        })
        .finally(() => {
          inFlightLookupRef.current.delete(ctxKey);
        });

      inFlightLookupRef.current.set(ctxKey, promise);
      return promise;
    },
    []
  );

  const flushPrefetchText = useCallback((rawText: string) => {
    const text = rawText.trim();
    if (!text || prefetchedTextsRef.current.has(text)) return;

    const tokens = tokenizeGermanText(text);
    const hasMissing = tokens.some((tok) => {
      if (!tok.isWord) return false;
      const wordNorm = normalizeLookupWord(tok.text);
      if (!wordNorm || wordNorm.length < 2) return false;
      const ctxKey = `${wordNorm}||${normSentenceKey(tok.sentence)}`;
      if (contextCacheRef.current.has(ctxKey)) return false;
      if (detectSeparableVerbInSentence(tok.text, tok.sentence)) return false;
      if (lookupInLexiconMap(wordNorm, lexiconMapRef.current)) return false;
      if (decomposeGermanCompound(tok.text, lexiconMapRef.current)) return false;
      return true;
    });

    if (!hasMissing) {
      prefetchedTextsRef.current.add(text);
      return;
    }

    prefetchedTextsRef.current.add(text);
    const promise = apiFetch<{ entries: Record<string, CachedLookupEntry> }>(
      "/api/dictionary/prefetch",
      {
        method: "POST",
        body: JSON.stringify({ text: text.slice(0, 3500) }),
      }
    )
      .then((res) => {
        for (const [k, v] of Object.entries(res.entries ?? {})) {
          contextCacheRef.current.set(k, v);
        }
      })
      .catch(() => {
        // Non-blocking background prefetch
      })
      .finally(() => {
        inFlightPrefetchRef.current.delete(text);
      });

    inFlightPrefetchRef.current.set(text, promise);
  }, []);

  // Preload core D1 German-Ukrainian lexicon once per signed-in user
  // (hydrates synchronously from versioned localStorage cache first for 0ms cold starts)
  useEffect(() => {
    const profileId = profile?.id;
    if (!profileId) return;

    // 1) Instant hydration from versioned localStorage dictionary cache (no per-user data stored)
    if (lexiconMapRef.current.size === 0) {
      try {
        const raw = localStorage.getItem(LEXICON_CACHE_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as {
            version?: string;
            entries?: Record<string, LexiconEntry>;
          };
          if (parsed?.version && parsed.entries) {
            const map = new Map<string, LexiconEntry>();
            for (const [k, entry] of Object.entries(parsed.entries)) {
              map.set(k, entry);
            }
            lexiconMapRef.current = map;
            lexiconVersionRef.current = parsed.version;
          }
        }
      } catch {
        // ignore storage errors
      }
    }

    let cancelled = false;
    lexiconLoadedRef.current = false;
    prefetchedTextsRef.current.clear();

    void apiFetch<LexiconPayload>("/api/dictionary/lexicon")
      .then((payload) => {
        if (cancelled) return;
        const map = new Map<string, LexiconEntry>();
        for (const [k, entry] of Object.entries(payload.entries ?? {})) {
          map.set(k, entry);
        }
        lexiconMapRef.current = map;
        lexiconVersionRef.current = payload.version ?? null;
        deckPhrasesRef.current = new Set(
          (payload.deckPhrases ?? []).map((p) => p.toLowerCase())
        );
        savedTodayRef.current = payload.savedTodayCount ?? 0;
        lexiconLoadedRef.current = true;

        if (payload.version && payload.entries) {
          try {
            localStorage.setItem(
              LEXICON_CACHE_STORAGE_KEY,
              JSON.stringify({
                version: payload.version,
                entries: payload.entries,
              })
            );
          } catch {
            // ignore quota errors
          }
        }

        const queued = pendingPrefetchQueueRef.current.splice(0);
        for (const t of queued) {
          flushPrefetchText(t);
        }
      })
      .catch(() => {
        if (cancelled) return;
        lexiconLoadedRef.current = true;
      });

    return () => {
      cancelled = true;
    };
  }, [profile?.id, flushPrefetchText]);

  const registerGloss = useCallback(
    (rawText: string, gloss?: InlineGlossItem[]) => {
      const text = rawText.trim();
      if (!text || !gloss || gloss.length === 0) return;

      const tokens = tokenizeGermanText(text);
      const sentenceByNorm = new Map<string, string>();
      for (const tok of tokens) {
        if (!tok.isWord) continue;
        const norm = normalizeLookupWord(tok.text);
        if (norm && !sentenceByNorm.has(norm)) {
          sentenceByNorm.set(norm, tok.sentence);
        }
      }

      for (const item of gloss) {
        const wordNorm = normalizeLookupWord(item.word);
        if (!wordNorm || wordNorm.length < 2) continue;
        const sentence = sentenceByNorm.get(wordNorm) ?? text;
        const ctxKey = `${wordNorm}||${normSentenceKey(sentence)}`;
        contextCacheRef.current.set(ctxKey, {
          word: item.word,
          sentence,
          lemma_de: item.lemma_de,
          article_or_pattern: item.article_or_pattern,
          translation_uk: item.translation_uk,
          chunk_de: item.chunk_de ?? null,
          chunk_translation_uk: item.chunk_translation_uk ?? null,
          grammar_note_uk: item.grammar_note_uk ?? null,
          split_parts: null,
          register: item.register ?? "standard",
          cached: true,
        });
      }

      prefetchedTextsRef.current.add(text);
    },
    []
  );

  const prefetchText = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || prefetchedTextsRef.current.has(trimmed)) return;
      if (!lexiconLoadedRef.current) {
        if (!pendingPrefetchQueueRef.current.includes(trimmed)) {
          pendingPrefetchQueueRef.current.push(trimmed);
        }
        return;
      }
      flushPrefetchText(trimmed);
    },
    [flushPrefetchText]
  );

  const close = useCallback(() => {
    setOpen(false);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, close]);

  const lookupWord = useCallback(
    (word: string, sentence: string) => {
      hapticTap("light");
      setActiveWord(word);
      setActiveSentence(sentence);
      setError(null);
      setSavedLabel(null);
      setOpen(true);

      const wordNorm = normalizeLookupWord(word);
      const ns = normSentenceKey(sentence);
      const ctxKey = `${wordNorm}||${ns}`;
      activeCtxKeyRef.current = ctxKey;

      // 1) Instant hit: inline gloss / prefetched / previously looked-up cache (0ms!)
      const ctxHit = contextCacheRef.current.get(ctxKey);
      if (ctxHit) {
        setResult({
          ...ctxHit,
          already_in_deck: isInDeck(ctxHit.lemma_de, ctxHit.chunk_de),
          saved_today_count: savedTodayRef.current,
        });
        setLoading(false);
        return;
      }

      // 2) Instant hit: German separable verb detector (e.g. "fangen ... an" -> "anfangen", 0ms!)
      const sepHit = detectSeparableVerbInSentence(word, sentence);
      if (sepHit) {
        const lexInf = lexiconMapRef.current.get(sepHit.infinitive);
        const chunkDe = sepHit.chunk_de ?? lexInf?.chunk_de ?? null;
        const instant: WordLookupResult = {
          word,
          sentence,
          lemma_de: sepHit.infinitive,
          article_or_pattern: sepHit.article_or_pattern,
          translation_uk: sepHit.translation_uk,
          chunk_de: chunkDe,
          chunk_translation_uk:
            sepHit.chunk_translation_uk ?? lexInf?.chunk_translation_uk ?? null,
          grammar_note_uk: sepHit.grammar_note_uk,
          split_parts: sepHit.splitParts,
          register: sepHit.register,
          cached: true,
          already_in_deck: isInDeck(sepHit.infinitive, chunkDe),
          saved_today_count: savedTodayRef.current,
        };
        contextCacheRef.current.set(ctxKey, instant);
        setResult(instant);
        setLoading(false);
        return;
      }

      // 3) Instant hit: preloaded D1 german_lexicon (0ms!)
      const lexHit = lookupInLexiconMap(wordNorm, lexiconMapRef.current);
      if (lexHit) {
        const instant: WordLookupResult = {
          word,
          sentence,
          lemma_de: lexHit.lemma_de,
          article_or_pattern: lexHit.article_or_pattern,
          translation_uk: lexHit.translation_uk,
          chunk_de: lexHit.chunk_de,
          chunk_translation_uk: lexHit.chunk_translation_uk,
          grammar_note_uk: lexHit.grammar_note_uk,
          split_parts: null,
          register: lexHit.register,
          cached: true,
          already_in_deck: isInDeck(lexHit.lemma_de, lexHit.chunk_de),
          saved_today_count: savedTodayRef.current,
        };
        contextCacheRef.current.set(ctxKey, instant);
        setResult(instant);
        setLoading(false);
        return;
      }

      // 4) Optimistic 0ms German compound noun (Kompositum) hit + silent background refinement
      const compoundHit = decomposeGermanCompound(word, lexiconMapRef.current);
      if (compoundHit) {
        const optimistic: WordLookupResult = {
          word,
          sentence,
          lemma_de: compoundHit.lemma_de,
          article_or_pattern: compoundHit.article_or_pattern,
          translation_uk: compoundHit.translation_uk,
          chunk_de: compoundHit.chunk_de,
          chunk_translation_uk: compoundHit.chunk_translation_uk,
          grammar_note_uk: compoundHit.grammar_note_uk,
          split_parts: null,
          register: compoundHit.register,
          cached: true,
          already_in_deck: isInDeck(compoundHit.lemma_de, null),
          saved_today_count: savedTodayRef.current,
        };
        contextCacheRef.current.set(ctxKey, optimistic);
        setResult(optimistic);
        setLoading(false);
        void fetchLookupDeduplicated(ctxKey, word, sentence)
          .then((refined) => {
            if (activeCtxKeyRef.current === ctxKey) {
              setResult(refined);
            }
          })
          .catch(() => {
            // Keep optimistic compound translation silently
          });
        return;
      }

      // 5) Fallback: await any matching in-flight prefetch before issuing deduplicated lookup
      setResult(null);
      setLoading(true);
      const matchingPrefetch = Array.from(inFlightPrefetchRef.current.entries()).find(
        ([text]) => text.includes(sentence) || text.includes(word)
      )?.[1];

      const run = async () => {
        if (matchingPrefetch) {
          await matchingPrefetch.catch(() => undefined);
          const afterPrefetch = contextCacheRef.current.get(ctxKey);
          if (afterPrefetch) {
            if (activeCtxKeyRef.current === ctxKey) {
              setResult({
                ...afterPrefetch,
                already_in_deck: isInDeck(
                  afterPrefetch.lemma_de,
                  afterPrefetch.chunk_de
                ),
                saved_today_count: savedTodayRef.current,
              });
            }
            return;
          }
        }
        const res = await fetchLookupDeduplicated(ctxKey, word, sentence);
        if (activeCtxKeyRef.current === ctxKey) {
          setResult(res);
        }
      };

      void run()
        .catch((err) => {
          if (activeCtxKeyRef.current === ctxKey) {
            setError(
              err instanceof Error
                ? err.message
                : "Не вдалося отримати переклад слова."
            );
          }
        })
        .finally(() => {
          if (activeCtxKeyRef.current === ctxKey) {
            setLoading(false);
          }
        });
    },
    [isInDeck, fetchLookupDeduplicated]
  );

  const saveToCards = async (mode: "chunk" | "word") => {
    if (!result || saving) return;
    setSaving(mode);
    setError(null);

    const phraseDe =
      mode === "chunk" && result.chunk_de ? result.chunk_de : result.lemma_de;
    const translationUk =
      mode === "chunk" && result.chunk_de && result.chunk_translation_uk
        ? result.chunk_translation_uk
        : result.translation_uk;
    const articleOrPattern = result.article_or_pattern;
    const contextSentence = (result.sentence || activeSentence).slice(0, 320);

    try {
      await apiFetch("/api/fsrs/cards", {
        method: "POST",
        body: JSON.stringify({
          phrase_de: phraseDe,
          article_or_pattern: articleOrPattern,
          translation_uk: translationUk,
          context_sentence: contextSentence,
          register: result.register,
          schedule_after_sleep: true,
        }),
      });
      hapticNotify("success");
      deckPhrasesRef.current.add(phraseDe.toLowerCase());
      savedTodayRef.current += 1;
      setSavedLabel(phraseDe);
      setResult((prev) =>
        prev
          ? {
              ...prev,
              already_in_deck: true,
              saved_today_count: savedTodayRef.current,
            }
          : prev
      );
      onCardSaved?.();
    } catch (err) {
      hapticNotify("error");
      setError(
        err instanceof Error ? err.message : "Не вдалося зберегти в картки."
      );
    } finally {
      setSaving(null);
    }
  };

  return (
    <WordLookupContext.Provider value={{ lookupWord, prefetchText, registerGloss }}>
      {children}

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4"
          style={{ backgroundColor: "rgba(15, 23, 42, 0.55)" }}
          onClick={close}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Переклад слова"
            className="w-full max-w-md rounded-t-3xl p-5 shadow-2xl sm:rounded-3xl"
            style={{
              backgroundColor: "var(--bg-card)",
              border: "1px solid var(--border-strong)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="text-muted text-[11px] font-semibold uppercase tracking-wider">
                  Переклад у контексті
                </div>
                <div className="mt-1 flex items-center gap-2">
                  <span className="truncate text-xl font-bold">
                    {result?.lemma_de ?? activeWord}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void speakGerman(result?.lemma_de ?? activeWord, {
                        voice: profile?.tts_voice,
                        rate: profile?.speech_rate,
                      })
                    }
                    className="btn-secondary flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
                    aria-label="Озвучити слово"
                  >
                    <Volume2
                      className="h-4 w-4"
                      style={{ color: "var(--accent)" }}
                    />
                  </button>
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {result?.split_parts && (
                    <span className="badge-warning inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold">
                      {result.split_parts[0]} … {result.split_parts[1]} · відокремлюване дієслово
                    </span>
                  )}
                  {result?.article_or_pattern &&
                    result.article_or_pattern !== result.lemma_de && (
                      <span className="badge-neutral inline-block rounded-md px-2 py-0.5 text-[11px] font-medium">
                        {result.article_or_pattern}
                      </span>
                    )}
                </div>
              </div>

              <button
                type="button"
                onClick={close}
                aria-label="Закрити переклад"
                className="btn-secondary flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Body */}
            <div className="mt-4 space-y-3">
              {loading && (
                <div className="text-secondary flex items-center gap-2 py-4 text-sm">
                  <Loader2
                    className="h-4 w-4 animate-spin"
                    style={{ color: "var(--accent)" }}
                  />
                  Шукаю точний переклад для «{activeWord}»...
                </div>
              )}

              {error && (
                <div className="badge-danger rounded-xl px-3 py-2 text-xs font-medium">
                  {error}
                </div>
              )}

              {result && (
                <>
                  <div
                    className="rounded-xl px-3.5 py-3"
                    style={{
                      backgroundColor: "var(--bg-subtle)",
                      borderLeft: "3px solid var(--accent)",
                    }}
                  >
                    <div className="text-base font-bold">
                      {result.translation_uk}
                    </div>
                    <p className="text-muted mt-1 text-xs italic leading-relaxed">
                      {renderHighlightedSentence(
                        result.sentence,
                        result.split_parts
                      )}
                    </p>
                  </div>

                  {result.chunk_de && (
                    <div className="badge-accent rounded-xl px-3.5 py-2.5 text-xs">
                      <div className="font-semibold opacity-80">
                        Стійка фраза з цього речення:
                      </div>
                      <div className="mt-0.5 text-sm font-bold">
                        {result.chunk_de}
                      </div>
                      {result.chunk_translation_uk && (
                        <div className="opacity-90">
                          {result.chunk_translation_uk}
                        </div>
                      )}
                    </div>
                  )}

                  {result.grammar_note_uk && (
                    <div
                      className="rounded-xl px-3.5 py-2.5 text-xs leading-relaxed"
                      style={{
                        backgroundColor: "var(--bg-subtle)",
                        border: "1px solid var(--border-subtle)",
                        color: "var(--text-secondary)",
                      }}
                    >
                      <span
                        className="mr-1.5 inline-flex items-center gap-1 font-bold"
                        style={{ color: "var(--text-primary)" }}
                      >
                        <BookOpen
                          className="h-3.5 w-3.5"
                          style={{ color: "var(--warning-solid)" }}
                        />
                        Граматика:
                      </span>
                      {result.grammar_note_uk}
                    </div>
                  )}

                  {result.already_in_deck || savedLabel ? (
                    <div className="badge-success flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-xs font-bold">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>
                        {savedLabel
                          ? `У картках · після сну 🌙 ✓`
                          : "Уже в картках · повторюється в FSRS ✓"}
                      </span>
                    </div>
                  ) : (
                    <div className="space-y-2 pt-1">
                      <button
                        type="button"
                        disabled={saving !== null}
                        onClick={() =>
                          void saveToCards(result.chunk_de ? "chunk" : "word")
                        }
                        className="btn-primary flex w-full items-center justify-center gap-2 py-3 text-sm font-semibold"
                      >
                        {saving !== null ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            Зберігаю...
                          </>
                        ) : (
                          <>
                            <BookmarkPlus className="h-4 w-4" />
                            {result.chunk_de
                              ? "+ У картки (фразою)"
                              : "+ У картки"}
                          </>
                        )}
                      </button>

                      <div className="text-muted flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="inline-flex items-center gap-1">
                          <Moon className="h-3 w-3" />
                          Перше повторення — після сну (+12 год)
                        </span>
                        {result.chunk_de && (
                          <button
                            type="button"
                            disabled={saving !== null}
                            onClick={() => void saveToCards("word")}
                            className="font-semibold hover:underline"
                            style={{ color: "var(--accent-text)" }}
                          >
                            або лише слово
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {result.saved_today_count >= 5 && (
                    <div className="text-muted pt-1 text-center text-[11px]">
                      Сьогодні додано {result.saved_today_count} слів — оптимальний
                      темп для 30 хв/день.
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </WordLookupContext.Provider>
  );
}
