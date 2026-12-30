import { useCallback, useEffect, useState } from "react";
import { Calendar, CalendarDays, CheckCircle2, Plus, Radar } from "lucide-react";
import { apiFetch } from "../lib/api";
import { hapticNotify } from "../lib/telegram";
import { SegmentedTabs } from "../components/SegmentedTabs";
import { MonthlyReviewSection } from "./MonthlyReviewSection";
import type { FossilizationPattern, UserProfile } from "../../shared/types";

interface CalendarDay {
  date: string;
  dayNum: number;
  monthShort: string;
  weekdayIndex: number;
  isToday: boolean;
  isFuture: boolean;
  active: boolean;
  sessions: number;
  reviews: number;
}

interface RadarPayload {
  active: FossilizationPattern[];
  watching: FossilizationPattern[];
  resolved: FossilizationPattern[];
  summary: {
    totalOccurrences30d: number;
    totalSelfRepairs30d: number;
    selfRepairRate: number | null;
    activeDaysLast28: number;
    elapsedDaysInGrid: number;
  };
  calendar: CalendarDay[];
}

const WEEKDAY_HEADERS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Нд"];

interface RadarViewProps {
  profile: UserProfile;
  initialTab?: "radar" | "monthly";
  onOpenStudio?: () => void;
}

