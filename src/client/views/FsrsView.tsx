import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Plus, Search, Trash2, Volume2 } from "lucide-react";
import { apiFetch } from "../lib/api";
import { speakGerman } from "../lib/audio";
import { hapticNotify } from "../lib/telegram";
import { MicButton } from "../components/MicButton";
import { SegmentedTabs } from "../components/SegmentedTabs";
import type { FsrsCard, FsrsDueCard, UserProfile } from "../../shared/types";

interface FsrsViewProps {
  profile: UserProfile;
  onStatsChanged: () => void;
}

const REGISTER_LABELS: Record<string, string> = {
  standard: "Стандарт",
  umgangssprache: "Розмовний",
  bildungssprache: "Офіційний",
};

export function FsrsView({ profile, onStatsChanged }: FsrsViewProps) {
  const [subTab, setSubTab] = useState<"review" | "deck">("review");
  const [queue, setQueue] = useState<FsrsDueCard[]>([]);
  const [stats, setStats] = useState({ totalCards: 0, dueCount: 0, reviewedToday: 0 });
  const [revealed, setRevealed] = useState(false);
  const [spokenAttempt, setSpokenAttempt] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [allCards, setAllCards] = useState<FsrsCard[]>([]);
  const [search, setSearch] = useState("");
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
      setStats(res.stats);
      setRevealed(false);
      setSpokenAttempt("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Помилка завантаження FSRS.");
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
      setError(err instanceof Error ? err.message : "Помилка завантаження колоди.");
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

  const current = queue[0] ?? null;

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
    setError(null);
    try {
      await apiFetch("/api/fsrs/review", {
        method: "POST",
        body: JSON.stringify({
          cardId: current.id,
          rating,
          spokenTranscript: spokenAttempt || undefined,
        }),
      });
      hapticNotify(rating === 1 ? "warning" : "success");
      setQueue((prev) => prev.slice(1));
      setStats((s) => ({
        ...s,
        dueCount: Math.max(0, s.dueCount - 1),
        reviewedToday: s.reviewedToday + 1,
      }));
      setRevealed(false);
      setSpokenAttempt("");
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="w-full sm:w-auto sm:min-w-[260px]">
          <SegmentedTabs
            value={subTab}
            onChange={setSubTab}
            options={[
              { value: "review", label: `Повторення (${queue.length})` },
              { value: "deck", label: `Усі чанки (${stats.totalCards})` },
            ]}
          />
        </div>
        <div className="text-secondary text-xs">
          Сьогодні повторено:{" "}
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
              Завантажую чергу FSRS-6...
            </div>
          ) : !current ? (
            <div className="card space-y-3 p-8 text-center">
              <CheckCircle2
                className="mx-auto h-10 w-10"
                style={{ color: "var(--success-solid)" }}
              />
              <h2 className="text-lg font-bold">Чергу на зараз виконано!</h2>
              <p className="text-secondary text-sm">
                Усі активні чанки FSRS повторені. Нові фрази додадуться з
                Upgrade Engine після вечірнього діалогу.
              </p>
            </div>
          ) : (
            <div className="card space-y-5 p-5">
              <div className="flex items-center justify-between text-xs">
                <span className="badge-neutral px-3 py-1 font-semibold">
                  {REGISTER_LABELS[current.register] ?? current.register}
                </span>
                <span className="text-muted font-medium">
                  FSRS · цільова ретенція 90%
                </span>
              </div>

              <div className="py-2 text-center">
                <div className="text-muted text-xs font-semibold uppercase tracking-wider">
                  Пригадай і проговори німецькою вголос
                </div>
                <div className="mt-2.5 text-2xl font-bold tracking-tight">
                  {current.translation_uk}
                </div>
                {current.article_or_pattern && (
                  <div className="badge-accent mt-3 inline-block rounded-lg px-3 py-1 text-xs font-semibold">
                    Підказка: {current.article_or_pattern}
                  </div>
                )}
              </div>

              <div className="flex flex-col items-center gap-2">
                <MicButton
                  label="Вимовити чанк вголос"
                  onError={setError}
                  onTranscript={(text) => setSpokenAttempt(text)}
                />
                {spokenAttempt && (
                  <div className="card-subtle text-secondary px-3 py-1.5 text-xs">
                    Ти сказав: «{spokenAttempt}»
                  </div>
                )}
              </div>

              {!revealed ? (
                <button
                  type="button"
                  onClick={handleReveal}
                  className="btn-secondary w-full py-3 text-sm font-semibold"
                >
                  Показати відповідь
                </button>
              ) : (
                <div
                  className="space-y-4 pt-4"
                  style={{ borderTop: "1px solid var(--border-subtle)" }}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div
                        className="text-xl font-bold"
                        style={{ color: "var(--success-text)" }}
                      >
                        {current.phrase_de}
                      </div>
                      <p className="text-secondary mt-1 text-sm italic">
                        «{current.context_sentence}»
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void speakGerman(
                          `${current.phrase_de}. ${current.context_sentence}`,
                          {
                            voice: profile.tts_voice,
                            rate: profile.speech_rate,
                          }
                        )
                      }
                      className="btn-secondary shrink-0 p-2.5"
                      aria-label="Озвучити"
                    >
                      <Volume2 className="h-4 w-4" style={{ color: "var(--accent)" }} />
                    </button>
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
              )}
            </div>
          )}
        </>
      )}

      {subTab === "deck" && (
        <div className="space-y-4">
          <form onSubmit={handleAddCard} className="card space-y-2.5 p-4">
            <h3 className="flex items-center gap-1.5 text-sm font-bold">
              <Plus className="h-4 w-4" style={{ color: "var(--accent)" }} />
              Додати свій чанк (з артиклем / керуванням)
            </h3>
            <div className="grid gap-2 sm:grid-cols-2">
              <input
                value={newPhrase}
                onChange={(e) => setNewPhrase(e.target.value)}
                placeholder="Нім. чанк (напр. sich erinnern an + Akk)"
                className="input-field px-3.5 py-2 text-sm"
              />
              <input
                value={newPattern}
                onChange={(e) => setNewPattern(e.target.value)}
                placeholder="Артикль / патерн (опціонально)"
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
            <button type="submit" className="btn-primary px-4 py-2 text-xs">
              Зберегти у FSRS
            </button>
          </form>

          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4"
              style={{ color: "var(--text-muted)" }}
            />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Пошук чанків..."
              className="input-field w-full py-2 pl-10 pr-3.5 text-sm"
            />
          </div>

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
