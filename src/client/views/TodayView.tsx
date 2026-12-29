import { useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  Circle,
  Clock,
  Flame,
  MessageSquare,
  Radar,
  Repeat,
  Sparkles,
} from "lucide-react";
import {
  DAY_NAMES_UK,
  PHASE_META,
  type TodayPayload,
} from "../../shared/types";

interface TodayViewProps {
  data: TodayPayload;
  onStartSession: (scenarioId?: string, splitPart?: "full" | "evening" | "morning") => void;
  onOpenFsrs: () => void;
  onOpenRadar: () => void;
  onOpenStudio: () => void;
  starting: boolean;
}

export function TodayView({
  data,
  onStartSession,
  onOpenFsrs,
  onOpenRadar,
  onOpenStudio,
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
      title: "Голосовий FSRS-розігрів",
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
      meta: "Твоя фраза → живий та формальний варіант → FSRS",
      done: Boolean(session?.upgrade_done),
      action: () =>
        onStartSession(activeScenario?.id, isSplit ? "evening" : "full"),
      actionLabel: "Відкрити",
    },
  ];

  const completedBlocks = blocks.filter((b) => b.done).length;

  return (
    <div className="space-y-4">
      {/* Phase & Weekly Rhythm Header */}
      <section className="card p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-sky-500/15 px-3 py-1 text-xs font-semibold text-sky-400">
              <span>{phaseInfo.badge}</span>
              <span className="opacity-50">•</span>
              <span>{DAY_NAMES_UK[data.dayOfWeek] ?? "Сьогодні"}</span>
            </div>
            <h1 className="mt-2.5 text-xl font-bold tracking-tight sm:text-2xl">
              {phaseInfo.title}
            </h1>
            <p className="text-muted mt-1 text-sm">{phaseInfo.subtitle}</p>
          </div>
          <div className="card-elevated flex items-center gap-2 px-3 py-2 text-xs">
            <Clock className="h-4 w-4 text-sky-400" />
            <div>
              <div className="font-semibold">{profile.session_mode} хв/день</div>
              <div className="text-muted">
                {isSplit ? "Сендвіч сну" : "Суцільна сесія"}
              </div>
            </div>
          </div>
        </div>

        {/* Weekly Rhythm (no punitive daily streak!) */}
        <div className="mt-4 border-t border-slate-700/40 pt-4">
          <div className="mb-2.5 flex items-center justify-between text-xs">
            <span className="text-muted flex items-center gap-1.5 font-medium">
              <Flame className="h-3.5 w-3.5 text-emerald-400" />
              Тижневий ритм (без карального стріку)
            </span>
            <span className="font-semibold text-emerald-400">
              {data.weeklyCompleted} / {profile.weekly_goal} сесій
            </span>
          </div>
          <div className="grid grid-cols-7 gap-1.5">
            {data.weeklyDays.map((day) => (
              <div
                key={day.date}
                className={`flex flex-col items-center rounded-xl py-2 text-xs font-medium transition ${
                  day.completed
                    ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40"
                    : day.isToday
                    ? "bg-sky-500/15 text-sky-300 ring-1 ring-sky-500/50"
                    : "bg-slate-800/50 text-slate-400"
                }`}
              >
                <span>{day.label}</span>
                <span className="mt-1 h-1.5 w-1.5 rounded-full bg-current" />
              </div>
            ))}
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
            <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-[11px] font-medium text-slate-300">
              {activeScenario.topic_tag}
            </span>
          )}
        </div>

        {activeScenario ? (
          <>
            <h2 className="mt-1.5 text-lg font-semibold">
              {activeScenario.title}
            </h2>
            <p className="text-muted mt-1 text-sm leading-relaxed">
              {activeScenario.situation_uk}
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {activeScenario.target_connectors.map((conn) => (
                <span
                  key={conn}
                  className="rounded-md bg-sky-500/10 px-2 py-0.5 text-xs font-medium text-sky-300"
                >
                  {conn}
                </span>
              ))}
            </div>
          </>
        ) : (
          <p className="text-muted mt-2 text-sm">
            Немає сценаріїв для цієї фази — імпортуй тижневий пакет у Студії.
          </p>
        )}

        {phaseScenarios.length > 1 && (
          <div className="mt-3">
            <label className="text-muted mb-1 block text-xs">
              Або обери інший сценарій цієї фази:
            </label>
            <select
              value={activeScenario?.id ?? ""}
              onChange={(e) => setSelectedScenarioId(e.target.value)}
              className="w-full rounded-xl border border-slate-700/70 bg-slate-900/70 px-3 py-2 text-sm outline-none focus:border-sky-400"
            >
              {phaseScenarios.map((sc) => (
                <option key={sc.id} value={sc.id}>
                  {DAY_NAMES_UK[sc.day_of_week] ?? `День ${sc.day_of_week}`} — {sc.title}
                </option>
              ))}
            </select>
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
            className="btn-secondary flex items-center justify-center gap-2 px-4 py-3 text-sm"
          >
            <Repeat className="h-4 w-4 text-sky-400" />
            FSRS ({data.dueCount})
          </button>
        </div>
      </section>

      {/* 4-Block Daily Orchestrator */}
      <section className="card p-4 sm:p-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold">План дня (4 когнітивні блоки)</h3>
          <span className="text-muted text-xs">
            Виконано {completedBlocks} / {blocks.length}
          </span>
        </div>
        <div className="space-y-2">
          {blocks.map((block) => (
            <button
              key={block.id}
              type="button"
              onClick={block.action}
              className="card-elevated flex w-full items-center justify-between gap-3 px-3.5 py-3 text-left transition hover:border-sky-500/50"
            >
              <div className="flex items-start gap-3">
                {block.done ? (
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
                ) : (
                  <Circle className="mt-0.5 h-5 w-5 shrink-0 text-slate-500" />
                )}
                <div>
                  <div className="text-sm font-medium">{block.title}</div>
                  <div className="text-muted text-xs">{block.meta}</div>
                </div>
              </div>
              <span className="shrink-0 text-xs font-semibold text-sky-400">
                {block.done ? "Готово" : block.actionLabel}
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* Fossilization Radar Preview + Bridge CTA */}
      <div className="grid gap-4 sm:grid-cols-2">
        <section className="card p-4">
          <div className="mb-2.5 flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold">
              <Radar className="h-4 w-4 text-amber-400" />
              Радар фосилізації (Топ-3)
            </h3>
            <button
              type="button"
              onClick={onOpenRadar}
              className="text-xs font-medium text-sky-400 hover:underline"
            >
              Усі
            </button>
          </div>
          <div className="space-y-2">
            {data.activePatterns.slice(0, 3).map((p, idx) => (
              <div
                key={p.id}
                className="rounded-xl border border-slate-700/40 bg-slate-900/40 px-3 py-2"
              >
                <div className="text-xs font-semibold">
                  {idx + 1}. {p.title_uk}
                </div>
                <div className="text-muted mt-0.5 text-[11px]">{p.example_right}</div>
              </div>
            ))}
          </div>
        </section>

        <section className="card flex flex-col justify-between p-4">
          <div>
            <h3 className="flex items-center gap-1.5 text-sm font-semibold">
              <Sparkles className="h-4 w-4 text-sky-400" />
              Gemini Pro Content Bridge
            </h3>
            <p className="text-muted mt-1.5 text-xs leading-relaxed">
              Використовуй свою підписку Gemini Pro, щоб безкоштовно генерувати
              тижневі пакети сценаріїв, чанків FSRS і глибокий розбір помилок (0
              API-токенів).
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenStudio}
            className="btn-secondary mt-3 w-full px-3 py-2 text-xs font-semibold"
          >
            Відкрити Контент-студію
          </button>
        </section>
      </div>
    </div>
  );
}
