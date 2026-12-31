import { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Eye,
  Lightbulb,
  Plus,
  Search,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import { apiFetch } from "../lib/api";
import { preloadGermanAudio, speakGerman } from "../lib/audio";
import { hapticNotify } from "../lib/telegram";
import { MicButton } from "../components/MicButton";
import { SegmentedTabs } from "../components/SegmentedTabs";
import { InteractiveGermanText } from "../components/InteractiveGermanText";
import type { FsrsCard, FsrsDueCard, UserProfile } from "../../shared/types";

interface FsrsViewProps {
  profile: UserProfile;
  externalDueCount?: number;
  onDueCountSync?: (dueCount: number) => void;
  onStatsChanged: () => void;
}

const REGISTER_LABELS: Record<string, string> = {
  standard: "Стандарт",
  umgangssprache: "Розмовний",
  bildungssprache: "Офіційний",
};

export function FsrsView({
  profile,
  externalDueCount,
  onDueCountSync,
  onStatsChanged,
}: FsrsViewProps) {
  const [subTab, setSubTab] = useState<"review" | "deck">("review");
  const [queue, setQueue] = useState<FsrsDueCard[]>([]);
  const [sessionTotal, setSessionTotal] = useState(0);
  const [stats, setStats] = useState({ totalCards: 0, dueCount: 0, reviewedToday: 0 });
  const [revealed, setRevealed] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [spokenAttempt, setSpokenAttempt] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const reloadedForDueRef = useRef(false);
  const onDueCountSyncRef = useRef(onDueCountSync);

  useEffect(() => {
    onDueCountSyncRef.current = onDueCountSync;
  }, [onDueCountSync]);

  const [allCards, setAllCards] = useState<FsrsCard[]>([]);
  const [search, setSearch] = useState("");
  const [showAddForm, setShowAddForm] = useState(false);
  const [newPhrase, setNewPhrase] = useState("");
  const [newPattern, setNewPattern] = useState("");
  const [newUk, setNewUk] = useState("");
  const [newContext, setNewContext] = useState("");

  const loadDue = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{
        cards: FsrsDueCard[];
        stats: { totalCards: number; dueCount: number; reviewedToday: number };
      }>("/api/fsrs/due");
      setQueue(res.cards);
      setSessionTotal(res.cards.length);
      setStats(res.stats);
      onDueCountSyncRef.current?.(res.stats.dueCount);
      setRevealed(false);
      setShowHint(false);
      setSpokenAttempt("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Помилка завантаження карток.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadDeck = useCallback(async () => {
    try {
      const q = search.trim() ? `?q=${encodeURIComponent(search.trim())}` : "";
      const res = await apiFetch<{ cards: FsrsCard[] }>(`/api/fsrs/cards${q}`);
      setAllCards(res.cards);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Помилка завантаження словника.");
    }
  }, [search]);

  useEffect(() => {
    void loadDue();
  }, [loadDue]);

  useEffect(() => {
    if (subTab === "deck") {
      void loadDeck();
    }
  }, [subTab, loadDeck]);

  // Keep queue in sync with bottom-nav badge if cards become due again (e.g. "Знову" 1-min step)
  useEffect(() => {
    if (queue.length > 0 || (externalDueCount ?? 0) === 0) {
      reloadedForDueRef.current = false;
      return;
    }
    if (
      !loading &&
      subTab === "review" &&
      queue.length === 0 &&
      (externalDueCount ?? 0) > 0 &&
      !reloadedForDueRef.current
    ) {
      reloadedForDueRef.current = true;
      void loadDue();
    }
  }, [loading, subTab, queue.length, externalDueCount, loadDue]);

  const current = queue[0] ?? null;
  const nextCard = queue[1] ?? null;

  // Preload current card (+ next phrase) so clicking Reveal / Speaker plays instantly
  useEffect(() => {
    if (!current) return;
    void preloadGermanAudio(current.phrase_de, {
      voice: profile.tts_voice,
      rate: profile.speech_rate,
    });
    void preloadGermanAudio(current.context_sentence, {
      voice: profile.tts_voice,
      rate: profile.speech_rate,
    });
    if (nextCard) {
      void preloadGermanAudio(nextCard.phrase_de, {
        voice: profile.tts_voice,
        rate: profile.speech_rate,
      });
    }
  }, [current, nextCard, profile.tts_voice, profile.speech_rate]);
  const doneInSession = Math.max(0, sessionTotal - queue.length);
  const currentIndex = sessionTotal > 0 ? Math.min(sessionTotal, doneInSession + 1) : 0;
  const progressPct =
    sessionTotal > 0 ? Math.round((doneInSession / sessionTotal) * 100) : 0;

  const handleReveal = () => {
    setRevealed(true);
    if (current) {
      void speakGerman(current.phrase_de, {
        voice: profile.tts_voice,
        rate: profile.speech_rate,
      });
    }
  };

  const handleRate = async (rating: 1 | 2 | 3 | 4) => {
    if (!current) return;
    const wasLastInQueue = queue.length <= 1;
    setError(null);
    try {
      const res = await apiFetch<{
        remainingDue: number;
        reviewedToday: number;
      }>("/api/fsrs/review", {
        method: "POST",
        body: JSON.stringify({
          cardId: current.id,
          rating,
          spokenTranscript: spokenAttempt || undefined,
        }),
      });
      hapticNotify(rating === 1 ? "warning" : "success");
      setStats((s) => ({
        ...s,
        dueCount: res.remainingDue,
        reviewedToday: res.reviewedToday,
      }));
      onDueCountSyncRef.current?.(res.remainingDue);
      setRevealed(false);
      setShowHint(false);
      setSpokenAttempt("");
      if (wasLastInQueue && res.remainingDue > 0) {
        await loadDue();
      } else {
        setQueue((prev) => prev.slice(1));
      }
      onStatsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Помилка збереження оцінки.");
    }
  };

  const handleAddCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPhrase.trim() || !newUk.trim() || !newContext.trim()) return;
    setError(null);
    try {
      await apiFetch("/api/fsrs/cards", {
        method: "POST",
        body: JSON.stringify({
          phrase_de: newPhrase,
          article_or_pattern: newPattern,
          translation_uk: newUk,
          context_sentence: newContext,
        }),
      });
      setNewPhrase("");
      setNewPattern("");
      setNewUk("");
      setNewContext("");
      setShowAddForm(false);
      hapticNotify("success");
      void loadDeck();
      void loadDue();
      onStatsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не вдалося додати картку.");
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await apiFetch(`/api/fsrs/cards/${id}`, { method: "DELETE" });
      setAllCards((prev) => prev.filter((c) => c.id !== id));
      await loadDue();
      onStatsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не вдалося видалити картку.");
    }
  };

  const ratingClass: Record<1 | 2 | 3 | 4, string> = {
    1: "badge-danger",
    2: "badge-warning",
    3: "badge-success",
    4: "badge-accent",
  };

  return (
    <div className="space-y-4">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="w-full sm:w-auto sm:min-w-[260px]">
          <SegmentedTabs
            value={subTab}
            onChange={setSubTab}
            options={[
              { value: "review", label: `Повторити (${queue.length})` },
              { value: "deck", label: `Словник (${stats.totalCards})` },
            ]}
          />
        </div>
        <div className="text-secondary text-xs">
          Сьогодні:{" "}
          <strong style={{ color: "var(--success-text)" }}>
            {stats.reviewedToday}
          </strong>
        </div>
      </div>

      {error && (
        <div className="badge-danger rounded-xl px-3.5 py-2.5 text-xs font-medium">
          {error}
        </div>
      )}

      {subTab === "review" && (
        <>
          {loading ? (
            <div className="card text-secondary p-8 text-center text-sm">
              Завантажую картки...
            </div>
          ) : !current ? (
            <div className="card space-y-3 p-8 text-center">
              <CheckCircle2
                className="mx-auto h-10 w-10"
                style={{ color: "var(--success-solid)" }}
              />
              <h2 className="text-lg font-bold">Усі картки на зараз виконано!</h2>
              <p className="text-secondary mx-auto max-w-sm text-sm">
                Ти молодець! Нові фрази додадуться після діалогу або ти можеш
                створити власну картку у вкладці «Словник».
              </p>
            </div>
          ) : (
            <div className="card overflow-hidden">
              {/* Minimal Card Header + Session Progress Bar */}
              <div className="flex items-center justify-between px-5 pt-4 text-xs">
                <span className="badge-neutral rounded-full px-2.5 py-0.5 text-[11px] font-semibold">
                  {REGISTER_LABELS[current.register] ?? current.register}
                </span>
                <span className="text-muted font-semibold tabular-nums">
                  {currentIndex} з {sessionTotal}
                </span>
              </div>
              <div
                className="mx-5 mt-3 h-1 overflow-hidden rounded-full"
                style={{ backgroundColor: "var(--bg-subtle)" }}
              >
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${progressPct}%`,
                    backgroundColor: "var(--accent)",
                  }}
                />
              </div>

              {!revealed ? (
                /* FRONT: Focused single prompt + opt-in hint + compact mic/reveal footer */
                <>
                  <div className="flex flex-col items-center px-6 py-9 text-center sm:py-12">
                    <span className="text-muted text-xs font-medium tracking-wide">
                      Скажи німецькою
                    </span>
                    <div className="mt-3 max-w-md text-2xl font-bold leading-snug tracking-tight sm:text-3xl">
                      {current.translation_uk}
                    </div>

                    {current.article_or_pattern && (
                      <div className="mt-5">
                        {!showHint ? (
                          <button
                            type="button"
                            onClick={() => setShowHint(true)}
                            className="btn-secondary inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium"
                          >
                            <Lightbulb
                              className="h-3.5 w-3.5"
                              style={{ color: "var(--warning-solid)" }}
                            />
                            Підказка
                          </button>
                        ) : (
                          <div className="badge-accent inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold">
                            <Lightbulb className="h-3.5 w-3.5" />
                            <span>{current.article_or_pattern}</span>
                          </div>
                        )}
                      </div>
                    )}

                    {spokenAttempt && (
                      <div className="card-subtle text-secondary mt-4 rounded-full px-3.5 py-1.5 text-xs">
                        Ти сказав: «{spokenAttempt}»
                      </div>
                    )}
                  </div>

                  <div
                    className="flex items-center gap-2.5 px-5 py-4"
                    style={{ borderTop: "1px solid var(--border-subtle)" }}
                  >
                    <button
                      type="button"
                      onClick={handleReveal}
                      aria-label="Показати відповідь"
                      className="btn-secondary inline-flex shrink-0 items-center justify-center gap-1.5 px-3.5 py-3 text-xs font-semibold sm:text-sm"
                    >
                      <Eye className="h-4 w-4" />
                      <span className="sm:hidden">Відповідь</span>
                      <span className="hidden sm:inline">Показати відповідь</span>
                    </button>
                    <MicButton
                      label="Вимовити вголос"
                      className="flex-1 py-3"
                      onError={setError}
                      onTranscript={(text) => setSpokenAttempt(text)}
                    />
                  </div>
                </>
              ) : (
                /* BACK: Clear answer hierarchy + example + spaced repetition rating */
                <div className="space-y-5 p-5 sm:p-6">
                  {/* Subtle reminder of front prompt */}
                  <div className="space-y-1.5 text-center">
                    <div className="text-muted text-xs font-medium">
                      {current.translation_uk}
                    </div>
                    {spokenAttempt && (
                      <div className="text-secondary text-[11px]">
                        Ти сказав: «{spokenAttempt}»
                      </div>
                    )}
                  </div>

                  {/* Primary German Answer */}
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div
                        className="text-2xl font-bold leading-snug tracking-tight"
                        style={{ color: "var(--success-text)" }}
                      >
                        {current.phrase_de}
                      </div>
                      {current.article_or_pattern && (
                        <div className="text-secondary mt-1 text-xs font-medium">
                          {current.article_or_pattern}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void speakGerman(current.phrase_de, {
                          voice: profile.tts_voice,
                          rate: profile.speech_rate,
                        })
                      }
                      className="btn-secondary flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
                      aria-label="Озвучити фразу"
                      title="Озвучити фразу"
                    >
                      <Volume2 className="h-4 w-4" style={{ color: "var(--accent)" }} />
                    </button>
                  </div>

                  {/* Example Context Card */}
                  <div
                    className="flex items-start justify-between gap-3 rounded-xl px-4 py-3"
                    style={{
                      backgroundColor: "var(--bg-subtle)",
                      borderLeft: "3px solid var(--accent)",
                    }}
                  >
                    <p className="text-secondary text-sm leading-relaxed italic">
                      «<InteractiveGermanText text={current.context_sentence} />»
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        void speakGerman(current.context_sentence, {
                          voice: profile.tts_voice,
                          rate: profile.speech_rate,
                        })
                      }
                      className="shrink-0 rounded-lg p-1.5 transition hover:opacity-80"
                      aria-label="Озвучити приклад"
                      title="Озвучити приклад"
                    >
                      <Volume2 className="h-4 w-4" style={{ color: "var(--accent)" }} />
                    </button>
                  </div>

                  {/* Spaced Repetition Rating */}
                  <div
                    className="space-y-2.5 pt-4"
                    style={{ borderTop: "1px solid var(--border-subtle)" }}
                  >
                    <div className="text-muted text-center text-[11px] font-medium">
                      Наскільки легко згадав?
                    </div>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {current.previews.map((p) => (
                        <button
                          key={p.rating}
                          type="button"
                          onClick={() => void handleRate(p.rating)}
                          className={`${ratingClass[p.rating]} rounded-xl px-3 py-2.5 text-center transition hover:opacity-90`}
                        >
                          <div className="text-sm font-bold">{p.label}</div>
                          <div className="mt-0.5 text-[11px] font-medium opacity-85">
                            {p.intervalText}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {subTab === "deck" && (
        <div className="space-y-3">
          {/* Search + Collapsible Add Card Trigger */}
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4"
                style={{ color: "var(--text-muted)" }}
              />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Пошук карток..."
                className="input-field w-full py-2 pl-10 pr-3.5 text-sm"
              />
            </div>
            <button
              type="button"
              onClick={() => setShowAddForm((prev) => !prev)}
              className={`${
                showAddForm ? "btn-secondary" : "btn-primary"
              } inline-flex shrink-0 items-center gap-1.5 px-3.5 py-2 text-xs font-semibold`}
            >
              {showAddForm ? (
                <>
                  <X className="h-3.5 w-3.5" />
                  Скасувати
                </>
              ) : (
                <>
                  <Plus className="h-3.5 w-3.5" />
                  Додати
                </>
              )}
            </button>
          </div>

          {showAddForm && (
            <form onSubmit={handleAddCard} className="card space-y-2.5 p-4">
              <h3 className="flex items-center gap-1.5 text-sm font-bold">
                <Plus className="h-4 w-4" style={{ color: "var(--accent)" }} />
                Нова картка
              </h3>
              <div className="grid gap-2 sm:grid-cols-2">
                <input
                  value={newPhrase}
                  onChange={(e) => setNewPhrase(e.target.value)}
                  placeholder="Нім. фраза (напр. sich erinnern an + Akk)"
                  className="input-field px-3.5 py-2 text-sm"
                />
                <input
                  value={newPattern}
                  onChange={(e) => setNewPattern(e.target.value)}
                  placeholder="Підказка: артикль / патерн (необов’язково)"
                  className="input-field px-3.5 py-2 text-sm"
                />
              </div>
              <input
                value={newUk}
                onChange={(e) => setNewUk(e.target.value)}
                placeholder="Переклад українською"
                className="input-field w-full px-3.5 py-2 text-sm"
              />
              <input
                value={newContext}
                onChange={(e) => setNewContext(e.target.value)}
                placeholder="Речення-приклад німецькою"
                className="input-field w-full px-3.5 py-2 text-sm"
              />
              <button type="submit" className="btn-primary px-4 py-2 text-xs font-semibold">
                Зберегти картку
              </button>
            </form>
          )}

          <div className="space-y-2">
            {allCards.map((card) => (
              <div
                key={card.id}
                className="card flex items-start justify-between gap-3 p-3.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold">{card.phrase_de}</div>
                  <div className="text-secondary text-xs">
                    {card.translation_uk}
                  </div>
                  {card.article_or_pattern && (
                    <div className="badge-neutral mt-1.5 inline-block rounded-md px-2 py-0.5 text-[10px] font-medium">
                      {card.article_or_pattern}
                    </div>
                  )}
                  <div className="text-muted mt-1 text-xs italic">
                    {card.context_sentence}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      void speakGerman(card.phrase_de, {
                        voice: profile.tts_voice,
                        rate: profile.speech_rate,
                      })
                    }
                    className="btn-secondary p-2"
                    aria-label="Озвучити"
                  >
                    <Volume2 className="h-3.5 w-3.5" style={{ color: "var(--accent)" }} />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(card.id)}
                    className="btn-secondary p-2"
                    aria-label="Видалити"
                  >
                    <Trash2 className="h-3.5 w-3.5" style={{ color: "var(--danger-solid)" }} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
