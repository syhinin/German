import {
  useCallback,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import {
  BookmarkPlus,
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
import type { UserProfile, WordLookupResult } from "../../shared/types";

interface WordLookupProviderProps {
  profile: UserProfile | null;
  onCardSaved?: () => void;
  children: ReactNode;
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

  const lookupWord = useCallback((word: string, sentence: string) => {
    hapticTap("light");
    setActiveWord(word);
    setActiveSentence(sentence);
    setResult(null);
    setError(null);
    setSavedLabel(null);
    setLoading(true);
    setOpen(true);

    void apiFetch<WordLookupResult>("/api/dictionary/lookup", {
      method: "POST",
      body: JSON.stringify({ word, sentence }),
    })
      .then((res) => {
        setResult(res);
      })
      .catch((err) => {
        setError(
          err instanceof Error
            ? err.message
            : "Не вдалося отримати переклад слова."
        );
      })
      .finally(() => {
        setLoading(false);
      });
  }, []);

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
    const articleOrPattern =
      mode === "word" ? result.article_or_pattern : result.article_or_pattern;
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
      setSavedLabel(phraseDe);
      setResult((prev) =>
        prev
          ? {
              ...prev,
              already_in_deck: true,
              saved_today_count: prev.saved_today_count + 1,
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
    <WordLookupContext.Provider value={{ lookupWord }}>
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
                {result?.article_or_pattern &&
                  result.article_or_pattern !== result.lemma_de && (
                    <div className="badge-neutral mt-1.5 inline-block rounded-md px-2 py-0.5 text-[11px] font-medium">
                      {result.article_or_pattern}
                    </div>
                  )}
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
                      «{result.sentence}»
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
