import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  BookmarkCheck,
  Clock,
  HardDrive,
  History,
  Loader2,
  Lock,
  Mic,
  Play,
  RotateCcw,
  Square,
  TrendingUp,
  User,
  Wrench,
} from "lucide-react";
import { apiFetch, getAuthHeaders } from "../lib/api";
import { AudioRecorder, transcribeBlob } from "../lib/audio";
import { analyzeAudioBlob } from "../lib/vad-metrics";
import { hapticNotify, hapticTap } from "../lib/telegram";
import { CustomSelect } from "../components/CustomSelect";
import { SegmentedTabs } from "../components/SegmentedTabs";
import { InteractiveGermanText } from "../components/InteractiveGermanText";
import {
  MONOLOGUE_ROUND_DURATIONS_SEC,
  MONOLOGUE_TOPICS,
} from "../../shared/stage2-topics";
import {
  PHASE_META,
  type AudioStorageStats,
  type FluencyMetrics,
  type FluencyRecording,
  type PitstopFeedback,
  type TimeMachineComparison,
  type UserProfile,
} from "../../shared/types";

interface MonologueViewProps {
  profile: UserProfile;
}

interface RoundResult {
  round: 1 | 2 | 3;
  recording: FluencyRecording | null;
  metrics: FluencyMetrics;
  transcript: string;
  blob: Blob | null;
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, "0")}`;
}

function AuthAudioPlayer({ audioId }: { audioId: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const loadAudio = async () => {
    if (url || loading) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/audio/${audioId}`, {
        headers: getAuthHeaders(),
      });
      if (!res.ok) return;
      const blob = await res.blob();
      setUrl(URL.createObjectURL(blob));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [url]);

  if (url) {
    return <audio controls src={url} className="h-9 w-full" autoPlay />;
  }

  return (
    <button
      type="button"
      onClick={() => void loadAudio()}
      className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold"
    >
      {loading ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      ) : (
        <Play className="h-3.5 w-3.5" style={{ color: "var(--accent)" }} />
      )}
      Прослухати запис
    </button>
  );
}

