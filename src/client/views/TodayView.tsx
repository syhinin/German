import { useState } from "react";
import {
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  Circle,
  Clock,
  Flame,
  GraduationCap,
  Headphones,
  MessageSquare,
  Mic,
  Radar,
  Repeat,
  Sparkles,
} from "lucide-react";
import {
  DAY_NAMES_UK,
  PHASE_META,
  type TodayPayload,
} from "../../shared/types";
import { CustomSelect } from "../components/CustomSelect";

interface TodayViewProps {
  data: TodayPayload;
  onStartSession: (
    scenarioId?: string,
    splitPart?: "full" | "evening" | "morning"
  ) => void;
  onOpenFsrs: () => void;
  onOpenRadar: () => void;
  onOpenMonthly: () => void;
  onOpenStudio: () => void;
  onOpenMonologue: () => void;
  onOpenListening: () => void;
  onOpenPractice: () => void;
  starting: boolean;
}

export function TodayView({
  data,
  onStartSession,
  onOpenFsrs,
  onOpenRadar,
  onOpenMonthly,
  onOpenStudio,
  onOpenMonologue,
  onOpenListening,
  onOpenPractice,
  starting,
}: TodayViewProps) {
  const { profile, scenario, phaseScenarios, session } = data;
  const [selectedScenarioId, setSelectedScenarioId] = useState<string>(
    scenario?.id ?? ""
  );
  const phaseInfo = PHASE_META[profile.phase];

  const activeScenario =
    phaseScenarios.find((s) => s.id === selectedScenarioId) ?? scenario;

  const isSplit = profile.session_mode !== "30";
  const [eveningMin, morningMin] = isSplit
    ? profile.session_mode.split("+")
    : ["30", ""];

  const blocks = [
    {
      id: "fsrs",
      title: "Картки вголос",
      meta: `${isSplit ? morningMin : "5"} хв · ${data.dueCount} до повторення`,
      done: Boolean(session?.fsrs_done) || data.reviewedToday >= 5,
      action: onOpenFsrs,
      actionLabel: data.dueCount > 0 ? "Повторити" : "Відкрити",
    },
    {
      id: "dialogue",
      title: "Живий AI-діалог (Pushed Output)",
      meta: `${isSplit ? "вечір" : "12 хв"} · ${activeScenario?.title ?? "Сценарій"}`,
      done: Boolean(session?.dialogue_done),
      action: () =>
        onStartSession(activeScenario?.id, isSplit ? "evening" : "full"),
      actionLabel: session && !session.dialogue_done ? "Продовжити" : "Почати",
    },
    {
      id: "repair",
      title: "Кімната самовиправлення (3 помилки)",
      meta: "Промпт → проговорювання вголос → еталон",
      done: Boolean(session?.repair_done),
      action: () =>
        onStartSession(activeScenario?.id, isSplit ? "evening" : "full"),
      actionLabel: "Відкрити",
    },
    {
      id: "upgrade",
      title: `Upgrade Engine (→ ${phaseInfo.targetLabel})`,
      meta: "Твоя фраза → живий та формальний варіант → Картки",
      done: Boolean(session?.upgrade_done),
      action: () =>
        onStartSession(activeScenario?.id, isSplit ? "evening" : "full"),
      actionLabel: "Відкрити",
    },
  ];

  const completedBlocks = blocks.filter((b) => b.done).length;

  const scenarioOptions = phaseScenarios.map((sc) => ({
    value: sc.id,
    label: `${DAY_NAMES_UK[sc.day_of_week] ?? `День ${sc.day_of_week}`} — ${sc.title}`,
    sublabel: sc.topic_tag,
  }));

  return (
    <div className="space-y-4">
      {/* Phase & Weekly Rhythm Header */}
      <section className="card p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="badge-accent inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold">
              <span>{phaseInfo.badge}</span>
              <span className="opacity-40">•</span>
              <span>{DAY_NAMES_UK[data.dayOfWeek] ?? "Сьогодні"}</span>
            </div>
            <h1 className="mt-2.5 text-xl font-bold tracking-tight sm:text-2xl">
              {phaseInfo.title}
            </h1>
            <p className="text-secondary mt-1 text-sm">{phaseInfo.subtitle}</p>
          </div>
          <div className="card-subtle flex items-center gap-2.5 px-3.5 py-2 text-xs">
            <Clock className="h-4 w-4" style={{ color: "var(--accent)" }} />
            <div>
              <div className="font-semibold" style={{ color: "var(--text-primary)" }}>
                {profile.session_mode} хв/день
              </div>
              <div className="text-muted">
                {isSplit ? "Сендвіч сну" : "Суцільна сесія"}
              </div>
            </div>
          </div>
        </div>

        {/* Weekly Rhythm (no punitive daily streak!) */}
        <div
          className="mt-4 pt-4"
          style={{ borderTop: "1px solid var(--border-subtle)" }}
        >
          <div className="mb-2.5 flex items-center justify-between text-xs">
            <span className="text-secondary flex items-center gap-1.5 font-medium">
              <Flame className="h-3.5 w-3.5" style={{ color: "var(--success-solid)" }} />
              Тижневий ритм (без карального стріку)
            </span>
            <span
              className="font-semibold"
              style={{ color: "var(--success-text)" }}
            >
              {data.weeklyCompleted} / {profile.weekly_goal} сесій
            </span>
          </div>
          <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
            {data.weeklyDays.map((day) => {
              const dayNum = Number(day.date.slice(8, 10));
              const styles = day.completed
                ? {
                    backgroundColor: "var(--success-bg)",
                    borderColor: "var(--success-border)",
                    color: "var(--success-text)",
                  }
                : day.isToday
                ? {
                    backgroundColor: "var(--accent-soft)",
                    borderColor: "var(--accent)",
                    color: "var(--accent-text)",
                  }
                : {
                    backgroundColor: "var(--bg-subtle)",
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-secondary)",
                  };

              return (
                <div
                  key={day.date}
                  title={day.date}
                  className="flex flex-col items-center rounded-xl border py-2 text-xs transition"
                  style={styles}
                >
                  <span className="font-semibold">{day.label}</span>
                  <span className="mt-0.5 text-[10px] opacity-75">{dayNum}</span>
                  <div className="mt-1 flex h-3.5 items-center justify-center">
                    {day.completed ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{
                          backgroundColor: day.isToday
                            ? "var(--accent)"
                            : "var(--border-strong)",
                        }}
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Primary Action & Scenario Picker */}
      <section className="card p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted text-xs font-semibold uppercase tracking-wider">
            Сценарій дня
          </span>
          {activeScenario && (
            <span className="badge-neutral px-2.5 py-0.5 text-[11px] font-medium">
              {activeScenario.topic_tag}
            </span>
          )}
        </div>

        {activeScenario ? (
          <>
            <h2 className="mt-1.5 text-lg font-bold">{activeScenario.title}</h2>
            <p className="text-secondary mt-1 text-sm leading-relaxed">
              {activeScenario.situation_uk}
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {activeScenario.target_connectors.map((conn) => (
                <span
                  key={conn}
                  className="badge-accent rounded-lg px-2.5 py-0.5 text-xs font-semibold"
                >
                  {conn}
                </span>
              ))}
            </div>
          </>
        ) : (
          <p className="text-secondary mt-2 text-sm">
            Немає сценаріїв для цієї фази — імпортуй тижневий пакет у Студії.
          </p>
        )}

        {phaseScenarios.length > 1 && (
          <div className="mt-4">
            <label className="text-secondary mb-1.5 block text-xs font-medium">
              Або обери інший сценарій цієї фази:
            </label>
            <CustomSelect
              value={activeScenario?.id ?? ""}
              options={scenarioOptions}
              onChange={(val) => setSelectedScenarioId(val)}
              ariaLabel="Вибір сценарію"
            />
          </div>
        )}

        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            disabled={starting || !activeScenario}
            onClick={() =>
              onStartSession(activeScenario?.id, isSplit ? "evening" : "full")
            }
            className="btn-primary flex flex-1 items-center justify-center gap-2 px-4 py-3 text-sm"
          >
            <MessageSquare className="h-4 w-4" />
            {starting
              ? "Запускаю..."
              : session && !session.dialogue_done
              ? "Продовжити діалог"
              : isSplit
              ? `Почати вечірній блок (${eveningMin} хв)`
              : "Почати сесію (30 хв)"}
            <ArrowRight className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onOpenFsrs}
            className="btn-secondary flex items-center justify-center gap-2 px-4 py-3 text-sm font-semibold"
          >
            <Repeat className="h-4 w-4" style={{ color: "var(--accent)" }} />
            Картки ({data.dueCount})
          </button>
        </div>
      </section>

      {/* 4-Block Daily Orchestrator */}
      <section className="card p-4 sm:p-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-bold">План дня (4 когнітивні блоки)</h3>
          <span className="text-muted text-xs font-medium">
            Виконано {completedBlocks} / {blocks.length}
          </span>
        </div>
        <div className="space-y-2">
          {blocks.map((block) => (
            <button
              key={block.id}
              type="button"
              onClick={block.action}
              className="flex w-full items-center justify-between gap-3 rounded-xl px-3.5 py-3 text-left transition"
              style={{
                backgroundColor: block.done
                  ? "var(--success-bg)"
                  : "var(--bg-subtle)",
                border: `1px solid ${
                  block.done ? "var(--success-border)" : "var(--border-subtle)"
                }`,
              }}
            >
              <div className="flex items-start gap-3">
                {block.done ? (
                  <CheckCircle2
                    className="mt-0.5 h-5 w-5 shrink-0"
                    style={{ color: "var(--success-solid)" }}
                  />
                ) : (
                  <Circle
                    className="mt-0.5 h-5 w-5 shrink-0"
                    style={{ color: "var(--border-strong)" }}
                  />
                )}
                <div>
                  <div
                    className="text-sm font-semibold"
                    style={{ color: "var(--text-primary)" }}
                  >
                    {block.title}
                  </div>
                  <div className="text-secondary text-xs">{block.meta}</div>
                </div>
              </div>
              <span
                className="shrink-0 text-xs font-semibold"
                style={{
                  color: block.done
                    ? "var(--success-text)"
                    : "var(--accent-text)",
                }}
              >
                {block.done ? "Готово" : block.actionLabel}
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* Stage 2 Quick Launch: Monologue + Listening */}
      <div className="grid gap-3 sm:grid-cols-2">
        <button
          type="button"
          onClick={onOpenMonologue}
          className="card flex items-start gap-3 p-4 text-left transition hover:opacity-95"
        >
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
            style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent-text)" }}
          >
            <Mic className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-bold">
              Монолог {profile.phase === 0 ? "2→1.5→1" : "3→2→1.5"}
            </div>
            <div className="text-secondary mt-0.5 text-xs">
              VAD-паузи, 60 с піт-стоп і «Машина часу» в D1
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={onOpenListening}
          className="card flex items-start gap-3 p-4 text-left transition hover:opacity-95"
        >
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
            style={{ backgroundColor: "var(--success-bg)", color: "var(--success-text)" }}
          >
            <Headphones className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-bold">Слухання + Shadowing</div>
            <div className="text-secondary mt-0.5 text-xs">
              Single-Pass, редукції та подкаст у дорогу (i+1)
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={onOpenPractice}
          className="card flex items-start gap-3 p-4 text-left transition hover:opacity-95"
        >
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
            style={{ backgroundColor: "var(--warning-bg)", color: "var(--warning-text)" }}
          >
            <GraduationCap className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-bold">
              Інтерлівінг · Register-Flip · Письмо · Іспит Goethe/telc{" "}
              {profile.phase === 0 ? "B1" : profile.phase === 1 ? "B2" : "C1"}
            </div>
            <div className="text-secondary mt-0.5 text-xs">
              Перемішані вправи, перемикання регістрів, контроль Satzklammer і подвійний LLM-суддя
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={onOpenMonthly}
          className="card flex items-start gap-3 p-4 text-left transition hover:opacity-95"
        >
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
            style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent-text)" }}
          >
            <Calendar className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-bold">Місячний підсумок і чекпоінт</div>
            <div className="text-secondary mt-0.5 text-xs">
              Дзеркало прогресу за місяць + 15-хвилинне закріплення найскладніших фраз
            </div>
          </div>
        </button>
      </div>

      {/* Fossilization Radar Preview + Bridge CTA */}
      <div className="grid gap-4 sm:grid-cols-2">
        <section className="card p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-sm font-bold">
              <Radar className="h-4 w-4" style={{ color: "var(--warning-solid)" }} />
              Радар фосилізації (Топ-3)
            </h3>
            <button
              type="button"
              onClick={onOpenRadar}
              className="text-xs font-semibold hover:underline"
              style={{ color: "var(--accent-text)" }}
            >
              Усі
            </button>
          </div>
          <div className="space-y-2">
            {data.activePatterns.slice(0, 3).map((p, idx) => (
              <div
                key={p.id}
                className="rounded-xl px-3 py-2.5"
                style={{
                  backgroundColor: "var(--bg-subtle)",
                  border: "1px solid var(--border-subtle)",
                  borderLeft: "3px solid var(--warning-solid)",
                }}
              >
                <div
                  className="text-xs font-semibold"
                  style={{ color: "var(--text-primary)" }}
                >
                  {idx + 1}. {p.title_uk}
                </div>
                <div className="text-secondary mt-0.5 text-[11px]">
                  {p.example_right}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="card flex flex-col justify-between p-4">
          <div>
            <h3 className="flex items-center gap-1.5 text-sm font-bold">
              <Sparkles className="h-4 w-4" style={{ color: "var(--accent)" }} />
              Gemini Pro Content Bridge
            </h3>
            <p className="text-secondary mt-2 text-xs leading-relaxed">
              Використовуй свою підписку Gemini Pro, щоб безкоштовно генерувати
              тижневі пакети сценаріїв, чанків FSRS і глибокий розбір помилок (0
              API-токенів).
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenStudio}
            className="btn-secondary mt-4 w-full px-3 py-2.5 text-xs font-semibold"
          >
            Відкрити Контент-студію
          </button>
        </section>
      </div>
    </div>
  );
}
