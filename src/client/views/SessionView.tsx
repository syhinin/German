import { useRef, useState } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Languages,
  Lightbulb,
  Loader2,
  MessageSquare,
  Send,
  Sparkles,
  Volume2,
  Wrench,
} from "lucide-react";
import { apiFetch } from "../lib/api";
import { speakGerman } from "../lib/audio";
import { hapticNotify } from "../lib/telegram";
import { MicButton } from "../components/MicButton";
import { SegmentedTabs } from "../components/SegmentedTabs";
import { InteractiveGermanText } from "../components/InteractiveGermanText";
import { detectUsedConnectors } from "../../shared/connector-match";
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
  const [revealedTranslations, setRevealedTranslations] = useState<
    Record<string, boolean>
  >({});

  const [repairAttempts, setRepairAttempts] = useState<Record<string, string>>({});
  const [checkingRepairId, setCheckingRepairId] = useState<string | null>(null);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);

  const userTurns = session.transcript.filter((t) => t.role === "user");
  const userTurnCount = userTurns.length;
  const targetConnectors = scenario?.target_connectors ?? [];
  const usedConnectorsSet = new Set<string>();
  for (const t of userTurns) {
    for (const c of detectUsedConnectors(t.text, targetConnectors)) {
      usedConnectorsSet.add(c);
    }
  }
  const lastAssistantTurn = [...session.transcript]
    .reverse()
    .find((t) => t.role === "assistant");
  const currentHints =
    userTurnCount === 0 && scenario?.hints && scenario.hints.length > 0
      ? scenario.hints.slice(0, 3)
      : lastAssistantTurn?.hints && lastAssistantTurn.hints.length > 0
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
      setError(err instanceof Error ? err.message : "Помилка аналізу діалогу.");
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
          <div className="text-xs font-bold" style={{ color: "var(--text-primary)" }}>
            {scenario?.title ?? "Сесія діалогу"}
          </div>
          <div className="text-muted text-[11px]">
            {scenario?.ai_role} · {PHASE_META[session.phase].badge}
          </div>
        </div>
      </div>

      {/* Step Tabs */}
      <SegmentedTabs
        value={tab}
        onChange={setTab}
        options={[
          {
            value: "dialogue",
            label: `1. Діалог (${userTurnCount})`,
            icon: <MessageSquare className="h-3.5 w-3.5" />,
          },
          {
            value: "repair",
            label: `2. Ремонт (${session.review_items.length})`,
            icon: <Wrench className="h-3.5 w-3.5" />,
          },
          {
            value: "upgrade",
            label: `3. Upgrade (${session.upgrades.length})`,
            icon: <Sparkles className="h-3.5 w-3.5" />,
          },
        ]}
      />

      {error && (
        <div className="badge-danger rounded-xl px-3.5 py-2.5 text-xs font-medium">
          {error}
        </div>
      )}

      {/* TAB 1: DIALOGUE */}
      {tab === "dialogue" && (
        <div className="space-y-3">
          {scenario && (
            <div className="card p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-muted text-[11px] font-medium">
                    Цільові зв’язки ({usedConnectorsSet.size}/{targetConnectors.length}):
                  </span>
                  {targetConnectors.map((c) => {
                    const used = usedConnectorsSet.has(c);
                    return (
                      <span
                        key={c}
                        className={`${
                          used ? "badge-success" : "badge-accent"
                        } inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold`}
                      >
                        {used && <CheckCircle2 className="h-3 w-3" />}
                        {c}
                      </span>
                    );
                  })}
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setBlurAiText((v) => !v)}
                    className="text-secondary flex items-center gap-1 text-[11px] font-medium transition hover:opacity-80"
                    title="Сховати текст AI для тренування слуху"
                  >
                    {blurAiText ? (
                      <Eye className="h-3.5 w-3.5" />
                    ) : (
                      <EyeOff className="h-3.5 w-3.5" />
                    )}
                    {blurAiText ? "Показати" : "Всліпу"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowHints((v) => !v)}
                    className="flex items-center gap-1 text-[11px] font-semibold transition hover:opacity-80"
                    style={{
                      color: showHints
                        ? "var(--warning-text)"
                        : "var(--text-secondary)",
                    }}
                  >
                    <Lightbulb className="h-3.5 w-3.5" />
                    Підказки
                  </button>
                </div>
              </div>
              <p className="text-secondary mt-2 text-xs leading-relaxed">
                {scenario.situation_uk}
              </p>
              {targetConnectors.length > 0 && (
                <p className="text-muted mt-1 text-[11px]">
                  Вживай ці конструкції у своїх репліках — вони автоматично підсвітяться зеленим.
                </p>
              )}
            </div>
          )}

          {/* Transcript */}
          <div className="card max-h-[50vh] space-y-3 overflow-y-auto p-4">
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
                    className="max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-relaxed"
                    style={
                      isUser
                        ? {
                            backgroundColor: "var(--accent)",
                            color: "#ffffff",
                          }
                        : {
                            backgroundColor: "var(--bg-subtle)",
                            color: "var(--text-primary)",
                            border: "1px solid var(--border-subtle)",
                          }
                    }
                  >
                    <div
                      className={
                        !isUser && blurAiText
                          ? "select-none blur-sm transition hover:blur-none"
                          : ""
                      }
                    >
                      {isUser ? (
                        turn.text
                      ) : (
                        <InteractiveGermanText
                          text={turn.text}
                          gloss={turn.gloss}
                          disabled={blurAiText}
                        />
                      )}
                    </div>
                    {!isUser && !blurAiText && turn.translationUk && revealedTranslations[turn.id] && (
                      <div
                        className="text-secondary mt-2 pt-2 text-xs leading-relaxed"
                        style={{ borderTop: "1px dashed var(--border-subtle)" }}
                      >
                        {turn.translationUk}
                      </div>
                    )}
                    {!isUser && (
                      <div
                        className="mt-2.5 flex flex-wrap items-center justify-between gap-3 pt-2"
                        style={{ borderTop: "1px solid var(--border-subtle)" }}
                      >
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() =>
                              void speakGerman(turn.text, {
                                voice: profile.tts_voice,
                                rate: profile.speech_rate,
                              })
                            }
                            className="inline-flex items-center gap-1.5 text-xs font-semibold transition hover:opacity-80"
                            style={{ color: "var(--accent-text)" }}
                          >
                            <Volume2 className="h-3.5 w-3.5" />
                            Озвучити
                          </button>
                          {!blurAiText && turn.translationUk && (
                            <button
                              type="button"
                              onClick={() =>
                                setRevealedTranslations((prev) => ({
                                  ...prev,
                                  [turn.id]: !prev[turn.id],
                                }))
                              }
                              className="text-secondary inline-flex items-center gap-1 text-xs font-medium transition hover:opacity-80"
                            >
                              <Languages className="h-3.5 w-3.5" />
                              {revealedTranslations[turn.id]
                                ? "Сховати"
                                : "Переклад"}
                            </button>
                          )}
                        </div>
                        {turn.matchedConnectors && turn.matchedConnectors.length > 0 ? (
                          <span className="badge-success rounded-md px-1.5 py-0.5 text-[10px] font-semibold">
                            {turn.matchedConnectors.join(", ")} ✓
                          </span>
                        ) : null}
                      </div>
                    )}
                  </div>
                  {turn.recastNoteUk && (
                    <div className="badge-warning mt-1.5 max-w-[88%] rounded-lg px-2.5 py-1 text-[11px] font-medium">
                      М’який рекаст: {turn.recastNoteUk}
                    </div>
                  )}
                </div>
              );
            })}
            {sending && (
              <div className="text-secondary flex items-center gap-2 text-xs">
                <Loader2 className="h-3.5 w-3.5 animate-spin" style={{ color: "var(--accent)" }} />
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
                  onClick={() => {
                    const cleanedHint = hint.replace(/\s*(\.{3,}|…)\s*$/, " ");
                    setInputText(cleanedHint);
                    composerRef.current?.focus();
                  }}
                  className="badge-warning rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition hover:opacity-90"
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
                ref={composerRef}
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
                className="input-field flex-1 resize-none px-3.5 py-2.5 text-sm"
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
              <div
                className="mt-3 flex flex-wrap items-center justify-between gap-2 pt-3"
                style={{ borderTop: "1px solid var(--border-subtle)" }}
              >
                <span className="text-secondary text-xs">
                  Реплік: {userTurnCount}. Рекомендовано 4–6 для якісного аналізу.
                </span>
                <button
                  type="button"
                  disabled={analyzing}
                  onClick={() => void runAnalysis()}
                  className={`${
                    userTurnCount >= 3 ? "btn-primary" : "btn-secondary"
                  } flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold`}
                  style={
                    userTurnCount >= 3 ? undefined : { color: "var(--warning-text)" }
                  }
                >
                  {analyzing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Wrench className="h-3.5 w-3.5" />
                  )}
                  {analyzing
                    ? "Аналізую..."
                    : "Завершити діалог → Розбір"}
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
              {session.dialogue_done ? (
                <>
                  <p className="text-sm font-semibold" style={{ color: "var(--success-text)" }}>
                    Критичних помилок не знайдено ✓
                  </p>
                  <p className="text-secondary mt-1 text-xs">
                    Чудовий результат! Переходь до вкладки «3. Upgrade», щоб прокачати формулювання.
                  </p>
                  <button
                    type="button"
                    onClick={() => setTab("upgrade")}
                    className="btn-primary mt-3 px-4 py-2 text-xs font-semibold"
                  >
                    Перейти до Upgrade
                  </button>
                </>
              ) : (
                <>
                  <p className="text-secondary text-sm">
                    Після 2–6 реплік у діалозі натисни «Завершити діалог → Розбір», і
                    тут з’являться твої 3 пріоритетні помилки для самовиправлення
                    вголос.
                  </p>
                  <button
                    type="button"
                    onClick={() => setTab("dialogue")}
                    className="btn-secondary mt-3 px-4 py-2 text-xs font-semibold"
                  >
                    До діалогу
                  </button>
                </>
              )}
            </div>
          ) : (
            <>
              <div className="text-secondary text-xs">
                Правило Prompt-First: спочатку виправ речення самостійно (голосом
                або текстом) — еталон відкриється після перевірки.
              </div>
              {session.review_items.map((item, idx) => (
                <div key={item.id} className="card space-y-2.5 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="text-xs font-bold"
                      style={{ color: "var(--warning-text)" }}
                    >
                      Помилка {idx + 1} · {item.patternCode}
                    </span>
                    {item.repaired && (
                      <span className="badge-success inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold">
                        <CheckCircle2 className="h-3 w-3" />
                        Виправлено
                      </span>
                    )}
                  </div>
                  <div className="badge-danger rounded-xl px-3 py-2 text-sm font-medium line-through">
                    {item.wrongQuote}
                  </div>
                  <div className="text-sm font-semibold">{item.promptUk}</div>
                  <div className="text-secondary text-xs">
                    Підказка:{" "}
                    <span
                      className="font-semibold"
                      style={{ color: "var(--accent-text)" }}
                    >
                      {item.grammarHint}
                    </span>
                  </div>

                  {!item.repaired && (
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
                        className="input-field flex-1 px-3 py-2 text-sm"
                      />
                      <button
                        type="button"
                        disabled={
                          checkingRepairId === item.id ||
                          !(repairAttempts[item.id] ?? "").trim()
                        }
                        onClick={() => void submitRepair(item)}
                        className="btn-primary px-3.5 py-2 text-xs"
                      >
                        {checkingRepairId === item.id ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          "Перевірити"
                        )}
                      </button>
                    </div>
                  )}

                  {item.feedbackUk && (
                    <div
                      className={`${
                        item.repaired ? "badge-success" : "badge-warning"
                      } rounded-xl px-3 py-2 text-xs font-medium`}
                    >
                      {item.feedbackUk}
                    </div>
                  )}

                  {(item.repaired || item.userAttempt) && (
                    <div className="badge-success flex items-center justify-between gap-2 rounded-xl px-3 py-2.5">
                      <div>
                        <div className="text-[10px] font-semibold uppercase opacity-75">
                          Еталон
                        </div>
                        <div className="text-sm font-semibold">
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
                        <Volume2 className="h-4 w-4" style={{ color: "var(--accent)" }} />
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
                Перейти до Upgrade → Картки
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
              <p className="text-secondary text-sm">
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
                    <div className="text-muted text-[11px] font-semibold uppercase">
                      Твоя фраза
                    </div>
                    <div className="mt-0.5 text-sm font-semibold">
                      «{up.originalPhrase}»
                    </div>
                    {up.noteUk && (
                      <div className="text-secondary mt-1 text-xs">
                        {up.noteUk}
                      </div>
                    )}
                  </div>

                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <div className="badge-accent rounded-xl p-3">
                      <div className="mb-1 flex items-center justify-between">
                        <span className="text-[11px] font-bold">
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
                          <Volume2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <p
                        className="text-sm font-medium"
                        style={{ color: "var(--text-primary)" }}
                      >
                        <InteractiveGermanText text={up.naturalVersion} />
                      </p>
                    </div>
                    <div className="badge-success rounded-xl p-3">
                      <div className="mb-1 flex items-center justify-between">
                        <span className="text-[11px] font-bold">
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
                          <Volume2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <p
                        className="text-sm font-medium"
                        style={{ color: "var(--text-primary)" }}
                      >
                        <InteractiveGermanText text={up.formalVersion} />
                      </p>
                    </div>
                  </div>

                  {up.chunks.length > 0 && (
                    <div
                      className="space-y-2 pt-3"
                      style={{ borderTop: "1px solid var(--border-subtle)" }}
                    >
                      <div className="text-muted text-[11px] font-semibold uppercase">
                        Зберегти фрази у картки (перше повторення — після сну)
                      </div>
                      {up.chunks.map((ch, idx) => {
                        const isSaved = Boolean(ch.savedCardId);
                        const isSaving = savingKey === `${up.id}:${idx}`;
                        return (
                          <div
                            key={idx}
                            className="card-subtle flex flex-wrap items-center justify-between gap-2 px-3 py-2.5"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="text-sm font-semibold">
                                {ch.phraseDe}
                              </div>
                              <div className="text-secondary text-xs">
                                {ch.translationUk}
                                {ch.articleOrPattern
                                  ? ` · ${ch.articleOrPattern}`
                                  : ""}
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={isSaved || isSaving}
                              onClick={() => void saveUpgradeChunk(up.id, idx)}
                              className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                                isSaved ? "badge-success" : "btn-primary"
                              }`}
                            >
                              {isSaved
                                ? "У картках ✓"
                                : isSaving
                                ? "Зберігаю..."
                                : "+ У картки"}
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