export function RadarView({
  profile,
  initialTab = "radar",
  onOpenStudio,
}: RadarViewProps) {
  const [tab, setTab] = useState<"radar" | "monthly">(initialTab);
  const [data, setData] = useState<RadarPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({
    title_uk: "",
    title_de: "",
    category: "grammar",
    example_wrong: "",
    example_right: "",
  });

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<RadarPayload>("/api/radar");
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Помилка завантаження радара.");
    }
  }, []);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    void load();
  }, [load]);

  const setStatus = async (
    id: string,
    status: "active" | "watching" | "resolved"
  ) => {
    try {
      await apiFetch(`/api/radar/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      hapticNotify("success");
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не вдалося оновити статус.");
    }
  };

  const addPattern = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/api/radar", {
        method: "POST",
        body: JSON.stringify({ ...form, status: "watching" }),
      });
      setForm({
        title_uk: "",
        title_de: "",
        category: "grammar",
        example_wrong: "",
        example_right: "",
      });
      setShowAdd(false);
      hapticNotify("success");
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не вдалося додати патерн.");
    }
  };

  const tabsBar = (
    <SegmentedTabs
      value={tab}
      onChange={setTab}
      options={[
        {
          value: "radar",
          label: "Радар і ритм",
          icon: <Radar className="h-3.5 w-3.5" />,
        },
        {
          value: "monthly",
          label: "Місячний підсумок",
          icon: <Calendar className="h-3.5 w-3.5" />,
        },
      ]}
    />
  );

  if (tab === "monthly") {
    return (
      <div className="space-y-4">
        {tabsBar}
        <MonthlyReviewSection profile={profile} onOpenStudio={onOpenStudio} />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="space-y-4">
        {tabsBar}
        <div className="card text-secondary p-6 text-center text-sm">
          {error ?? "Завантажую Радар фосилізації..."}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {tabsBar}
      {/* Summary KPIs */}
      <div className="grid grid-cols-3 gap-2.5">
        <div className="card p-3.5 text-center">
          <div
            className="text-xl font-bold"
            style={{ color: "var(--accent-text)" }}
          >
            {data.summary.activeDaysLast28} / {data.summary.elapsedDaysInGrid ?? 28}
          </div>
          <div className="text-secondary mt-0.5 text-[11px] font-medium">
            Активних днів
          </div>
        </div>
        <div className="card p-3.5 text-center">
          <div
            className="text-xl font-bold"
            style={{ color: "var(--warning-text)" }}
          >
            {data.summary.totalOccurrences30d}
          </div>
          <div className="text-secondary mt-0.5 text-[11px] font-medium">
            Помилок (30 дн)
          </div>
        </div>
        <div className="card p-3.5 text-center">
          <div
            className="text-xl font-bold"
            style={{ color: "var(--success-text)" }}
          >
            {data.summary.selfRepairRate !== null
              ? `${data.summary.selfRepairRate}%`
              : "—"}
          </div>
          <div className="text-secondary mt-0.5 text-[11px] font-medium">
            Self-Repair Rate
          </div>
        </div>
      </div>

      {/* Clear Mon-Sun 4-Week Activity Calendar */}
      <section className="card p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-1.5 text-sm font-bold">
              <CalendarDays
                className="h-4 w-4"
                style={{ color: "var(--accent)" }}
              />
              Календар активності · 4 тижні
            </h3>
            <p className="text-secondary mt-1 text-xs">
              Відмічає дні, коли ти пройшов діалог або FSRS-повторення (ціль: 5–6
              днів/тиждень).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px]">
            <span className="text-secondary flex items-center gap-1.5">
              <span
                className="inline-block h-2.5 w-2.5 rounded-sm"
                style={{
                  backgroundColor: "var(--success-solid)",
                }}
              />
              Виконано
            </span>
            <span className="text-secondary flex items-center gap-1.5">
              <span
                className="inline-block h-2.5 w-2.5 rounded-sm border-2"
                style={{
                  backgroundColor: "var(--accent-soft)",
                  borderColor: "var(--accent)",
                }}
              />
              Сьогодні
            </span>
            <span className="text-secondary flex items-center gap-1.5">
              <span
                className="inline-block h-2.5 w-2.5 rounded-sm border"
                style={{
                  backgroundColor: "var(--bg-subtle)",
                  borderColor: "var(--border-subtle)",
                }}
              />
              Не виконано
            </span>
          </div>
        </div>

        {/* Weekday header */}
        <div className="mt-4 grid grid-cols-7 gap-1.5 text-center">
          {WEEKDAY_HEADERS.map((label) => (
            <div
              key={label}
              className="text-muted pb-1 text-[11px] font-semibold uppercase"
            >
              {label}
            </div>
          ))}

          {data.calendar.map((day, idx) => {
            const showMonth = idx === 0 || day.dayNum === 1;
            const style = day.active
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
              : day.isFuture
              ? {
                  backgroundColor: "transparent",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-muted)",
                  opacity: 0.55,
                }
              : {
                  backgroundColor: "var(--bg-subtle)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-secondary)",
                };

            return (
              <div
                key={day.date}
                title={`${day.dayNum} ${day.monthShort} (${day.date}): сесій ${day.sessions}, повторень ${day.reviews}`}
                className="flex h-11 flex-col items-center justify-center rounded-xl border text-xs transition"
                style={{
                  ...style,
                  borderWidth: day.isToday ? "2px" : "1px",
                  borderStyle: day.isFuture && !day.isToday ? "dashed" : "solid",
                }}
              >
                <span className={day.isToday || day.active ? "font-bold" : "font-medium"}>
                  {day.dayNum}
                </span>
                {showMonth ? (
                  <span className="text-[9px] font-medium uppercase leading-none opacity-80">
                    {day.monthShort}
                  </span>
                ) : day.active ? (
                  <span
                    className="mt-0.5 h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: "var(--success-solid)" }}
                  />
                ) : null}
              </div>
            );
          })}
        </div>
      </section>

      {error && (
        <div className="badge-danger rounded-xl px-3.5 py-2 text-xs font-medium">
          {error}
        </div>
      )}

      {/* Active Top-3 */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-1.5 text-sm font-bold">
            <Radar className="h-4 w-4" style={{ color: "var(--warning-solid)" }} />
            Активні в промпті AI (Топ-3)
          </h2>
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="btn-secondary flex items-center gap-1 px-3 py-1.5 text-xs font-semibold"
          >
            <Plus className="h-3.5 w-3.5" />
            Додати
          </button>
        </div>

        {showAdd && (
          <form onSubmit={addPattern} className="card space-y-2.5 p-4">
            <input
              value={form.title_uk}
              onChange={(e) => setForm({ ...form, title_uk: e.target.value })}
              placeholder="Назва помилки українською"
              className="input-field w-full px-3.5 py-2 text-sm"
            />
            <input
              value={form.title_de}
              onChange={(e) => setForm({ ...form, title_de: e.target.value })}
              placeholder="Опис німецькою (для системного промпта)"
              className="input-field w-full px-3.5 py-2 text-sm"
            />
            <div className="grid gap-2 sm:grid-cols-2">
              <input
                value={form.example_wrong}
                onChange={(e) =>
                  setForm({ ...form, example_wrong: e.target.value })
                }
                placeholder="Неправильно (приклад)"
                className="input-field px-3.5 py-2 text-sm"
              />
              <input
                value={form.example_right}
                onChange={(e) =>
                  setForm({ ...form, example_right: e.target.value })
                }
                placeholder="Правильно (приклад)"
                className="input-field px-3.5 py-2 text-sm"
              />
            </div>
            <button type="submit" className="btn-primary px-4 py-2 text-xs">
              Зберегти
            </button>
          </form>
        )}

        {data.active.map((p) => (
          <div key={p.id} className="card space-y-3 p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-sm font-bold">{p.title_uk}</div>
                <div className="text-secondary mt-0.5 text-xs">{p.title_de}</div>
              </div>
              <button
                type="button"
                onClick={() => void setStatus(p.id, "resolved")}
                className="btn-secondary shrink-0 px-2.5 py-1 text-[11px] font-semibold"
                style={{ color: "var(--success-text)" }}
              >
                Вирішено ✓
              </button>
            </div>
            <div className="grid gap-2 text-xs sm:grid-cols-2">
              <div className="badge-danger rounded-xl px-3 py-2 font-medium">
                <span className="mr-1.5 font-bold">✕</span>
                {p.example_wrong}
              </div>
              <div className="badge-success rounded-xl px-3 py-2 font-medium">
                <span className="mr-1.5 font-bold">✓</span>
                {p.example_right}
              </div>
            </div>
            <div className="text-secondary flex flex-wrap gap-4 text-[11px] font-medium">
              <span>Помилок: {p.occurrences_30d}</span>
              <span>Самовиправлень: {p.self_repairs_30d}</span>
              <span>Правильно: {p.correct_uses_30d}</span>
            </div>
          </div>
        ))}
      </section>

      {/* Watching */}
      {data.watching.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-muted text-xs font-semibold uppercase tracking-wider">
            На черзі (для наступних фаз)
          </h3>
          {data.watching.map((p) => (
            <div
              key={p.id}
              className="card flex items-center justify-between gap-3 p-3.5"
            >
              <div>
                <div className="text-sm font-semibold">{p.title_uk}</div>
                <div className="text-secondary text-xs">{p.example_right}</div>
              </div>
              <button
                type="button"
                onClick={() => void setStatus(p.id, "active")}
                className="btn-secondary shrink-0 px-3 py-1.5 text-xs font-semibold"
              >
                В Топ-3
              </button>
            </div>
          ))}
        </section>
      )}

      {/* Resolved */}
      {data.resolved.length > 0 && (
        <section className="space-y-2">
          <h3
            className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wider"
            style={{ color: "var(--success-text)" }}
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            Вирішені
          </h3>
          {data.resolved.map((p) => (
            <div
              key={p.id}
              className="card flex items-center justify-between gap-3 p-3"
            >
              <div className="text-secondary text-xs font-medium">{p.title_uk}</div>
              <button
                type="button"
                onClick={() => void setStatus(p.id, "active")}
                className="text-xs font-semibold hover:underline"
                style={{ color: "var(--accent-text)" }}
              >
                Повернути
              </button>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
