import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Award,
  Calendar,
  CheckCircle2,
  Clock,
  Layers,
  Loader2,
  RotateCcw,
  Send,
  Sparkles,
  Target,
  TrendingUp,
  Volume2,
  XCircle,
} from "lucide-react";
import { apiFetch } from "../lib/api";
import { speakGerman } from "../lib/audio";
import { hapticNotify } from "../lib/telegram";
import { MicButton } from "../components/MicButton";
import { CustomSelect } from "../components/CustomSelect";
import { sanitizeTextForTts } from "../../shared/tts-sanitize";
import type {
  MonthlyDrillItem,
  MonthlyOverviewPayload,
  UserProfile,
} from "../../shared/types";

interface MonthlyReviewSectionProps {
  profile: UserProfile;
  onOpenStudio?: () => void;
}

function formatSpeakingTime(minutes: number): string {
  if (minutes < 60) return `${minutes} хв`;
  const h = (minutes / 60).toFixed(1).replace(/\.0$/, "");
  return `${h} год`;
}

function chunkAppearsInText(text: string, chunk: string): boolean {
  const cleanText = sanitizeTextForTts(text)
    .toLowerCase()
    .replace(/[,.;:!?«»"'„“()[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const cleanChunk = sanitizeTextForTts(chunk)
    .toLowerCase()
    .replace(/[,.;:!?«»"'„“()[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleanText || !cleanChunk) return false;
  if (cleanText.includes(cleanChunk)) return true;

  const words = new Set(cleanText.split(" ").filter(Boolean));
  const keyTokens = cleanChunk
    .split(" ")
    .filter(
      (t) =>
        t.length >= 3 &&
        !["der", "die", "das", "den", "dem", "ein", "eine", "einen", "einem", "sich"].includes(t)
    );
  if (keyTokens.length === 0) return false;
  const matched = keyTokens.filter((tok) => {
    if (words.has(tok)) return true;
    const prefix = tok.slice(0, Math.min(tok.length, Math.max(4, tok.length - 2)));
    return Array.from(words).some((w) => w.startsWith(prefix));
  }).length;
  return matched === keyTokens.length || (keyTokens.length >= 2 && matched / keyTokens.length >= 0.7);
}

export function MonthlyReviewSection({
  profile,
  onOpenStudio,
}: MonthlyReviewSectionProps) {
  const [data, setData] = useState<MonthlyOverviewPayload | null>(null);
  const [selectedMonth, setSelectedMonth] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [sendingTg, setSendingTg] = useState(false);
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [drillInputs, setDrillInputs] = useState<Record<string, string>>({});
  const [responseText, setResponseText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadOverview = useCallback(async (monthKey?: string) => {
    setLoading(true);
    setError(null);
    try {
      const qs = monthKey ? `?month=${encodeURIComponent(monthKey)}` : "";
      const res = await apiFetch<MonthlyOverviewPayload>(`/api/monthly/overview${qs}`);
      setData(res);
      setSelectedMonth(res.selectedMonthKey);
      if (res.review?.production_response) {
        setResponseText(res.review.production_response);
      } else {
        setResponseText("");
      }
      const initialInputs: Record<string, string> = {};
      for (const item of res.review?.drill_items ?? []) {
        if (item.userAttempt) {
          initialInputs[item.id] = item.userAttempt;
        }
      }
      setDrillInputs(initialInputs);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Не вдалося завантажити місячний підсумок."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const monthOptions = useMemo(() => {
    if (!data) return [];
    const seen = new Set<string>();
    const list: Array<{ value: string; label: string; sublabel?: string }> = [];
    list.push({
      value: data.currentMonthKey,
      label: `${data.stats.monthKey === data.currentMonthKey ? data.stats.monthLabelUk : data.currentMonthKey} (поточний)`,
      sublabel: data.isEndOfMonthWindow ? "Оптимальний час для чекпоінту" : undefined,
    });
    seen.add(data.currentMonthKey);

    for (const a of data.archive) {
      if (seen.has(a.month_key)) continue;
      seen.add(a.month_key);
      list.push({
        value: a.month_key,
        label: a.month_label_uk,
        sublabel:
          a.status === "completed" && a.overall_score_pct !== null
            ? `Завершено · ${a.overall_score_pct}%`
            : a.status === "in_progress"
            ? "У процесі"
            : undefined,
      });
    }
    return list;
  }, [data]);

  const startCheckpoint = async (forceRestart = false) => {
    if (!data) return;
    setStarting(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch("/api/monthly/checkpoint/start", {
        method: "POST",
        body: JSON.stringify({
          monthKey: data.selectedMonthKey,
          forceRestart,
        }),
      });
      hapticNotify("success");
      await loadOverview(data.selectedMonthKey);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не вдалося запустити чекпоінт.");
    } finally {
      setStarting(false);
    }
  };

  const submitDrill = async (item: MonthlyDrillItem) => {
    if (!data) return;
    const answerText = (drillInputs[item.id] ?? "").trim();
    if (!answerText) return;
    setCheckingId(item.id);
    setError(null);
    try {
      const res = await apiFetch<{
        item: MonthlyDrillItem;
        drillScorePct: number;
      }>("/api/monthly/checkpoint/drill", {
        method: "POST",
        body: JSON.stringify({
          monthKey: data.selectedMonthKey,
          itemId: item.id,
          answerText,
        }),
      });
      hapticNotify(res.item.passed ? "success" : "warning");
      setData((prev) => {
        if (!prev || !prev.review) return prev;
        return {
          ...prev,
          review: {
            ...prev.review,
            drill_score_pct: res.drillScorePct,
            drill_items: prev.review.drill_items.map((it) =>
              it.id === item.id ? res.item : it
            ),
          },
        };
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Помилка перевірки відповіді.");
    } finally {
      setCheckingId(null);
    }
  };

  const completeCheckpoint = async () => {
    if (!data || responseText.trim().length < 20) {
      setError("Напиши або надиктуй хоча б 2–3 речення німецькою (від 20 символів).");
      return;
    }
    setCompleting(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch("/api/monthly/checkpoint/complete", {
        method: "POST",
        body: JSON.stringify({
          monthKey: data.selectedMonthKey,
          responseText: responseText.trim(),
        }),
      });
      hapticNotify("success");
      setNotice("Місячний чекпоінт збережено в архів!");
      await loadOverview(data.selectedMonthKey);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не вдалося завершити чекпоінт.");
    } finally {
      setCompleting(false);
    }
  };

  const resolveCandidatePattern = async (patternId: string) => {
    setError(null);
    try {
      await apiFetch(`/api/radar/${encodeURIComponent(patternId)}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "resolved" }),
      });
      hapticNotify("success");
      setNotice("Патерн переведено у «Вирішено»!");
      await loadOverview(selectedMonth || undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не вдалося оновити патерн.");
    }
  };

  const sendTelegram = async () => {
    if (!data) return;
    setSendingTg(true);
    setError(null);
    try {
      await apiFetch("/api/monthly/checkpoint/send-telegram", {
        method: "POST",
        body: JSON.stringify({ monthKey: data.selectedMonthKey }),
      });
      hapticNotify("success");
      setNotice("Підсумок місяця надіслано в Telegram!");
      await loadOverview(data.selectedMonthKey);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Не вдалося надіслати в Telegram."
      );
    } finally {
      setSendingTg(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="card text-secondary p-8 text-center text-sm">
        Збираю місячне дзеркало прогресу...
      </div>
    );
  }

  if (!data) {
    return (
      <div className="badge-danger rounded-xl px-4 py-3 text-xs font-medium">
        {error ?? "Не вдалося завантажити дані."}
      </div>
    );
  }

  const { stats, review } = data;
  const resolveCandidates = stats.patternStats.filter((p) => p.resolveCandidate);
  const targetChunks = review?.production_prompt?.targetChunks ?? [];

  return (
    <div className="space-y-4">
      {/* Header & Month Picker */}
      <section className="card space-y-3 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-1.5 text-base font-bold">
              <Calendar className="h-4 w-4" style={{ color: "var(--accent)" }} />
              Місячне дзеркало · {stats.monthLabelUk}
            </h2>
            <p className="text-secondary mt-0.5 text-xs">
              {data.isEndOfMonthWindow
                ? `До кінця місяця лишилось ${data.daysLeftInMonth} дн. — чудовий час пройти 15-хв чекпоінт замість звичайної сесії.`
                : "Доказовий зріз прогресу з D1 (0 AI-токенів) + 15-хвилинний чекпоінт закріплення."}
            </p>
          </div>
          <span
            className={`${
              review?.status === "completed"
                ? "badge-success"
                : review?.status === "in_progress"
                ? "badge-warning"
                : "badge-accent"
            } shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold`}
          >
            {review?.status === "completed"
              ? `Завершено · ${review.overall_score_pct ?? 0}%`
              : review?.status === "in_progress"
              ? "У процесі"
              : "Готово до запуску"}
          </span>
        </div>

        {monthOptions.length > 1 && (
          <CustomSelect
            value={selectedMonth}
            options={monthOptions}
            ariaLabel="Вибір місяця"
            onChange={(val) => {
              setSelectedMonth(val);
              void loadOverview(val);
            }}
          />
        )}
      </section>

      {error && (
        <div className="badge-danger rounded-xl px-3.5 py-2.5 text-xs font-medium">
          {error}
        </div>
      )}
      {notice && (
        <div className="badge-success rounded-xl px-3.5 py-2.5 text-xs font-medium">
          {notice}
        </div>
      )}

      {/* Part 1: Mirror KPIs */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="card p-3.5 text-center">
          <div className="text-lg font-extrabold" style={{ color: "var(--accent-text)" }}>
            {stats.activeDays} / {stats.targetMonthlyDays}
          </div>
          <div className="text-secondary mt-0.5 text-[11px]">
            Активні дні ({stats.rhythmPct}%)
          </div>
        </div>
        <div className="card p-3.5 text-center">
          <div className="text-lg font-extrabold" style={{ color: "var(--success-text)" }}>
            ~{formatSpeakingTime(stats.estimatedSpeakingMinutes)}
          </div>
          <div className="text-secondary mt-0.5 text-[11px]">
            Живого мовлення
          </div>
        </div>
        <div className="card p-3.5 text-center">
          <div className="text-lg font-extrabold" style={{ color: "var(--text-primary)" }}>
            {stats.cardsReviewed}
          </div>
          <div className="text-secondary mt-0.5 text-[11px]">
            Повторень · +{stats.newCardsAdded} нових
          </div>
        </div>
        <div className="card p-3.5 text-center">
          <div className="text-lg font-extrabold" style={{ color: "var(--warning-text)" }}>
            {stats.avgExamPct !== null
              ? `${stats.avgExamPct}%`
              : stats.fluency.speechRateDelta !== null
              ? `${stats.fluency.speechRateDelta >= 0 ? "+" : ""}${stats.fluency.speechRateDelta}`
              : stats.stabilizedCards}
          </div>
          <div className="text-secondary mt-0.5 text-[11px]">
            {stats.avgExamPct !== null
              ? "Сер. бал іспитів"
              : stats.fluency.speechRateDelta !== null
              ? "Δ темп (скл/хв)"
              : "Стабільних карток"}
          </div>
        </div>
      </div>

      {/* Extra stats strip */}
      <div className="card-subtle flex flex-wrap justify-between gap-2 px-4 py-2.5 text-xs">
        <span className="text-secondary">
          Діалогів: <strong>{stats.dialogueSessions}</strong>
        </span>
        <span className="text-secondary">
          Монологів: <strong>{stats.fluency.recordingsCount}</strong>
        </span>
        <span className="text-secondary">
          Письма: <strong>{stats.writingCount}</strong>
        </span>
        <span className="text-secondary">
          Подкастів: <strong>{stats.podcastsCount}</strong>
        </span>
        <span className="text-secondary">
          Self-Repair:{" "}
          <strong>
            {stats.overallSelfRepairRate !== null ? `${stats.overallSelfRepairRate}%` : "—"}
          </strong>
        </span>
      </div>

      {/* Top-5 stubborn cards */}
      {stats.hardestCards.length > 0 && (
        <section className="card space-y-2.5 p-4">
          <h3 className="flex items-center gap-1.5 text-sm font-bold">
            <Layers className="h-4 w-4" style={{ color: "var(--warning-solid)" }} />
            Топ-5 найвпертіших карток місяця
          </h3>
          <div className="space-y-2">
            {stats.hardestCards.map((card) => (
              <div
                key={card.id}
                className="card-subtle flex items-center justify-between gap-2 px-3 py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold">{card.phrase_de}</div>
                  <div className="text-secondary text-xs">
                    {card.translation_uk} · зривів: {card.lapses} · повторень: {card.reps}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void speakGerman(card.phrase_de, {
                      voice: profile.tts_voice,
                      rate: profile.speech_rate,
                    })
                  }
                  className="btn-secondary shrink-0 p-2"
                  aria-label="Озвучити фразу"
                >
                  <Volume2 className="h-3.5 w-3.5" style={{ color: "var(--accent)" }} />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Resolve candidates */}
      {resolveCandidates.length > 0 && (
        <section className="card space-y-2.5 p-4">
          <h3 className="flex items-center gap-1.5 text-sm font-bold">
            <Target className="h-4 w-4" style={{ color: "var(--success-solid)" }} />
            Кандидати на статус «Вирішено»
          </h3>
          {resolveCandidates.map((p) => (
            <div
              key={p.id}
              className="badge-success flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-xs"
            >
              <div>
                <div className="font-bold">{p.title_uk}</div>
                <div className="opacity-85">
                  Self-Repair: {p.selfRepairRate ?? 0}% · правильних вживань: {p.correct_uses_30d}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void resolveCandidatePattern(p.id)}
                className="btn-secondary shrink-0 px-3 py-1.5 text-xs font-semibold"
              >
                Позначити «Вирішено»
              </button>
            </div>
          ))}
        </section>
      )}

      {/* Part 2: 15-minute Consolidation Checkpoint */}
      <section className="card space-y-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-1.5 text-base font-bold">
              <Sparkles className="h-4 w-4" style={{ color: "var(--accent)" }} />
              Місячний чекпоінт закріплення (~15 хв)
            </h3>
            <p className="text-secondary mt-0.5 text-xs">
              1) Ремонт найвпертіших 5 → 2) Жива практика з чанками місяця → 3) Вердикт і план.
            </p>
          </div>
          <div className="flex items-center gap-1.5 text-[11px] text-muted">
            <Clock className="h-3.5 w-3.5" />
            Замінює 1 звичайну сесію
          </div>
        </div>

        {!review || review.status === "not_started" ? (
          <button
            type="button"
            disabled={starting}
            onClick={() => void startCheckpoint(false)}
            className="btn-primary flex w-full items-center justify-center gap-2 py-3 text-sm font-bold"
          >
            {starting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Готую чекпоінт місяця...
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                Почати місячний чекпоінт
              </>
            )}
          </button>
        ) : (
          <div className="space-y-5">
            {/* Step 1: Stubborn 5 Drill */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold">
                  Крок 1 (5 хв) · Ремонт найвпертіших {review.drill_items.length}
                </h4>
                {review.drill_score_pct !== null && (
                  <span className="badge-accent rounded-full px-2.5 py-0.5 text-xs font-semibold">
                    Точність: {review.drill_score_pct}%
                  </span>
                )}
              </div>

              {review.drill_items.map((item, idx) => (
                <div key={item.id} className="card-subtle space-y-2 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-xs font-semibold">
                      {idx + 1}. {item.promptUk}
                    </div>
                    <span
                      className={`${
                        item.sourceType === "repair" ? "badge-warning" : "badge-neutral"
                      } shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold`}
                    >
                      {item.sourceType === "repair" ? "Помилка" : "Картка"}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <MicButton
                      compact
                      onError={setError}
                      onTranscript={(text) =>
                        setDrillInputs((prev) => ({ ...prev, [item.id]: text }))
                      }
                    />
                    <input
                      type="text"
                      value={drillInputs[item.id] ?? ""}
                      onChange={(e) =>
                        setDrillInputs((prev) => ({
                          ...prev,
                          [item.id]: e.target.value,
                        }))
                      }
                      placeholder="Введи або надиктуй німецькою..."
                      className="input-field min-w-0 flex-1 px-3 py-2 text-xs"
                    />
                    <button
                      type="button"
                      disabled={
                        checkingId === item.id ||
                        !(drillInputs[item.id] ?? "").trim()
                      }
                      onClick={() => void submitDrill(item)}
                      className="btn-primary shrink-0 px-3 py-2 text-xs font-semibold"
                    >
                      {checkingId === item.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        "Перевірити"
                      )}
                    </button>
                  </div>

                  {item.passed !== undefined && (
                    <div
                      className={`${
                        item.passed ? "badge-success" : "badge-danger"
                      } flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs`}
                    >
                      <span className="flex items-center gap-1.5">
                        {item.passed ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <XCircle className="h-3.5 w-3.5 shrink-0" />
                        )}
                        {item.feedbackUk}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void speakGerman(item.targetDe, {
                            voice: profile.tts_voice,
                            rate: profile.speech_rate,
                          })
                        }
                        className="shrink-0 p-1 opacity-85 hover:opacity-100"
                        aria-label="Озвучити еталон"
                      >
                        <Volume2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Step 2: Integration Production */}
            {review.production_prompt && (
              <div
                className="space-y-3 pt-4"
                style={{ borderTop: "1px solid var(--border-subtle)" }}
              >
                <div>
                  <h4 className="text-sm font-bold">
                    Крок 2 (8 хв) · {review.production_prompt.titleUk}
                  </h4>
                  <p className="text-secondary mt-1 text-xs leading-relaxed">
                    {review.production_prompt.situationUk}
                  </p>
                  <p className="text-muted mt-1 text-xs italic">
                    «{review.production_prompt.situationDe}»
                  </p>
                </div>

                <div className="space-y-1.5">
                  <div className="text-muted text-[11px] font-semibold uppercase">
                    Вплети у відповідь цільові чанки місяця:
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {targetChunks.map((chunk) => {
                      const matched = chunkAppearsInText(responseText, chunk);
                      return (
                        <span
                          key={chunk}
                          className={`${
                            matched ? "badge-success" : "badge-accent"
                          } inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold`}
                        >
                          {matched && <CheckCircle2 className="h-3 w-3" />}
                          {chunk}
                        </span>
                      );
                    })}
                  </div>
                </div>

                <div className="badge-warning rounded-xl px-3 py-2 text-xs">
                  💡 {review.production_prompt.focusPatternHintUk}
                </div>

                <div className="flex items-start gap-2">
                  <MicButton
                    compact
                    onError={setError}
                    onTranscript={(text) =>
                      setResponseText((prev) => (prev ? `${prev} ${text}` : text))
                    }
                  />
                  <textarea
                    rows={4}
                    value={responseText}
                    onChange={(e) => setResponseText(e.target.value)}
                    placeholder="Напиши або надиктуй 4–8 речень німецькою, використовуючи фрази вище..."
                    className="input-field min-w-0 flex-1 px-3.5 py-2.5 text-sm"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={completing || responseText.trim().length < 20}
                    onClick={() => void completeCheckpoint()}
                    className="btn-primary flex flex-1 items-center justify-center gap-2 py-2.5 text-xs font-bold sm:flex-none sm:px-5"
                  >
                    {completing ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Формую вердикт...
                      </>
                    ) : (
                      "Завершити і отримати вердикт"
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => void startCheckpoint(true)}
                    disabled={starting}
                    className="btn-secondary inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-semibold"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Перезапустити
                  </button>
                </div>
              </div>
            )}

            {/* Step 3: Verdict */}
            {review.status === "completed" && review.verdict && (
              <div
                className="space-y-3 pt-4"
                style={{ borderTop: "1px solid var(--border-subtle)" }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="flex items-center gap-1.5 text-sm font-bold">
                    <Award className="h-4 w-4" style={{ color: "var(--success-solid)" }} />
                    Крок 3 · Вердикт місяця
                  </h4>
                  <span className="badge-success rounded-full px-3 py-1 text-xs font-bold">
                    Загальний бал: {review.overall_score_pct ?? 0}%
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="card-subtle p-3 text-center">
                    <div className="text-muted">Ремонт 5 складних</div>
                    <div className="mt-0.5 text-lg font-extrabold">
                      {review.drill_score_pct ?? 0}%
                    </div>
                  </div>
                  <div className="card-subtle p-3 text-center">
                    <div className="text-muted">Жива інтеграція</div>
                    <div className="mt-0.5 text-lg font-extrabold">
                      {review.production_score_pct ?? 0}%
                    </div>
                  </div>
                </div>

                <p className="text-sm font-medium leading-relaxed">
                  {review.verdict.summaryUk}
                </p>

                <div className="grid gap-2.5 sm:grid-cols-2 text-xs">
                  <div className="badge-success rounded-xl p-3 space-y-1">
                    <div className="font-bold">Що вже на автоматі</div>
                    <ul className="list-inside list-disc space-y-0.5">
                      {review.verdict.strengthsUk.map((s, i) => (
                        <li key={i}>{s}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="badge-accent rounded-xl p-3 space-y-1">
                    <div className="font-bold">Фокус на наступний місяць</div>
                    <ul className="list-inside list-disc space-y-0.5">
                      {review.verdict.nextMonthFocusUk.map((s, i) => (
                        <li key={i}>{s}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="card-subtle flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
                  <div className="flex items-start gap-2">
                    <TrendingUp
                      className="mt-0.5 h-4 w-4 shrink-0"
                      style={{ color: "var(--accent)" }}
                    />
                    <span>{review.verdict.phaseNoteUk}</span>
                  </div>
                  {review.verdict.phaseRecommendation === "ready_next" && onOpenStudio && (
                    <button
                      type="button"
                      onClick={onOpenStudio}
                      className="btn-primary px-3 py-1.5 text-xs font-semibold"
                    >
                      Змінити фазу в Студії
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  disabled={sendingTg}
                  onClick={() => void sendTelegram()}
                  className="btn-secondary flex w-full items-center justify-center gap-2 py-2.5 text-xs font-semibold"
                >
                  <Send className="h-3.5 w-3.5" />
                  {review.sent_to_telegram
                    ? "Надіслати підсумок у Telegram ще раз"
                    : "Надіслати підсумок у Telegram"}
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Archive */}
      {data.archive.length > 0 && (
        <section className="card space-y-2.5 p-4">
          <h3 className="text-sm font-bold">Архів місяців</h3>
          <div className="space-y-1.5">
            {data.archive.map((item) => (
              <button
                key={item.month_key}
                type="button"
                onClick={() => {
                  setSelectedMonth(item.month_key);
                  void loadOverview(item.month_key);
                }}
                className="card-subtle flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-xs transition hover:opacity-90"
              >
                <div>
                  <span className="font-semibold">{item.month_label_uk}</span>
                  <span className="text-muted ml-2">
                    · активних днів: {item.active_days}
                  </span>
                </div>
                <span
                  className={`${
                    item.status === "completed" ? "badge-success" : "badge-warning"
                  } rounded-full px-2 py-0.5 text-[10px] font-semibold`}
                >
                  {item.status === "completed"
                    ? `${item.overall_score_pct ?? 0}%`
                    : "У процесі"}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