export function MonologueView({ profile }: MonologueViewProps) {
  const [subTab, setSubTab] = useState<"drill" | "timemachine">("drill");
  const durations = MONOLOGUE_ROUND_DURATIONS_SEC[profile.phase];
  const drillLabel =
    profile.phase === 0 ? "Тренажер 2 → 1.5 → 1" : "Тренажер 3 → 2 → 1.5";

  const phaseTopics = MONOLOGUE_TOPICS.filter((t) => t.phase === profile.phase);
  const [topicKey, setTopicKey] = useState(phaseTopics[0]?.topicKey ?? "");
  const topic = phaseTopics.find((t) => t.topicKey === topicKey) ?? phaseTopics[0];

  const [step, setStep] = useState<"prep" | "round" | "pitstop" | "summary">("prep");
  const [currentRound, setCurrentRound] = useState<1 | 2 | 3>(1);
  const [timerSec, setTimerSec] = useState<number>(60);
  const [timerActive, setTimerActive] = useState(false);
  const [recordingState, setRecordingState] = useState<"idle" | "recording" | "processing">("idle");
  const [manualTranscript, setManualTranscript] = useState("");
  const [roundResults, setRoundResults] = useState<RoundResult[]>([]);
  const [pitstop, setPitstop] = useState<PitstopFeedback | null>(null);
  const [pitstopLoading, setPitstopLoading] = useState(false);
  const [checkpointSaved, setCheckpointSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const recorderRef = useRef<AudioRecorder | null>(null);

  // Time Machine state
  const [history, setHistory] = useState<FluencyRecording[]>([]);
  const [storageStats, setStorageStats] = useState<AudioStorageStats | null>(null);
  const [compareOlderId, setCompareOlderId] = useState("");
  const [compareNewerId, setCompareNewerId] = useState("");
  const [comparison, setComparison] = useState<TimeMachineComparison | null>(null);
  const [comparing, setComparing] = useState(false);

  const loadHistory = useCallback(async () => {
    try {
      const res = await apiFetch<{
        recordings: FluencyRecording[];
        storageStats: AudioStorageStats;
      }>("/api/fluency/recordings?checkpointsOnly=1");
      setHistory(res.recordings);
      setStorageStats(res.storageStats);
      if (res.recordings.length >= 2) {
        setCompareNewerId((prev) => prev || res.recordings[0].id);
        setCompareOlderId((prev) => prev || res.recordings[res.recordings.length - 1].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Помилка завантаження історії.");
    }
  }, []);

  useEffect(() => {
    if (subTab === "timemachine") {
      void loadHistory();
    }
  }, [subTab, loadHistory]);

  useEffect(() => {
    if (!timerActive) return;
    const id = setInterval(() => {
      setTimerSec((prev) => {
        if (prev <= 1) {
          setTimerActive(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [timerActive]);

  const listenerForRound = (round: 1 | 2 | 3) => {
    if (!topic) return "";
    if (round === 1) return topic.round1Listener;
    if (round === 2) return topic.round2Listener;
    return topic.round3Listener;
  };

  const startRound = (round: 1 | 2 | 3) => {
    setError(null);
    setCurrentRound(round);
    setTimerSec(durations[round - 1]);
    setTimerActive(false);
    setStep("round");
  };

  const toggleRecord = async () => {
    if (recordingState === "processing") return;
    setError(null);

    if (recordingState === "idle") {
      try {
        const rec = new AudioRecorder();
        await rec.start({ bitsPerSecond: 16000 });
        recorderRef.current = rec;
        setRecordingState("recording");
        setTimerSec(durations[currentRound - 1]);
        setTimerActive(true);
        hapticTap("medium");
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Немає доступу до мікрофона."
        );
      }
      return;
    }

    const rec = recorderRef.current;
    if (!rec || !topic) return;
    setTimerActive(false);
    setRecordingState("processing");
    try {
      const { blob } = await rec.stop();
      recorderRef.current = null;

      let transcript = "";
      try {
        const stt = await transcribeBlob(blob);
        transcript = stt.text;
      } catch {
        transcript = manualTranscript.trim();
        setError(
          "Whisper STT недоступний — встав або допиши транскрипт вручну для точних метрик."
        );
      }

      const metrics = await analyzeAudioBlob(blob, transcript || "Deutsch");
      let saved: FluencyRecording | null = null;

      if (transcript.trim()) {
        const isCheckpoint = currentRound === 3;
        const form = new FormData();
        form.append(
          "meta",
          JSON.stringify({
            topicKey: topic.topicKey,
            topicTitle: topic.titleUk,
            roundNumber: currentRound,
            transcript,
            ...metrics,
            isCheckpoint,
          })
        );
        if (isCheckpoint && blob.size <= 1_450_000) {
          form.append("audio", blob, `round3-${topic.topicKey}.webm`);
        }
        const res = await apiFetch<{ recording: FluencyRecording }>(
          "/api/fluency/recordings",
          { method: "POST", body: form }
        );
        saved = res.recording;
        if (isCheckpoint) {
          setCheckpointSaved(true);
        }
      }

      const result: RoundResult = {
        round: currentRound,
        recording: saved,
        metrics,
        transcript,
        blob,
      };
      setRoundResults((prev) => [
        ...prev.filter((r) => r.round !== currentRound),
        result,
      ]);
      hapticNotify("success");

      if (currentRound === 1) {
        setStep("pitstop");
        if (saved) {
          setPitstopLoading(true);
          try {
            const ps = await apiFetch<{ pitstop: PitstopFeedback }>(
              "/api/fluency/pitstop",
              {
                method: "POST",
                body: JSON.stringify({ recordingId: saved.id }),
              }
            );
            setPitstop(ps.pitstop);
          } catch (err) {
            setError(
              err instanceof Error
                ? err.message
                : "Не вдалося отримати AI-піт-стоп."
            );
          } finally {
            setPitstopLoading(false);
          }
        }
      } else if (currentRound === 2) {
        startRound(3);
      } else {
        setStep("summary");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Помилка обробки запису.");
    } finally {
      setRecordingState("idle");
    }
  };

  const resetDrill = () => {
    if (recorderRef.current) {
      recorderRef.current.cancel();
      recorderRef.current = null;
    }
    setRecordingState("idle");
    setRoundResults([]);
    setPitstop(null);
    setCheckpointSaved(false);
    setManualTranscript("");
    setCurrentRound(1);
    setTimerSec(60);
    setTimerActive(false);
    setStep("prep");
  };

  const topicLocked =
    timerActive ||
    recordingState !== "idle" ||
    step === "round" ||
    step === "pitstop" ||
    (step === "prep" && timerSec < 60);

  const runCompare = async () => {
    if (!compareOlderId || !compareNewerId || compareOlderId === compareNewerId) {
      setError("Обери два різні записи для порівняння.");
      return;
    }
    setComparing(true);
    setError(null);
    try {
      const res = await apiFetch<TimeMachineComparison>("/api/fluency/compare", {
        method: "POST",
        body: JSON.stringify({ olderId: compareOlderId, newerId: compareNewerId }),
      });
      setComparison(res);
      hapticNotify("success");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не вдалося порівняти.");
    } finally {
      setComparing(false);
    }
  };

  const usedMb = storageStats ? (storageStats.totalBytes / 1024 / 1024).toFixed(2) : "0.00";
  const budgetMb = storageStats ? Math.round(storageStats.budgetBytes / 1024 / 1024) : 200;

  return (
    <div className="space-y-4">
      <SegmentedTabs
        value={subTab}
        onChange={setSubTab}
        options={[
          {
            value: "drill",
            label: drillLabel,
            icon: <Mic className="h-3.5 w-3.5" />,
          },
          {
            value: "timemachine",
            label: "Машина часу",
            icon: <History className="h-3.5 w-3.5" />,
          },
        ]}
      />

      {error && (
        <div className="badge-danger rounded-xl px-3.5 py-2.5 text-xs font-medium">
          {error}
        </div>
      )}

      {subTab === "drill" && topic && (
        <div className="space-y-4">
          <section className="card space-y-3 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="badge-accent rounded-full px-3 py-1 text-xs font-semibold">
                {PHASE_META[profile.phase].badge}
              </span>
              <span className="text-muted text-xs font-medium">
                Модифікована техніка 4/3/2
              </span>
            </div>
            <div>
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <label className="text-secondary text-xs font-semibold">
                  Тема монологу:
                </label>
                {topicLocked && (
                  <div className="flex items-center gap-2">
                    <span className="badge-warning inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold">
                      <Lock className="h-3 w-3" />
                      Тема заблокована під час активного таймера
                    </span>
                    <button
                      type="button"
                      onClick={resetDrill}
                      className="btn-secondary inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-semibold"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Скинути
                    </button>
                  </div>
                )}
              </div>
              <CustomSelect
                value={topic.topicKey}
                disabled={topicLocked}
                ariaLabel="Тема монологу"
                options={phaseTopics.map((t) => ({
                  value: t.topicKey,
                  label: t.titleUk,
                  sublabel: t.titleDe,
                }))}
                onChange={(val) => {
                  if (topicLocked) return;
                  setTopicKey(val);
                  resetDrill();
                }}
              />
            </div>

            <div className="card-subtle p-3.5">
              <div className="text-sm font-bold">{topic.titleDe}</div>
              <ul className="text-secondary mt-2 list-inside list-disc space-y-1 text-xs">
                {topic.cuesDe.map((cue, idx) => (
                  <li key={idx}>{cue}</li>
                ))}
              </ul>
            </div>
          </section>

          {step === "prep" && (
            <section className="card space-y-4 p-5 text-center">
              <div className="text-muted text-xs font-semibold uppercase tracking-wider">
                Підготовка (ключові слова, не повний текст)
              </div>
              <div
                className="text-4xl font-extrabold tabular-nums"
                style={{ color: "var(--accent-text)" }}
              >
                {formatClock(timerSec)}
              </div>
              <div className="flex justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setTimerActive((v) => !v)}
                  className="btn-secondary px-4 py-2 text-xs font-semibold"
                >
                  {timerActive ? "Пауза" : "Запустити 60 с"}
                </button>
                <button
                  type="button"
                  onClick={() => startRound(1)}
                  className="btn-primary flex items-center gap-1.5 px-5 py-2 text-xs"
                >
                  До Раунду 1 ({durations[0]} с)
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </section>
          )}

          {step === "round" && (
            <section className="card space-y-4 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-bold">
                    Раунд {currentRound} із 3 ·{" "}
                    {Math.round((durations[currentRound - 1] / 60) * 10) / 10} хв
                  </div>
                  <div className="text-secondary mt-0.5 flex items-center gap-1 text-xs">
                    <User className="h-3.5 w-3.5" />
                    Слухач: {listenerForRound(currentRound)}
                  </div>
                </div>
                <div
                  className="flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-lg font-extrabold tabular-nums"
                  style={{
                    backgroundColor: "var(--accent-soft)",
                    color: "var(--accent-text)",
                  }}
                >
                  <Clock className="h-4 w-4" />
                  {formatClock(timerSec)}
                </div>
              </div>

              {currentRound >= 2 && pitstop && (
                <div className="badge-warning rounded-xl p-3 text-xs">
                  <div className="font-bold">Обов’язково інтегруй у цьому раунді:</div>
                  <div className="mt-1">
                    • {pitstop.rightQuote}{" "}
                    {pitstop.upgrades.map((u) => `· ${u.phraseDe}`).join(" ")}
                  </div>
                </div>
              )}

              <textarea
                rows={2}
                value={manualTranscript}
                onChange={(e) => setManualTranscript(e.target.value)}
                placeholder="(Опціонально) Запасний транскрипт, якщо мікрофон або STT недоступні..."
                className="input-field w-full px-3 py-2 text-xs"
              />

              <div className="flex flex-col items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={recordingState === "processing"}
                  onClick={() => void toggleRecord()}
                  className={`flex items-center gap-2 rounded-2xl px-6 py-3.5 text-sm font-bold transition ${
                    recordingState === "recording"
                      ? "recording-pulse text-white"
                      : "btn-primary"
                  }`}
                  style={
                    recordingState === "recording"
                      ? { backgroundColor: "var(--danger-solid)" }
                      : undefined
                  }
                >
                  {recordingState === "processing" ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Аналізую VAD-паузи та STT...
                    </>
                  ) : recordingState === "recording" ? (
                    <>
                      <Square className="h-4 w-4 fill-current" />
                      Завершити раунд {currentRound}
                    </>
                  ) : (
                    <>
                      <Mic className="h-4 w-4" />
                      Почати запис Раунду {currentRound}
                    </>
                  )}
                </button>
                <div className="text-muted text-[11px]">
                  Стиснення 16 kbps (~180 КБ / 90 с) — зберігається у безкоштовному D1 без R2.
                </div>
              </div>
            </section>
          )}

          {step === "pitstop" && (
            <section className="card space-y-4 p-5">
              <div className="flex items-center gap-2">
                <Wrench className="h-4 w-4" style={{ color: "var(--warning-solid)" }} />
                <h3 className="text-base font-bold">60-секундний «Піт-стоп»</h3>
              </div>

              {pitstopLoading ? (
                <div className="text-secondary flex items-center gap-2 text-sm">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Шукаю 1 критичну правку та 2 сильніші зв’язки...
                </div>
              ) : pitstop ? (
                <div className="space-y-3">
                  <div className="badge-danger rounded-xl p-3 text-xs">
                    <div className="font-bold">1 критична правка:</div>
                    <p className="mt-1">{pitstop.grammarFixUk}</p>
                    {pitstop.wrongQuote && (
                      <div className="mt-1 line-through opacity-80">
                        {pitstop.wrongQuote}
                      </div>
                    )}
                    <div className="mt-1 font-bold" style={{ color: "var(--success-text)" }}>
                      ✓ <InteractiveGermanText text={pitstop.rightQuote} />
                    </div>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {pitstop.upgrades.map((u, idx) => (
                      <div key={idx} className="badge-accent rounded-xl p-3 text-xs">
                        <div className="font-bold">{u.phraseDe}</div>
                        <div className="mt-0.5 opacity-85">{u.translationUk}</div>
                        <div className="mt-1 italic opacity-80">
                          «<InteractiveGermanText text={u.exampleDe} />»
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="text-secondary text-xs">
                  Піт-стоп пропущено — переходь до стисненого Раунду 2 для закріплення швидкості!
                </p>
              )}

              <button
                type="button"
                onClick={() => startRound(2)}
                className="btn-primary flex w-full items-center justify-center gap-2 py-3 text-sm"
              >
                Раунд 2 ({durations[1]} с) для нового слухача
                <ArrowRight className="h-4 w-4" />
              </button>
            </section>
          )}

          {step === "summary" && (
            <section className="card space-y-4 p-5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-1.5 text-base font-bold">
                  <TrendingUp className="h-4 w-4" style={{ color: "var(--success-solid)" }} />
                  Динаміка плинності (1 → 2 → 3)
                </h3>
                {checkpointSaved && (
                  <span className="badge-success inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold">
                    <BookmarkCheck className="h-3.5 w-3.5" />
                    У «Машині часу»
                  </span>
                )}
              </div>

              <div className="grid gap-2.5 sm:grid-cols-3">
                {[1, 2, 3].map((rNum) => {
                  const res = roundResults.find((x) => x.round === rNum);
                  return (
                    <div key={rNum} className="card-subtle p-3.5">
                      <div className="text-muted text-xs font-semibold">
                        Раунд {rNum}
                      </div>
                      {res ? (
                        <div className="mt-2 space-y-1 text-xs">
                          <div className="flex justify-between">
                            <span className="text-secondary">Темп (скл/хв):</span>
                            <strong>{res.metrics.speechRateSpm}</strong>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-secondary">MLR (слів/фраза):</span>
                            <strong>{res.metrics.meanLengthRun}</strong>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-secondary">Пауз ≥250 мс:</span>
                            <strong>{res.metrics.pauseCount}</strong>
                          </div>
                        </div>
                      ) : (
                        <div className="text-muted mt-2 text-xs">—</div>
                      )}
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={resetDrill}
                className="btn-secondary w-full py-2.5 text-sm font-semibold"
              >
                Пройти ще одну тему
              </button>
            </section>
          )}
        </div>
      )}

      {subTab === "timemachine" && (
        <div className="space-y-4">
          {storageStats && (
            <section className="card p-4">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 font-semibold">
                  <HardDrive className="h-4 w-4" style={{ color: "var(--accent)" }} />
                  Сховище аудіо: D1 Free (без R2)
                </span>
                <span className="text-secondary font-medium">
                  {usedMb} / {budgetMb} МБ · {storageStats.count} записів
                </span>
              </div>
              <div
                className="mt-2 h-2 w-full overflow-hidden rounded-full"
                style={{ backgroundColor: "var(--bg-subtle)" }}
              >
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${Math.min(100, (storageStats.totalBytes / storageStats.budgetBytes) * 100)}%`,
                    backgroundColor: "var(--accent)",
                  }}
                />
              </div>
            </section>
          )}

          {history.length >= 2 && (
            <section className="card space-y-3 p-4">
              <h3 className="text-sm font-bold">
                Порівняти 2 записи («Тоді vs Сьогодні»)
              </h3>
              <div className="grid gap-2 sm:grid-cols-2">
                <CustomSelect
                  value={compareOlderId}
                  options={history.map((h) => ({
                    value: h.id,
                    label: `${h.session_date} · ${h.topic_title}`,
                    sublabel: `${h.speech_rate_spm} скл/хв`,
                  }))}
                  onChange={setCompareOlderId}
                />
                <CustomSelect
                  value={compareNewerId}
                  options={history.map((h) => ({
                    value: h.id,
                    label: `${h.session_date} · ${h.topic_title}`,
                    sublabel: `${h.speech_rate_spm} скл/хв`,
                  }))}
                  onChange={setCompareNewerId}
                />
              </div>
              <button
                type="button"
                disabled={comparing}
                onClick={() => void runCompare()}
                className="btn-primary px-4 py-2 text-xs"
              >
                {comparing ? "Порівнюю..." : "Порівняти прогрес"}
              </button>

              {comparison && (
                <div className="card-subtle space-y-2.5 p-3.5 text-xs">
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div>
                      <div className="text-muted">Темп (скл/хв)</div>
                      <div
                        className="text-sm font-bold"
                        style={{
                          color:
                            comparison.deltas.speechRateSpm >= 0
                              ? "var(--success-text)"
                              : "var(--danger-text)",
                        }}
                      >
                        {comparison.deltas.speechRateSpm >= 0 ? "+" : ""}
                        {comparison.deltas.speechRateSpm}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted">MLR (слів)</div>
                      <div
                        className="text-sm font-bold"
                        style={{
                          color:
                            comparison.deltas.meanLengthRun >= 0
                              ? "var(--success-text)"
                              : "var(--danger-text)",
                        }}
                      >
                        {comparison.deltas.meanLengthRun >= 0 ? "+" : ""}
                        {comparison.deltas.meanLengthRun}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted">Паузи</div>
                      <div
                        className="text-sm font-bold"
                        style={{
                          color:
                            comparison.deltas.pauseCount <= 0
                              ? "var(--success-text)"
                              : "var(--warning-text)",
                        }}
                      >
                        {comparison.deltas.pauseCount > 0 ? "+" : ""}
                        {comparison.deltas.pauseCount}
                      </div>
                    </div>
                  </div>
                  {comparison.aiComparison && (
                    <div className="space-y-1 border-t pt-2" style={{ borderColor: "var(--border-subtle)" }}>
                      <p className="font-medium">{comparison.aiComparison.summaryUk}</p>
                      <p className="text-secondary">
                        Наступний фокус: {comparison.aiComparison.nextFocusUk}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          <section className="space-y-2.5">
            <h3 className="text-sm font-bold">Збережені чекпоінти</h3>
            {history.length === 0 ? (
              <div className="card text-secondary p-6 text-center text-sm">
                Поки що немає збережених монологів. Пройди тренажер — Раунд 3
                автоматично збережеться сюди для «Машини часу».
              </div>
            ) : (
              history.map((rec) => (
                <div key={rec.id} className="card space-y-2 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-sm font-bold">{rec.topic_title}</div>
                      <div className="text-muted text-xs">
                        {rec.session_date} · Раунд {rec.round_number} ·{" "}
                        {rec.speech_rate_spm} скл/хв · MLR {rec.mean_length_run}
                      </div>
                    </div>
                  </div>
                  {rec.audio_id && <AuthAudioPlayer audioId={rec.audio_id} />}
                  <p className="text-secondary text-xs italic">
                    «{rec.transcript}»
                  </p>
                </div>
              ))
            )}
          </section>
        </div>
      )}
    </div>
  );
}
