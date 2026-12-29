import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Plus,
  Search,
  Trash2,
  Volume2,
} from "lucide-react";
import { apiFetch } from "../lib/api";
import { speakGerman } from "../lib/audio";
import { hapticNotify } from "../lib/telegram";
import { MicButton } from "../components/MicButton";
import type { FsrsCard, FsrsDueCard, UserProfile } from "../../shared/types";

interface FsrsViewProps {
  profile: UserProfile;
  onStatsChanged: () => void;
}

export function FsrsView({ profile, onStatsChanged }: FsrsViewProps) {
  const [subTab, setSubTab] = useState<"review" | "deck">("review");
  const [queue, setQueue] = useState<FsrsDueCard[]>([]);
  const [stats, setStats] = useState({ totalCards: 0, dueCount: 0, reviewedToday: 0 });
  const [revealed, setRevealed] = useState(false);
  const [spokenAttempt, setSpokenAttempt] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Deck tab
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

  const ratingStyle: Record<1 | 2 | 3 | 4, string> = {
    1: "border-rose-500/40 bg-rose-500/10 text-rose-300",
    2: "border-amber-500/40 bg-amber-500/10 text-amber-300",
    3: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
    4: "border-sky-500/40 bg-sky-500/10 text-sky-300",
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-900/70 p-1">
          <button
            type="button"
            onClick={() => setSubTab("review")}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
              subTab === "review" ? "bg-sky-500/20 text-sky-300" : "text-slate-400"
            }`}
          >
            Повторення ({queue.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab("deck")}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
              subTab === "deck" ? "bg-sky-500/20 text-sky-300" : "text-slate-400"
            }`}
          >
            Усі чанки ({stats.totalCards})
          </button>
        </div>
        <div className="text-muted text-xs">
          Сьогодні повторено: <strong className="text-emerald-400">{stats.reviewedToday}</strong>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
          {error}
        </div>
      )}

      {subTab === "review" && (
        <>
          {loading ? (
            <div className="card p-8 text-center text-sm text-slate-400">
              Завантажую чергу FSRS-6...
            </div>
          ) : !current ? (
            <div className="card space-y-3 p-8 text-center">
              <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-400" />
              <h2 className="text-lg font-bold">Чергу на зараз виконано!</h2>
              <p className="text-muted text-sm">
                Усі активні чанки FSRS повторені. Нові фрази додадуться з
                Upgrade Engine після вечірнього діалогу.
              </p>
            </div>
          ) : (
            <div className="card space-y-5 p-5">
              <div className="flex items-center justify-between text-xs">
                <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-slate-300">
                  {current.register}
                </span>
                <span className="text-muted">
                  FSRS · цільова ретенція 90%
                </span>
              </div>

              <div className="text-center">
                <div className="text-muted text-xs uppercase tracking-wider">
                  Пригадай і проговори німецькою вголос
                </div>
                <div className="mt-2 text-2xl font-bold">{current.translation_uk}</div>
                {current.article_or_pattern && (
                  <div className="mt-2 inline-block rounded-lg bg-sky-500/10 px-2.5 py-1 text-xs text-sky-300">
                    Підказка: {current.article_or_pattern}
                  </div>
                )}
              </div>

              {/* Spoken Recall */}
              <div className="flex flex-col items-center gap-2">
                <MicButton
                  label="Вимовити чанк вголос"
                  onError={setError}
                  onTranscript={(text) => setSpokenAttempt(text)}
                />
                {spokenAttempt && (
                  <div className="rounded-lg bg-slate-800/80 px-3 py-1.5 text-xs text-slate-200">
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
                <div className="space-y-4 border-t border-slate-700/50 pt-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xl font-bold text-emerald-300">
                        {current.phrase_de}
                      </div>
                      <p className="text-muted mt-1 text-sm italic">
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
                      <Volume2 className="h-4 w-4 text-sky-400" />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {current.previews.map((p) => (
                      <button
                        key={p.rating}
                        type="button"
                        onClick={() => void handleRate(p.rating)}
                        className={`rounded-xl border px-3 py-2.5 text-center transition hover:opacity-90 ${ratingStyle[p.rating]}`}
                      >
                        <div className="text-sm font-semibold">{p.label}</div>
                        <div className="mt-0.5 text-[11px] opacity-80">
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
            <h3 className="flex items-center gap-1.5 text-sm font-semibold">
              <Plus className="h-4 w-4 text-sky-400" />
              Додати свій чанк (з артиклем / керуванням)
            </h3>
            <div className="grid gap-2 sm:grid-cols-2">
              <input
                value={newPhrase}
                onChange={(e) => setNewPhrase(e.target.value)}
                placeholder="Нім. чанк (напр. sich erinnern an + Akk)"
                className="rounded-xl border border-slate-700/70 bg-slate-900/70 px-3 py-2 text-sm outline-none focus:border-sky-400"
              />
              <input
                value={newPattern}
                onChange={(e) => setNewPattern(e.target.value)}
                placeholder="Артикль / патерн (опціонально)"
                className="rounded-xl border border-slate-700/70 bg-slate-900/70 px-3 py-2 text-sm outline-none focus:border-sky-400"
              />
            </div>
            <input
              value={newUk}
              onChange={(e) => setNewUk(e.target.value)}
              placeholder="Переклад українською"
              className="w-full rounded-xl border border-slate-700/70 bg-slate-900/70 px-3 py-2 text-sm outline-none focus:border-sky-400"
            />
            <input
              value={newContext}
              onChange={(e) => setNewContext(e.target.value)}
              placeholder="Речення-приклад німецькою"
              className="w-full rounded-xl border border-slate-700/70 bg-slate-900/70 px-3 py-2 text-sm outline-none focus:border-sky-400"
            />
            <button type="submit" className="btn-primary px-4 py-2 text-xs">
              Зберегти у FSRS
            </button>
          </form>

          <div className="relative">
            <Search className="text-muted absolute left-3 top-2.5 h-4 w-4" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Пошук чанків..."
              className="w-full rounded-xl border border-slate-700/70 bg-slate-900/70 py-2 pl-9 pr-3 text-sm outline-none focus:border-sky-400"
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
                  <div className="text-muted text-xs">{card.translation_uk}</div>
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
                    className="btn-secondary p-1.5"
                  >
                    <Volume2 className="h-3.5 w-3.5 text-sky-400" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(card.id)}
                    className="btn-secondary p-1.5"
                  >
                    <Trash2 className="h-3.5 w-3.5 text-rose-400" />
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
