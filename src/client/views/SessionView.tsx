import { useState } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Lightbulb,
  Loader2,
  Send,
  Sparkles,
  Volume2,
  Wrench,
} from "lucide-react";
import { apiFetch } from "../lib/api";
import { speakGerman } from "../lib/audio";
import { hapticNotify } from "../lib/telegram";
import { MicButton } from "../components/MicButton";
import {
  PHASE_META,
  type Scenario,
  type SelfRepairItem,
  type StudySession,
  type TranscriptTurn,
  type UpgradeItem,
  type UserProfile,
} from "../../shared/types";

interface SessionViewProps {
  session: StudySession;
  scenario: Scenario | null;
  profile: UserProfile;
  onSessionUpdate: (session: StudySession) => void;
  onBack: () => void;
}

type SessionTab = "dialogue" | "repair" | "upgrade";

export function SessionView({
  session,
  scenario,
  profile,
  onSessionUpdate,
  onBack,
}: SessionViewProps) {
  const [tab, setTab] = useState<SessionTab>(
    session.review_items.length > 0 && !session.repair_done
      ? "repair"
      : session.dialogue_done && session.upgrades.length > 0
      ? "upgrade"
      : "dialogue"
  );
  const [inputText, setInputText] = useState("");
  const [sending, setSending] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showHints, setShowHints] = useState(profile.show_hints);
  const [blurAiText, setBlurAiText] = useState(false);

  // Repair state
  const [repairAttempts, setRepairAttempts] = useState<Record<string, string>>({});
  const [checkingRepairId, setCheckingRepairId] = useState<string | null>(null);
  const [savingKey, setSavingKey] = useState<string | null>(null);

  const userTurnCount = session.transcript.filter((t) => t.role === "user").length;
  const lastAssistantTurn = [...session.transcript]
    .reverse()
    .find((t) => t.role === "assistant");
  const currentHints =
    lastAssistantTurn?.hints && lastAssistantTurn.hints.length > 0
      ? lastAssistantTurn.hints
      : scenario?.hints ?? [];

  const sendTurn = async (textToSend?: string) => {
    const text = (textToSend ?? inputText).trim();
    if (!text || sending) return;
    setError(null);
    setSending(true);

    try {
      const res = await apiFetch<{
        userTurn: TranscriptTurn;
        assistantTurn: TranscriptTurn;
        transcript: TranscriptTurn[];
      }>(`/api/sessions/${session.id}/turn`, {
        method: "POST",
        body: JSON.stringify({ userText: text }),
      });

      setInputText("");
      onSessionUpdate({
        ...session,
        priming_done: true,
        transcript: res.transcript,
      });

      // Auto-speak AI response for natural audio-first flow
      void speakGerman(res.assistantTurn.text, {
        voice: profile.tts_voice,
        rate: profile.speech_rate,
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Не вдалося надіслати репліку."
      );
    } finally {
      setSending(false);
    }
  };

  const runAnalysis = async () => {
    if (analyzing) return;
    setError(null);
    setAnalyzing(true);
    try {
      const res = await apiFetch<{ session: StudySession }>(
        `/api/sessions/${session.id}/analyze`,
        { method: "POST" }
      );
      onSessionUpdate(res.session);
      hapticNotify("success");
      setTab(res.session.review_items.length > 0 ? "repair" : "upgrade");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Помилка аналізу діалогу."
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const submitRepair = async (item: SelfRepairItem) => {
    const attempt = (repairAttempts[item.id] ?? "").trim();
    if (!attempt || checkingRepairId) return;
    setError(null);
    setCheckingRepairId(item.id);
    try {
      const res = await apiFetch<{ item: SelfRepairItem; allRepaired: boolean }>(
        `/api/sessions/${session.id}/repair/${item.id}`,
        {
          method: "POST",
          body: JSON.stringify({ attemptText: attempt }),
        }
      );

      const nextItems = session.review_items.map((r) =>
        r.id === item.id ? res.item : r
      );
      onSessionUpdate({
        ...session,
        review_items: nextItems,
        repair_done: res.allRepaired || session.repair_done,
      });
      if (res.item.repaired) {
        hapticNotify("success");
        void speakGerman(res.item.targetRight, {
          voice: profile.tts_voice,
          rate: profile.speech_rate,
        });
      } else {
        hapticNotify("warning");
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Не вдалося перевірити відповідь."
      );
    } finally {
      setCheckingRepairId(null);
    }
  };

  const saveUpgradeChunk = async (upgradeId: string, chunkIndex: number) => {
    const key = `${upgradeId}:${chunkIndex}`;
    setSavingKey(key);
    setError(null);
    try {
      const res = await apiFetch<{
        cardId: string;
        upgrades: UpgradeItem[];
      }>(`/api/sessions/${session.id}/upgrade-save`, {
        method: "POST",
        body: JSON.stringify({ upgradeId, chunkIndex }),
      });
      hapticNotify("success");
      onSessionUpdate({
        ...session,
        upgrades: res.upgrades,
        upgrade_done: true,
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Не вдалося зберегти чанк у FSRS."
      );
    } finally {
      setSavingKey(null);
    }
  };

  const markSessionCompleted = async () => {
    try {
      const res = await apiFetch<{ session: StudySession }>(
        `/api/sessions/${session.id}/blocks`,
        {
          method: "PATCH",
          body: JSON.stringify({ complete: true }),
        }
      );
      hapticNotify("success");
      onSessionUpdate(res.session);
      onBack();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Помилка завершення сесії."
      );
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="btn-secondary flex items-center gap-1.5 px-3 py-1.5 text-xs"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Назад
        </button>
        <div className="text-right">
          <div className="text-xs font-semibold">
            {scenario?.title ?? "Сесія діалогу"}
          </div>
          <div className="text-muted text-[11px]">
            {scenario?.ai_role} · {PHASE_META[session.phase].badge}
          </div>
        </div>
      </div>

      {/* Step Tabs */}
      <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-900/70 p-1">
        <button
          type="button"
          onClick={() => setTab("dialogue")}
          className={`rounded-lg py-2 text-xs font-semibold transition ${
            tab === "dialogue"
              ? "bg-sky-500/20 text-sky-300"
              : "text-slate-400 hover:text-slate-200"
          }`}
        >
          1. Діалог ({userTurnCount})
        </button>
        <button
          type="button"
          onClick={() => setTab("repair")}
          className={`flex items-center justify-center gap-1 rounded-lg py-2 text-xs font-semibold transition ${
            tab === "repair"
              ? "bg-amber-500/20 text-amber-300"
              : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <Wrench className="h-3 w-3" />
          2. Ремонт ({session.review_items.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("upgrade")}
          className={`flex items-center justify-center gap-1 rounded-lg py-2 text-xs font-semibold transition ${
            tab === "upgrade"
              ? "bg-emerald-500/20 text-emerald-300"
              : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <Sparkles className="h-3 w-3" />
          3. Upgrade ({session.upgrades.length})
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
          {error}
        </div>
      )}

      {/* TAB 1: DIALOGUE */}
      {tab === "dialogue" && (
        <div className="space-y-3">
          {scenario && (
            <div className="card p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  <span className="text-muted text-[11px]">Цільові зв’язки:</span>
                  {scenario.target_connectors.map((c) => (
                    <span
                      key={c}
                      className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[11px] font-medium text-sky-300"
                    >
                      {c}
                    </span>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setBlurAiText((v) => !v)}
                    className="text-muted flex items-center gap-1 text-[11px] hover:text-sky-300"
                    title="Сховати текст AI для тренування слуху"
                  >
                    {blurAiText ? (
                      <Eye className="h-3.5 w-3.5" />
                    ) : (
                      <EyeOff className="h-3.5 w-3.5" />
                    )}
                    {blurAiText ? "Показати текст" : "Слухати всліпу"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowHints((v) => !v)}
                    className="text-muted flex items-center gap-1 text-[11px] hover:text-amber-300"
                  >
                    <Lightbulb className="h-3.5 w-3.5" />
                    Підказки
                  </button>
                </div>
              </div>
              <p className="text-muted mt-1.5 text-xs">{scenario.situation_uk}</p>
            </div>
          )}

          {/* Transcript */}
          <div className="card max-h-[50vh] space-y-3 overflow-y-auto p-3.5">
            {session.transcript.map((turn) => {
              const isUser = turn.role === "user";
              return (
                <div
                  key={turn.id}
                  className={`flex flex-col ${
                    isUser ? "items-end" : "items-start"
                  }`}
                >
                  <div
                    className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                      isUser
                        ? "bg-sky-600 text-white"
                        : "bg-slate-800/90 text-slate-100"
                    }`}
                  >
                    <div
                      className={
                        !isUser && blurAiText
                          ? "select-none blur-sm transition hover:blur-none"
                          : ""
                      }
                    >
                      {turn.text}
                    </div>
                    {!isUser && (
                      <div className="mt-2 flex items-center justify-between gap-2 border-t border-slate-700/60 pt-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            void speakGerman(turn.text, {
                              voice: profile.tts_voice,
                              rate: profile.speech_rate,
                            })
                          }
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-300 hover:text-sky-200"
                        >
                          <Volume2 className="h-3.5 w-3.5" />
                          Озвучити
                        </button>
                        {turn.targetConnectorUsed && (
                          <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                            Цільова зв’язка ✓
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                  {turn.recastNoteUk && (
                    <div className="mt-1 max-w-[88%] rounded-lg bg-amber-500/10 px-2.5 py-1 text-[11px] text-amber-300">
                      М’який рекаст: {turn.recastNoteUk}
                    </div>
                  )}
                </div>
              );
            })}
            {sending && (
              <div className="text-muted flex items-center gap-2 text-xs">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Співрозмовник думає...
              </div>
            )}
          </div>

          {/* Optional Scaffolding Hints */}
          {showHints && currentHints.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {currentHints.map((hint, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setInputText(hint)}
                  className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-left text-xs text-amber-200 transition hover:bg-amber-500/20"
                >
                  {hint}
                </button>
              ))}
            </div>
          )}

          {/* Voice + Text Composer */}
          <div className="card p-3">
            <div className="flex items-end gap-2">
              <MicButton
                compact
                label="Записати репліку"
                disabled={sending}
                onError={setError}
                onTranscript={(text) => {
                  setInputText((prev) => (prev ? `${prev} ${text}` : text));
                }}
              />
              <textarea
                rows={2}
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void sendTurn();
                  }
                }}
                placeholder="Надиктуй або напиши відповідь німецькою..."
                className="flex-1 resize-none rounded-xl border border-slate-700/70 bg-slate-900/70 px-3 py-2 text-sm outline-none focus:border-sky-400"
              />
              <button
                type="button"
                disabled={sending || !inputText.trim()}
                onClick={() => void sendTurn()}
                className="btn-primary flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
                aria-label="Надіслати"
              >
                <Send className="h-4 w-4" />
              </button>
            </div>

            {userTurnCount >= 1 && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-700/40 pt-3">
                <span className="text-muted text-xs">
                  Реплік: {userTurnCount}. Рекомендовано 4–6 для якісного аналізу.
                </span>
                <button
                  type="button"
                  disabled={analyzing}
                  onClick={() => void runAnalysis()}
                  className="btn-secondary flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-300"
                >
                  {analyzing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Wrench className="h-3.5 w-3.5" />
                  )}
                  {analyzing
                    ? "Аналізую..."
                    : "Завершити діалог → Розбір (3 помилки + Upgrade)"}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: PROMPT-FIRST SELF-REPAIR ROOM */}
      {tab === "repair" && (
        <div className="space-y-3">
          {session.review_items.length === 0 ? (
            <div className="card p-6 text-center">
              <p className="text-muted text-sm">
                Після 2–6 реплік у діалозі натисни «Завершити діалог → Розбір», і
                тут з’являться твої 3 пріоритетні помилки для самовиправлення
                вголос.
              </p>
              <button
                type="button"
                onClick={() => setTab("dialogue")}
                className="btn-secondary mt-3 px-4 py-2 text-xs"
              >
                До діалогу
              </button>
            </div>
          ) : (
            <>
              <div className="text-muted text-xs">
                Правило методу Prompt-First: спочатку виправ речення самостійно
                (голосом або текстом) — еталон відкриється лише після перевірки.
              </div>
              {session.review_items.map((item, idx) => (
                <div key={item.id} className="card space-y-2.5 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-amber-300">
                      Помилка {idx + 1} · {item.patternCode}
                    </span>
                    {item.repaired && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                        <CheckCircle2 className="h-3 w-3" />
                        Виправлено
                      </span>
                    )}
                  </div>
                  <div className="rounded-lg bg-rose-500/10 px-3 py-2 text-sm text-rose-200 line-through decoration-rose-400/60">
                    {item.wrongQuote}
                  </div>
                  <div className="text-sm font-medium">{item.promptUk}</div>
                  <div className="text-muted text-xs">
                    Підказка: <span className="text-sky-300">{item.grammarHint}</span>
                  </div>

                  {!item.repaired ? (
                    <div className="flex items-center gap-2 pt-1">
                      <MicButton
                        compact
                        disabled={checkingRepairId === item.id}
                        onError={setError}
                        onTranscript={(text) =>
                          setRepairAttempts((prev) => ({
                            ...prev,
                            [item.id]: text,
                          }))
                        }
                      />
                      <input
                        type="text"
                        value={repairAttempts[item.id] ?? item.userAttempt ?? ""}
                        onChange={(e) =>
                          setRepairAttempts((prev) => ({
                            ...prev,
                            [item.id]: e.target.value,
                          }))
                        }
                        placeholder="Скажи або введи виправлене речення..."
                        className="flex-1 rounded-xl border border-slate-700/70 bg-slate-900/70 px-3 py-2 text-sm outline-none focus:border-sky-400"
                      />
                      <button
                        type="button"
                        disabled={
                          checkingRepairId === item.id ||
                          !(repairAttempts[item.id] ?? "").trim()
                        }
                        onClick={() => void submitRepair(item)}
                        className="btn-primary px-3 py-2 text-xs"
                      >
                        {checkingRepairId === item.id ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          "Перевірити"
                        )}
                      </button>
                    </div>
                  ) : null}

                  {item.feedbackUk && (
                    <div
                      className={`rounded-xl px-3 py-2 text-xs ${
                        item.repaired
                          ? "bg-emerald-500/10 text-emerald-200"
                          : "bg-amber-500/10 text-amber-200"
                      }`}
                    >
                      {item.feedbackUk}
                    </div>
                  )}

                  {(item.repaired || item.userAttempt) && (
                    <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-800/80 px-3 py-2">
                      <div>
                        <div className="text-muted text-[10px] uppercase">
                          Еталон
                        </div>
                        <div className="text-sm font-medium text-emerald-300">
                          {item.targetRight}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void speakGerman(item.targetRight, {
                            voice: profile.tts_voice,
                            rate: profile.speech_rate,
                          })
                        }
                        className="btn-secondary p-2"
                        aria-label="Озвучити еталон"
                      >
                        <Volume2 className="h-4 w-4 text-sky-400" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
              <button
                type="button"
                onClick={() => setTab("upgrade")}
                className="btn-primary w-full py-2.5 text-sm"
              >
                Перейти до Upgrade → FSRS
              </button>
            </>
          )}
        </div>
      )}

      {/* TAB 3: UPGRADE ENGINE -> FSRS */}
      {tab === "upgrade" && (
        <div className="space-y-3">
          {session.upgrades.length === 0 ? (
            <div className="card p-6 text-center">
              <p className="text-muted text-sm">
                Після розбору діалогу тут з’являться твої власні фрази,
                покращені до рівня {PHASE_META[session.phase].targetLabel} у двох
                регістрах.
              </p>
            </div>
          ) : (
            <>
              {session.upgrades.map((up) => (
                <div key={up.id} className="card space-y-3 p-4">
                  <div>
                    <div className="text-muted text-[11px] uppercase">
                      Твоя фраза
                    </div>
                    <div className="mt-0.5 text-sm font-medium text-slate-200">
                      «{up.originalPhrase}»
                    </div>
                    {up.noteUk && (
                      <div className="text-muted mt-1 text-xs">{up.noteUk}</div>
                    )}
                  </div>

                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="card-elevated p-3">
                      <div className="mb-1 flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-sky-300">
                          Живий варіант
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void speakGerman(up.naturalVersion, {
                              voice: profile.tts_voice,
                              rate: profile.speech_rate,
                            })
                          }
                        >
                          <Volume2 className="h-3.5 w-3.5 text-sky-400" />
                        </button>
                      </div>
                      <p className="text-sm">{up.naturalVersion}</p>
                    </div>
                    <div className="card-elevated p-3">
                      <div className="mb-1 flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-emerald-300">
                          Формальний / іспитовий
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void speakGerman(up.formalVersion, {
                              voice: profile.tts_voice,
                              rate: profile.speech_rate,
                            })
                          }
                        >
                          <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
                        </button>
                      </div>
                      <p className="text-sm">{up.formalVersion}</p>
                    </div>
                  </div>

                  {up.chunks.length > 0 && (
                    <div className="space-y-2 border-t border-slate-700/40 pt-2.5">
                      <div className="text-muted text-[11px] font-semibold uppercase">
                        Зберегти чанки у FSRS (перше повторення — після сну)
                      </div>
                      {up.chunks.map((ch, idx) => {
                        const isSaved = Boolean(ch.savedCardId);
                        const isSaving = savingKey === `${up.id}:${idx}`;
                        return (
                          <div
                            key={idx}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-700/40 bg-slate-900/50 px-3 py-2"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="text-sm font-semibold">
                                {ch.phraseDe}
                              </div>
                              <div className="text-muted text-xs">
                                {ch.translationUk}
                                {ch.articleOrPattern ? ` · ${ch.articleOrPattern}` : ""}
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={isSaved || isSaving}
                              onClick={() => void saveUpgradeChunk(up.id, idx)}
                              className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                                isSaved
                                  ? "bg-emerald-500/20 text-emerald-300"
                                  : "btn-primary"
                              }`}
                            >
                              {isSaved
                                ? "У FSRS ✓"
                                : isSaving
                                ? "Зберігаю..."
                                : "+ В FSRS"}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}

              <button
                type="button"
                onClick={() => void markSessionCompleted()}
                className="btn-primary flex w-full items-center justify-center gap-2 py-3 text-sm"
              >
                <CheckCircle2 className="h-4 w-4" />
                Завершити сьогоднішню сесію
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
