import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeftRight,
  Award,
  CheckCircle2,
  Clock,
  GraduationCap,
  Loader2,
  Pause,
  PenTool,
  Play,
  Repeat,
  Shuffle,
  Volume2,
  XCircle,
} from "lucide-react";
import { apiFetch } from "../lib/api";
import { speakGerman } from "../lib/audio";
import { hapticNotify } from "../lib/telegram";
import { MicButton } from "../components/MicButton";
import { CustomSelect } from "../components/CustomSelect";
import { SegmentedTabs } from "../components/SegmentedTabs";
import { InteractiveGermanText } from "../components/InteractiveGermanText";
import type {
  ExamLesenTask,
  ExamPromptTask,
  ExamSimulation,
  GermanNlpMetrics,
  InterleavingItem,
  RegisterFlipResult,
  UserProfile,
  WritingFeedback,
  WritingSubmission,
} from "../../shared/types";
import type { RegisterFlipTask, WritingSprintTask } from "../../shared/stage3-tasks";

interface PracticeC1ViewProps {
  profile: UserProfile;
  onCardAdded: () => void;
}

type PracticeTab = "interleaving" | "register" | "writing" | "exam";

const CATEGORY_LABELS: Record<string, string> = {
  connector: "Конектор",
  kasus: "Відмінок / керування",
  satzklammer: "Satzklammer",
  passiv_ersatz: "Замінник пасиву",
  nominalisierung: "Номіналізація / NVV",
  konjunktiv: "Konjunktiv",
};

function countWordsClient(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function NlpStrip({ metrics }: { metrics: GermanNlpMetrics }) {
  return (
    <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
      <div className="card-subtle px-2.5 py-2 text-center">
        <div className="text-muted text-[10px] uppercase">Слів / речень</div>
        <div className="font-bold">
          {metrics.wordCount} / {metrics.sentenceCount}
        </div>
      </div>
      <div className="card-subtle px-2.5 py-2 text-center">
        <div className="text-muted text-[10px] uppercase">NVV</div>
        <div className="font-bold" style={{ color: "var(--success-text)" }}>
          {metrics.nvvMatches.length}
        </div>
      </div>
      <div className="card-subtle px-2.5 py-2 text-center">
        <div className="text-muted text-[10px] uppercase">Конектори</div>
        <div className="font-bold" style={{ color: "var(--accent-text)" }}>
          {metrics.connectorMatches.length}
        </div>
      </div>
      <div className="card-subtle px-2.5 py-2 text-center">
        <div className="text-muted text-[10px] uppercase">Мод. частки</div>
        <div className="font-bold" style={{ color: "var(--warning-text)" }}>
          {metrics.modalPartikelnMatches.length}
        </div>
      </div>
    </div>
  );
}

export function PracticeC1View({ profile, onCardAdded }: PracticeC1ViewProps) {
  const targetLevel: "B1" | "B2" | "C1" =
    profile.phase === 0 ? "B1" : profile.phase === 1 ? "B2" : "C1";

  const [tab, setTab] = useState<PracticeTab>("interleaving");
  const [error, setError] = useState<string | null>(null);
  const [savedChunks, setSavedChunks] = useState<Record<string, boolean>>({});

  // 1) Interleaving Arena
  const [deck, setDeck] = useState<InterleavingItem[]>([]);
  const [ilStarted, setIlStarted] = useState(false);
  const [ilStats, setIlStats] = useState<{ totalAttempts: number; accuracyPct: number | null }>({
    totalAttempts: 0,
    accuracyPct: null,
  });
  const [ilInput, setIlInput] = useState("");
  const [ilChecking, setIlChecking] = useState(false);
  const [ilTimer, setIlTimer] = useState(12);
  const [ilFeedback, setIlFeedback] = useState<{
    correct: boolean;
    canonicalAnswer: string;
    contrastNoteUk: string;
    requeueAfter: number | null;
  } | null>(null);

  // 2) Register-Flip
  const [rfTasks, setRfTasks] = useState<RegisterFlipTask[]>([]);
  const [rfTaskId, setRfTaskId] = useState("");
  const [rfInformal, setRfInformal] = useState("");
  const [rfFormal, setRfFormal] = useState("");
  const [rfLoading, setRfLoading] = useState(false);
  const [rfResult, setRfResult] = useState<RegisterFlipResult | null>(null);

  // 3) Writing Sprints
  const [wsTasks, setWsTasks] = useState<WritingSprintTask[]>([]);
  const [wsTaskId, setWsTaskId] = useState("");
  const [wsText, setWsText] = useState("");
  const [wsLoading, setWsLoading] = useState(false);
  const [wsSubmission, setWsSubmission] = useState<WritingSubmission | null>(null);

  // 4) Exam Simulator
  const [examType, setExamType] = useState<"goethe" | "telc">("goethe");
  const [examModule, setExamModule] = useState<"lesen" | "schreiben" | "sprechen">("lesen");
  const [lesenTasks, setLesenTasks] = useState<ExamLesenTask[]>([]);
  const [promptTasks, setPromptTasks] = useState<ExamPromptTask[]>([]);
  const [examHistory, setExamHistory] = useState<ExamSimulation[]>([]);
  const [readyForRealExam, setReadyForRealExam] = useState(false);
  const [gapAnswers, setGapAnswers] = useState<Record<string, number>>({});
  const [examText, setExamText] = useState("");
  const [examRunning, setExamRunning] = useState(false);
  const [examSim, setExamSim] = useState<ExamSimulation | null>(null);
  const [examGapResults, setExamGapResults] = useState<
    { gapNumber: number; correct: boolean; correctWord: string; explanationUk: string }[] | null
  >(null);

  const loadInterleaving = useCallback(async () => {
    try {
      const res = await apiFetch<{
        deck: InterleavingItem[];
        stats: { totalAttempts: number; accuracyPct: number | null };
      }>("/api/interleaving/deck");
      setDeck(res.deck);
      setIlStats(res.stats);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Помилка завантаження арени.");
    }
  }, []);

  const loadRegisterFlip = useCallback(async () => {
    try {
      const res = await apiFetch<{ tasks: RegisterFlipTask[] }>(
        "/api/register-flip/tasks"
      );
      setRfTasks(res.tasks);
      if (res.tasks.length > 0) setRfTaskId((p) => p || res.tasks[0].id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Помилка завантаження Register-Flip.");
    }
  }, []);

  const loadWriting = useCallback(async () => {
    try {
      const res = await apiFetch<{ tasks: WritingSprintTask[] }>("/api/writing/tasks");
      setWsTasks(res.tasks);
      if (res.tasks.length > 0) {
        const pref =
          res.tasks.find((t) => t.phase === profile.phase) ?? res.tasks[0];
        setWsTaskId((prev) =>
          res.tasks.some((t) => t.id === prev) ? prev : pref.id
        );
      } else {
        setWsTaskId("");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Помилка завантаження завдань письма.");
    }
  }, [profile.phase]);

  const loadExam = useCallback(async () => {
    try {
      const res = await apiFetch<{
        lesenTasks: ExamLesenTask[];
        promptTasks: ExamPromptTask[];
        history: ExamSimulation[];
        readyForRealExam: boolean;
      }>("/api/exam/tasks");
      setLesenTasks(res.lesenTasks);
      setPromptTasks(res.promptTasks);
      setExamHistory(res.history);
      setReadyForRealExam(res.readyForRealExam);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Помилка завантаження симулятора.");
    }
  }, []);

  useEffect(() => {
    if (tab !== "interleaving") {
      setIlStarted(false);
    }
    if (tab === "interleaving") void loadInterleaving();
    if (tab === "register") void loadRegisterFlip();
    if (tab === "writing") void loadWriting();
    if (tab === "exam") void loadExam();
  }, [tab, profile.phase, loadInterleaving, loadRegisterFlip, loadWriting, loadExam]);

  // Countdown for Interleaving Arena — starts ONLY after user clicks "Старт"
  const currentIl = deck[0] ?? null;
  const currentIlId = currentIl?.id ?? null;
  useEffect(() => {
    if (tab !== "interleaving" || !ilStarted || !currentIlId || ilFeedback) return;
    setIlTimer(12);
    const id = setInterval(() => {
      setIlTimer((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(id);
  }, [tab, ilStarted, currentIlId, ilFeedback]);

  const saveChunkToFsrs = async (chunk: {
    phraseDe: string;
    articleOrPattern?: string;
    translationUk: string;
    contextSentence: string;
    register?: "standard" | "umgangssprache" | "bildungssprache";
  }) => {
    const key = chunk.phraseDe;
    try {
      await apiFetch("/api/fsrs/cards", {
        method: "POST",
        body: JSON.stringify({
          phrase_de: chunk.phraseDe,
          article_or_pattern: chunk.articleOrPattern ?? "",
          translation_uk: chunk.translationUk,
          context_sentence: chunk.contextSentence,
          register: chunk.register ?? "standard",
        }),
      });
      setSavedChunks((prev) => ({ ...prev, [key]: true }));
      hapticNotify("success");
      onCardAdded();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не вдалося зберегти в FSRS.");
    }
  };

  const submitInterleaving = async () => {
    if (!currentIl || !ilInput.trim() || ilChecking) return;
    setIlChecking(true);
    setError(null);
    try {
      const res = await apiFetch<{
        correct: boolean;
        canonicalAnswer: string;
        contrastNoteUk: string;
        requeueAfter: number | null;
      }>("/api/interleaving/answer", {
        method: "POST",
        body: JSON.stringify({ itemId: currentIl.id, answerText: ilInput.trim() }),
      });
      setIlFeedback(res);
      hapticNotify(res.correct ? "success" : "warning");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Помилка перевірки.");
    } finally {
      setIlChecking(false);
    }
  };

  const nextInterleaving = () => {
    if (!currentIl || !ilFeedback) return;
    setDeck((prev) => {
      const rest = prev.slice(1);
      if (ilFeedback.requeueAfter && rest.length >= 1) {
        const insertAt = Math.min(rest.length, ilFeedback.requeueAfter);
        return [...rest.slice(0, insertAt), currentIl, ...rest.slice(insertAt)];
      }
      return rest;
    });
    setIlInput("");
    setIlFeedback(null);
  };

  const evaluateRegisterFlip = async () => {
    if (!rfTaskId || !rfInformal.trim() || !rfFormal.trim()) return;
    setRfLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ result: RegisterFlipResult }>(
        "/api/register-flip/evaluate",
        {
          method: "POST",
          body: JSON.stringify({
            taskId: rfTaskId,
            informalText: rfInformal,
            formalText: rfFormal,
          }),
        }
      );
      setRfResult(res.result);
      hapticNotify("success");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Помилка аналізу регістрів.");
    } finally {
      setRfLoading(false);
    }
  };

  const submitWriting = async () => {
    if (!wsTaskId || !wsText.trim()) return;
    setWsLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ submission: WritingSubmission }>(
        "/api/writing/submit",
        {
          method: "POST",
          body: JSON.stringify({ taskId: wsTaskId, text: wsText }),
        }
      );
      setWsSubmission(res.submission);
      hapticNotify("success");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Помилка перевірки письма.");
    } finally {
      setWsLoading(false);
    }
  };

  const runExamSim = async () => {
    setExamRunning(true);
    setError(null);
    setExamSim(null);
    setExamGapResults(null);
    try {
      if (examModule === "lesen") {
        const task = lesenTasks.find((t) => t.examType === examType) ?? lesenTasks[0];
        if (!task) return;
        const res = await apiFetch<{
          simulation: ExamSimulation;
          gapResults: {
            gapNumber: number;
            correct: boolean;
            correctWord: string;
            explanationUk: string;
          }[];
        }>("/api/exam/simulate", {
          method: "POST",
          body: JSON.stringify({
            module: "lesen",
            taskId: task.id,
            answers: gapAnswers,
          }),
        });
        setExamSim(res.simulation);
        setExamGapResults(res.gapResults);
      } else {
        const task = promptTasks.find(
          (t) => t.examType === examType && t.module === examModule
        );
        if (!task || !examText.trim()) return;
        const res = await apiFetch<{ simulation: ExamSimulation }>(
          "/api/exam/simulate",
          {
            method: "POST",
            body: JSON.stringify({
              module: examModule,
              taskId: task.id,
              text: examText,
            }),
          }
        );
        setExamSim(res.simulation);
      }
      hapticNotify("success");
      void loadExam();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Помилка симуляції.");
    } finally {
      setExamRunning(false);
    }
  };

  const activeRfTask = rfTasks.find((t) => t.id === rfTaskId) ?? rfTasks[0];
  const activeWsTask = wsTasks.find((t) => t.id === wsTaskId) ?? wsTasks[0];
  const wsWordCount = countWordsClient(wsText);

  const activeLesenTask =
    lesenTasks.find((t) => t.examType === examType) ?? lesenTasks[0];
  const activePromptTask = promptTasks.find(
    (t) => t.examType === examType && t.module === examModule
  );

  return (
    <div className="space-y-4">
      <SegmentedTabs
        value={tab}
        onChange={setTab}
        options={[
          { value: "interleaving", label: "Інтерлівінг", icon: <Shuffle className="h-3.5 w-3.5" /> },
          { value: "register", label: "Register-Flip", icon: <ArrowLeftRight className="h-3.5 w-3.5" /> },
          { value: "writing", label: "Письмо", icon: <PenTool className="h-3.5 w-3.5" /> },
          { value: "exam", label: `Іспит ${targetLevel}`, icon: <GraduationCap className="h-3.5 w-3.5" /> },
        ]}
      />

      {error && (
        <div className="badge-danger rounded-xl px-3.5 py-2.5 text-xs font-medium">
          {error}
        </div>
      )}

      {/* TAB 1: INTERLEAVING ARENA */}
      {tab === "interleaving" && (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="text-secondary">
              Перемішані структури (без блокування) · у черзі: <strong>{deck.length}</strong>
            </span>
            <span className="text-secondary">
              Точність:{" "}
              <strong style={{ color: "var(--success-text)" }}>
                {ilStats.accuracyPct !== null ? `${ilStats.accuracyPct}%` : "—"}
              </strong>
            </span>
          </div>

          {!currentIl ? (
            <div className="card space-y-3 p-8 text-center">
              <CheckCircle2 className="mx-auto h-9 w-9" style={{ color: "var(--success-solid)" }} />
              <div className="text-base font-bold">Арену пройдено!</div>
              <button
                type="button"
                onClick={() => {
                  setIlStarted(false);
                  void loadInterleaving();
                }}
                className="btn-primary px-4 py-2 text-xs"
              >
                <Repeat className="mr-1 inline h-3.5 w-3.5" />
                Запустити знову
              </button>
            </div>
          ) : !ilStarted ? (
            <div className="card space-y-4 p-6 text-center sm:p-8">
              <div
                className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl"
                style={{
                  backgroundColor: "var(--accent-soft)",
                  color: "var(--accent-text)",
                }}
              >
                <Shuffle className="h-6 w-6" />
              </div>
              <div className="space-y-1.5">
                <h2 className="text-lg font-bold">
                  Інтерлівінг-арена ({targetLevel})
                </h2>
                <p className="text-secondary mx-auto max-w-md text-xs leading-relaxed">
                  Перемішані завдання з граматики й порядку слів твого рівня. На
                  кожну картку — <strong>12 секунд</strong> (таймер стартує лише
                  після натискання кнопки нижче). При помилці картка повертається
                  через 3 ходи.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
                <span className="badge-accent rounded-full px-3 py-1 font-semibold">
                  У черзі: {deck.length}
                </span>
                <span className="card-subtle rounded-full px-3 py-1 font-semibold">
                  Точність:{" "}
                  {ilStats.accuracyPct !== null ? `${ilStats.accuracyPct}%` : "—"}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIlTimer(12);
                  setIlStarted(true);
                }}
                className="btn-primary mx-auto inline-flex items-center gap-2 px-6 py-2.5 text-sm font-bold"
              >
                <Play className="h-4 w-4" />
                Старт
              </button>
            </div>
          ) : (
            <div className="card space-y-4 p-5">
              <div className="flex items-center justify-between gap-2">
                <span className="badge-accent rounded-full px-3 py-1 text-xs font-semibold">
                  {CATEGORY_LABELS[currentIl.category] ?? currentIl.category}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setIlStarted(false)}
                    className="btn-secondary inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold"
                    title="Поставити на паузу"
                  >
                    <Pause className="h-3 w-3" />
                    Пауза
                  </button>
                  <span
                    className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold tabular-nums"
                    style={{
                      backgroundColor:
                        ilTimer <= 3 ? "var(--danger-bg)" : "var(--bg-subtle)",
                      color: ilTimer <= 3 ? "var(--danger-text)" : "var(--text-primary)",
                    }}
                  >
                    <Clock className="h-3.5 w-3.5" />
                    {ilTimer} с
                  </span>
                </div>
              </div>

              <div>
                <div className="text-sm font-bold">{currentIl.prompt_uk}</div>
                <div className="card-subtle mt-2.5 p-3.5 text-sm font-medium">
                  {currentIl.source_sentence_de}
                </div>
                <div className="text-muted mt-1.5 text-xs">
                  Ціль: <strong>{currentIl.target_structure}</strong>
                </div>
              </div>

              {!ilFeedback ? (
                <div className="flex items-center gap-2">
                  <MicButton
                    compact
                    onError={setError}
                    onTranscript={(text) => setIlInput(text)}
                  />
                  <input
                    value={ilInput}
                    onChange={(e) => setIlInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void submitInterleaving();
                    }}
                    placeholder="Надиктуй або введи трансформацію..."
                    className="input-field flex-1 px-3.5 py-2.5 text-sm"
                  />
                  <button
                    type="button"
                    disabled={ilChecking || !ilInput.trim()}
                    onClick={() => void submitInterleaving()}
                    className="btn-primary px-4 py-2.5 text-xs"
                  >
                    {ilChecking ? <Loader2 className="h-4 w-4 animate-spin" /> : "ОК"}
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  <div
                    className={`${
                      ilFeedback.correct ? "badge-success" : "badge-danger"
                    } rounded-xl p-3.5 text-xs`}
                  >
                    <div className="flex items-center gap-1.5 text-sm font-bold">
                      {ilFeedback.correct ? (
                        <CheckCircle2 className="h-4 w-4" />
                      ) : (
                        <XCircle className="h-4 w-4" />
                      )}
                      {ilFeedback.correct
                        ? "Вірно!"
                        : "Повернемо через 3 картки для закріплення"}
                    </div>
                    <p className="mt-1.5">{ilFeedback.contrastNoteUk}</p>
                    <div className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-white/60 px-2.5 py-1.5 font-semibold dark:bg-black/20">
                      <span>{ilFeedback.canonicalAnswer}</span>
                      <button
                        type="button"
                        onClick={() =>
                          void speakGerman(ilFeedback.canonicalAnswer, {
                            voice: profile.tts_voice,
                            rate: profile.speech_rate,
                          })
                        }
                      >
                        <Volume2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={nextInterleaving}
                    className="btn-primary w-full py-2.5 text-sm"
                  >
                    Наступна картка
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: REGISTER-FLIP */}
      {tab === "register" && (
        <div className="space-y-4">
          {rfTasks.length > 0 && (
            <section className="card space-y-3 p-4 sm:p-5">
              <CustomSelect
                value={rfTaskId}
                options={rfTasks.map((t) => ({
                  value: t.id,
                  label: t.titleUk,
                  sublabel: `Фаза ${t.phase}`,
                }))}
                onChange={(val) => {
                  setRfTaskId(val);
                  setRfResult(null);
                }}
              />
              {activeRfTask && (
                <p className="card-subtle text-secondary p-3 text-xs leading-relaxed">
                  {activeRfTask.situationUk}
                </p>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold" style={{ color: "var(--accent-text)" }}>
                      1. Колезі (Umgangssprache)
                    </label>
                    <MicButton
                      compact
                      onError={setError}
                      onTranscript={(t) => setRfInformal((p) => (p ? `${p} ${t}` : t))}
                    />
                  </div>
                  <textarea
                    rows={4}
                    value={rfInformal}
                    onChange={(e) => setRfInformal(e.target.value)}
                    placeholder={activeRfTask?.informalHintUk}
                    className="input-field w-full p-3 text-sm"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold" style={{ color: "var(--success-text)" }}>
                      2. Офіційно (Bildungssprache)
                    </label>
                    <MicButton
                      compact
                      onError={setError}
                      onTranscript={(t) => setRfFormal((p) => (p ? `${p} ${t}` : t))}
                    />
                  </div>
                  <textarea
                    rows={4}
                    value={rfFormal}
                    onChange={(e) => setRfFormal(e.target.value)}
                    placeholder={activeRfTask?.formalHintUk}
                    className="input-field w-full p-3 text-sm"
                  />
                </div>
              </div>

              <button
                type="button"
                disabled={rfLoading || !rfInformal.trim() || !rfFormal.trim()}
                onClick={() => void evaluateRegisterFlip()}
                className="btn-primary px-5 py-2.5 text-sm"
              >
                {rfLoading ? "Перевіряю чистоту регістрів..." : "Оцінити обидва регістри"}
              </button>
            </section>
          )}

          {rfResult && (
            <section className="card space-y-3.5 p-4 sm:p-5">
              <div className="grid grid-cols-2 gap-3 text-center">
                <div className="badge-accent rounded-xl p-3">
                  <div className="text-[11px] font-semibold">Umgangssprache</div>
                  <div className="text-2xl font-extrabold">{rfResult.informalScore}%</div>
                </div>
                <div className="badge-success rounded-xl p-3">
                  <div className="text-[11px] font-semibold">Bildungssprache</div>
                  <div className="text-2xl font-extrabold">{rfResult.formalScore}%</div>
                </div>
              </div>

              <p className="text-secondary text-xs">
                <strong>Розмовний:</strong> {rfResult.informalFeedbackUk}
              </p>
              <p className="text-secondary text-xs">
                <strong>Офіційний:</strong> {rfResult.formalFeedbackUk}
              </p>

              {rfResult.violationsUk.length > 0 && (
                <div className="badge-warning rounded-xl p-3 text-xs">
                  <div className="font-bold">Порушення регістру:</div>
                  <ul className="mt-1 list-inside list-disc">
                    {rfResult.violationsUk.map((v, i) => (
                      <li key={i}>{v}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="grid gap-2 sm:grid-cols-2">
                <div className="card-subtle p-3 text-xs">
                  <div className="mb-1 flex justify-between font-bold">
                    <span>Еталон колезі</span>
                    <button
                      type="button"
                      onClick={() => void speakGerman(rfResult.idealInformalDe, { voice: profile.tts_voice, rate: profile.speech_rate })}
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <p><InteractiveGermanText text={rfResult.idealInformalDe} /></p>
                </div>
                <div className="card-subtle p-3 text-xs">
                  <div className="mb-1 flex justify-between font-bold">
                    <span>Еталон офіційний</span>
                    <button
                      type="button"
                      onClick={() => void speakGerman(rfResult.idealFormalDe, { voice: profile.tts_voice, rate: profile.speech_rate })}
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <p><InteractiveGermanText text={rfResult.idealFormalDe} /></p>
                </div>
              </div>

              {rfResult.chunks.length > 0 && (
                <div className="space-y-1.5">
                  {rfResult.chunks.map((ch, idx) => (
                    <div key={idx} className="card-subtle flex items-center justify-between gap-2 px-3 py-2 text-xs">
                      <div>
                        <strong>{ch.phraseDe}</strong> — {ch.translationUk}
                      </div>
                      <button
                        type="button"
                        disabled={Boolean(savedChunks[ch.phraseDe])}
                        onClick={() => void saveChunkToFsrs(ch)}
                        className={savedChunks[ch.phraseDe] ? "badge-success rounded-lg px-2.5 py-1 text-xs font-semibold" : "btn-primary px-2.5 py-1 text-xs"}
                      >
                        {savedChunks[ch.phraseDe] ? "У картках ✓" : "+ У картки"}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* TAB 3: WRITING SPRINTS */}
      {tab === "writing" && activeWsTask && (
        <div className="space-y-4">
          <section className="card space-y-3 p-4 sm:p-5">
            <CustomSelect
              value={wsTaskId}
              options={wsTasks.map((t) => ({
                value: t.id,
                label: t.titleUk,
                sublabel: `Ціль ~${t.targetWords} слів · ${t.recommendedMin} хв`,
              }))}
              onChange={(val) => {
                setWsTaskId(val);
                setWsSubmission(null);
              }}
            />

            <div className="card-subtle space-y-1 p-3.5 text-xs">
              <div className="font-bold">{activeWsTask.promptDe}</div>
              <div className="text-secondary">{activeWsTask.promptUk}</div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span
                className={`rounded-full px-3 py-1 font-bold ${
                  wsWordCount < activeWsTask.knockoutMinWords
                    ? "badge-danger"
                    : wsWordCount >= activeWsTask.targetWords * 0.85
                    ? "badge-success"
                    : "badge-warning"
                }`}
              >
                {wsWordCount} / {activeWsTask.targetWords} слів (нокаут &lt;
                {activeWsTask.knockoutMinWords})
              </span>
            </div>

            <textarea
              rows={9}
              value={wsText}
              onChange={(e) => setWsText(e.target.value)}
              placeholder="Пиши текст німецькою з повним закриттям rechte Satzklammer..."
              className="input-field w-full p-3.5 text-sm leading-relaxed"
            />

            <button
              type="button"
              disabled={wsLoading || wsText.trim().length < 15}
              onClick={() => void submitWriting()}
              className="btn-primary px-5 py-2.5 text-sm"
            >
              {wsLoading ? "Аналізую синтаксис і регістр..." : "Перевірити текст"}
            </button>
          </section>

          {wsSubmission && (
            <section className="card space-y-3.5 p-4 sm:p-5">
              {(() => {
                const fb = wsSubmission.feedback as WritingFeedback;
                return (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-base font-bold">
                        Dual-Mode Syntax Feedback
                      </h3>
                      <span
                        className={`rounded-full px-3 py-1 text-xs font-bold ${
                          fb.knockoutTriggered
                            ? "badge-danger"
                            : fb.scorePct >= 72
                            ? "badge-success"
                            : "badge-warning"
                        }`}
                      >
                        {fb.knockoutTriggered ? "Нокаут (< мін. обсягу)" : `${fb.scorePct}%`}
                      </span>
                    </div>

                    <NlpStrip metrics={wsSubmission.nlp_metrics} />

                    <div className="space-y-2 text-xs">
                      <div className="card-subtle p-3">
                        <strong>rechte Satzklammer:</strong> {fb.satzklammerCheckUk}
                      </div>
                      <div className="card-subtle p-3">
                        <strong>Регістр та NVV:</strong> {fb.registerCheckUk}
                      </div>
                    </div>

                    {fb.corrections?.length > 0 && (
                      <div className="space-y-1.5">
                        {fb.corrections.map((corr, idx) => (
                          <div key={idx} className="badge-danger rounded-xl p-2.5 text-xs">
                            <div className="line-through opacity-80">{corr.wrong}</div>
                            <div className="font-bold" style={{ color: "var(--success-text)" }}>
                              ✓ {corr.right}
                            </div>
                            <div className="mt-0.5 opacity-85">{corr.reasonUk}</div>
                          </div>
                        ))}
                      </div>
                    )}

                    {fb.upgrades?.length > 0 && (
                      <div className="space-y-1.5">
                        {fb.upgrades.map((up, idx) => (
                          <div
                            key={idx}
                            className="card-subtle flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                          >
                            <div>
                              <strong>{up.phraseDe}</strong> — {up.translationUk}
                              <div className="text-secondary italic">«{up.improved}»</div>
                            </div>
                            <button
                              type="button"
                              disabled={Boolean(savedChunks[up.phraseDe])}
                              onClick={() =>
                                void saveChunkToFsrs({
                                  phraseDe: up.phraseDe,
                                  translationUk: up.translationUk,
                                  contextSentence: up.contextSentence,
                                  register: "bildungssprache",
                                })
                              }
                              className={
                                savedChunks[up.phraseDe]
                                  ? "badge-success rounded-lg px-2.5 py-1 text-xs font-semibold"
                                  : "btn-primary px-2.5 py-1 text-xs"
                              }
                            >
                              {savedChunks[up.phraseDe] ? "У картках ✓" : "+ У картки"}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                );
              })()}
            </section>
          )}
        </div>
      )}

      {/* TAB 4: GOETHE C1 (2024) / TELC C1 MICRO-SIMULATOR */}
      {tab === "exam" && (
        <div className="space-y-4">
          {readyForRealExam && (
            <div className="badge-success flex items-center gap-2 rounded-2xl p-4 text-sm font-bold">
              <Award className="h-5 w-5" />
              3 поспіль симуляції ≥72% — можна реєструватися на офіційний іспит {targetLevel}!
            </div>
          )}

          <section className="card space-y-3.5 p-4 sm:p-5">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setExamType("goethe");
                  setExamSim(null);
                  setExamGapResults(null);
                  setGapAnswers({});
                }}
                className={`rounded-full px-3.5 py-1.5 text-xs font-bold ${
                  examType === "goethe" ? "badge-accent" : "badge-neutral"
                }`}
              >
                {targetLevel === "C1" ? "Goethe C1 (2024)" : `Goethe ${targetLevel}`}
              </button>
              <button
                type="button"
                onClick={() => {
                  setExamType("telc");
                  setExamSim(null);
                  setExamGapResults(null);
                  setGapAnswers({});
                }}
                className={`rounded-full px-3.5 py-1.5 text-xs font-bold ${
                  examType === "telc" ? "badge-accent" : "badge-neutral"
                }`}
              >
                {`telc Deutsch ${targetLevel}`}
              </button>
            </div>

            <SegmentedTabs
              value={examModule}
              onChange={(m) => {
                setExamModule(m);
                setExamSim(null);
                setExamGapResults(null);
              }}
              options={[
                { value: "lesen", label: examType === "goethe" ? "Lesen T1" : "Sprachbausteine" },
                { value: "schreiben", label: "Schreiben" },
                { value: "sprechen", label: "Sprechen" },
              ]}
            />

            {examModule === "lesen" && activeLesenTask && (
              <div className="space-y-3">
                <div className="text-sm font-bold">{activeLesenTask.title}</div>
                <p className="card-subtle p-3.5 text-sm leading-relaxed">
                  <InteractiveGermanText
                    text={activeLesenTask.textWithGaps}
                    disabled={!examGapResults}
                  />
                </p>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {activeLesenTask.gaps.map((g) => (
                    <div key={g.gapNumber} className="card-subtle space-y-2 p-3">
                      <div className="text-xs font-bold">Пропуск ({g.gapNumber})</div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {g.options.map((opt, idx) => {
                          const picked = gapAnswers[String(g.gapNumber)] === idx;
                          return (
                            <button
                              key={idx}
                              type="button"
                              onClick={() =>
                                setGapAnswers((prev) => ({
                                  ...prev,
                                  [String(g.gapNumber)]: idx,
                                }))
                              }
                              className={`${
                                picked ? "badge-accent" : "btn-secondary"
                              } rounded-lg px-2 py-1.5 text-xs font-medium`}
                            >
                              {opt}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={examRunning}
                  onClick={() => void runExamSim()}
                  className="btn-primary px-5 py-2.5 text-sm"
                >
                  {examRunning ? "Перевіряю..." : "Оцінити тест"}
                </button>

                {examGapResults && (
                  <div className="space-y-1.5">
                    {examGapResults.map((r) => (
                      <div
                        key={r.gapNumber}
                        className={`${
                          r.correct ? "badge-success" : "badge-danger"
                        } rounded-lg px-3 py-2 text-xs`}
                      >
                        <strong>({r.gapNumber}) {r.correctWord}:</strong> {r.explanationUk}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {examModule !== "lesen" && activePromptTask && (
              <div className="space-y-3">
                <div className="text-sm font-bold">{activePromptTask.title}</div>
                <div className="card-subtle space-y-1.5 p-3.5 text-xs">
                  <div className="font-semibold">{activePromptTask.promptDe}</div>
                  <div className="text-secondary">{activePromptTask.promptUk}</div>
                  <ul className="list-inside list-disc pt-1 opacity-85">
                    {activePromptTask.cuesDe.map((c, i) => (
                      <li key={i}>{c}</li>
                    ))}
                  </ul>
                </div>

                {examModule === "sprechen" && (
                  <div className="flex items-center gap-2">
                    <MicButton
                      label="Надиктувати Vortrag"
                      onError={setError}
                      onTranscript={(t) => setExamText((p) => (p ? `${p} ${t}` : t))}
                    />
                  </div>
                )}

                <textarea
                  rows={8}
                  value={examText}
                  onChange={(e) => setExamText(e.target.value)}
                  placeholder="Введи або надиктуй відповідь німецькою..."
                  className="input-field w-full p-3.5 text-sm leading-relaxed"
                />

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-muted text-xs">
                    Слів: {countWordsClient(examText)} (ціль ~{activePromptTask.targetWords})
                  </span>
                  <button
                    type="button"
                    disabled={examRunning || examText.trim().length < 20}
                    onClick={() => void runExamSim()}
                    className="btn-primary px-5 py-2.5 text-sm"
                  >
                    {examRunning
                      ? "Працює подвійний екзаменатор..."
                      : "Запустити подвійне оцінювання"}
                  </button>
                </div>
              </div>
            )}
          </section>

          {examSim && (
            <section className="card space-y-3.5 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-muted text-[11px] font-semibold uppercase">
                    Довірчий інтервал готовності (буфер ≥72%)
                  </div>
                  <div className="text-2xl font-extrabold">
                    {examSim.score_low}–{examSim.score_high} / 100
                  </div>
                </div>
                <span
                  className={`rounded-full px-3 py-1 text-xs font-bold ${
                    examSim.ready_buffer_met
                      ? "badge-success"
                      : examSim.score_high >= 60
                      ? "badge-warning"
                      : "badge-danger"
                  }`}
                >
                  {examSim.ready_buffer_met
                    ? "Запас безпеки ✓"
                    : examSim.score_high >= 60
                    ? "Прикордонна зона"
                    : "Нижче порогу 60%"}
                </span>
              </div>

              {examSim.module !== "lesen" && <NlpStrip metrics={examSim.nlp_metrics} />}

              <div className="grid gap-2.5 sm:grid-cols-2">
                {[examSim.judge1, examSim.judge2, ...(examSim.judge3 ? [examSim.judge3] : [])].map(
                  (j, idx) => (
                    <div key={idx} className="card-subtle space-y-1.5 p-3 text-xs">
                      <div className="flex justify-between font-bold">
                        <span>
                          {j.role === "strict_structural"
                            ? "Суддя 1 (Структура)"
                            : j.role === "pragmatic_communicative"
                            ? "Суддя 2 (Комунікація)"
                            : j.role === "arbitrator"
                            ? "Арбітр (3-й суддя)"
                            : "Детермінований бал"}
                        </span>
                        <span>{j.totalPct}%</span>
                      </div>
                      <p className="text-secondary">{j.summaryUk}</p>
                    </div>
                  )
                )}
              </div>
            </section>
          )}

          {examHistory.length > 0 && (
            <section className="card space-y-2 p-4">
              <h3 className="text-xs font-bold uppercase text-slate-500">
                Історія симуляцій
              </h3>
              {examHistory.slice(0, 6).map((h) => (
                <div
                  key={h.id}
                  className="card-subtle flex items-center justify-between px-3 py-2 text-xs"
                >
                  <span className="font-medium">{h.task_title}</span>
                  <span
                    className="font-bold"
                    style={{
                      color: h.ready_buffer_met
                        ? "var(--success-text)"
                        : "var(--warning-text)",
                    }}
                  >
                    {h.score_low}–{h.score_high}%
                  </span>
                </div>
              ))}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
