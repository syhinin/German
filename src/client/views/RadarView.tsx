import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Plus, Radar } from "lucide-react";
import { apiFetch } from "../lib/api";
import { hapticNotify } from "../lib/telegram";
import type { FossilizationPattern } from "../../shared/types";

interface RadarPayload {
  active: FossilizationPattern[];
  watching: FossilizationPattern[];
  resolved: FossilizationPattern[];
  summary: {
    totalOccurrences30d: number;
    totalSelfRepairs30d: number;
    selfRepairRate: number | null;
    activeDaysLast28: number;
  };
  calendar: { date: string; active: boolean; sessions: number; reviews: number }[];
}

export function RadarView() {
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

  if (!data) {
    return (
      <div className="card p-6 text-center text-sm text-slate-400">
        {error ?? "Завантажую Радар фосилізації..."}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Summary KPIs */}
      <div className="grid grid-cols-3 gap-2.5">
        <div className="card p-3.5 text-center">
          <div className="text-xl font-bold text-sky-400">
            {data.summary.activeDaysLast28} / 28
          </div>
          <div className="text-muted text-[11px]">Активних днів</div>
        </div>
        <div className="card p-3.5 text-center">
          <div className="text-xl font-bold text-amber-300">
            {data.summary.totalOccurrences30d}
          </div>
          <div className="text-muted text-[11px]">Помилок (30 дн)</div>
        </div>
        <div className="card p-3.5 text-center">
          <div className="text-xl font-bold text-emerald-400">
            {data.summary.selfRepairRate !== null
              ? `${data.summary.selfRepairRate}%`
              : "—"}
          </div>
          <div className="text-muted text-[11px]">Self-Repair Rate</div>
        </div>
      </div>

      {/* 28-day Rhythm Grid */}
      <section className="card p-4">
        <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
          Ритм за останні 4 тижні
        </h3>
        <div className="grid grid-cols-7 gap-1.5">
          {data.calendar.map((day) => (
            <div
              key={day.date}
              title={`${day.date}: сесій ${day.sessions}, повторень ${day.reviews}`}
              className={`h-7 rounded-md transition ${
                day.active
                  ? "bg-emerald-500/35 ring-1 ring-emerald-400/50"
                  : "bg-slate-800/60"
              }`}
            />
          ))}
        </div>
      </section>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-300">
          {error}
        </div>
      )}

      {/* Active Top-3 */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold">
            <Radar className="h-4 w-4 text-amber-400" />
            Активні в промпті AI (Топ-3)
          </h2>
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="btn-secondary flex items-center gap-1 px-2.5 py-1 text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            Додати
          </button>
        </div>

        {showAdd && (
          <form onSubmit={addPattern} className="card space-y-2 p-4">
            <input
              value={form.title_uk}
              onChange={(e) => setForm({ ...form, title_uk: e.target.value })}
              placeholder="Назва помилки українською"
              className="w-full rounded-xl border border-slate-700/70 bg-slate-900/70 px-3 py-2 text-sm outline-none"
            />
            <input
              value={form.title_de}
              onChange={(e) => setForm({ ...form, title_de: e.target.value })}
              placeholder="Опис німецькою (для системного промпта)"
              className="w-full rounded-xl border border-slate-700/70 bg-slate-900/70 px-3 py-2 text-sm outline-none"
            />
            <div className="grid gap-2 sm:grid-cols-2">
              <input
                value={form.example_wrong}
                onChange={(e) =>
                  setForm({ ...form, example_wrong: e.target.value })
                }
                placeholder="Неправильно (приклад)"
                className="rounded-xl border border-slate-700/70 bg-slate-900/70 px-3 py-2 text-sm outline-none"
              />
              <input
                value={form.example_right}
                onChange={(e) =>
                  setForm({ ...form, example_right: e.target.value })
                }
                placeholder="Правильно (приклад)"
                className="rounded-xl border border-slate-700/70 bg-slate-900/70 px-3 py-2 text-sm outline-none"
              />
            </div>
            <button type="submit" className="btn-primary px-4 py-2 text-xs">
              Зберегти
            </button>
          </form>
        )}

        {data.active.map((p) => (
          <div key={p.id} className="card space-y-2 p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-sm font-semibold">{p.title_uk}</div>
                <div className="text-muted text-xs">{p.title_de}</div>
              </div>
              <button
                type="button"
                onClick={() => void setStatus(p.id, "resolved")}
                className="btn-secondary shrink-0 px-2.5 py-1 text-[11px] text-emerald-300"
              >
                Вирішено ✓
              </button>
            </div>
            <div className="grid gap-1.5 text-xs sm:grid-cols-2">
              <div className="rounded-lg bg-rose-500/10 px-2.5 py-1.5 text-rose-200">
                ✕ {p.example_wrong}
              </div>
              <div className="rounded-lg bg-emerald-500/10 px-2.5 py-1.5 text-emerald-200">
                ✓ {p.example_right}
              </div>
            </div>
            <div className="text-muted flex gap-4 text-[11px]">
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
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            На черзі (для наступних фаз)
          </h3>
          {data.watching.map((p) => (
            <div
              key={p.id}
              className="card flex items-center justify-between gap-3 p-3.5"
            >
              <div>
                <div className="text-sm font-medium">{p.title_uk}</div>
                <div className="text-muted text-xs">{p.example_right}</div>
              </div>
              <button
                type="button"
                onClick={() => void setStatus(p.id, "active")}
                className="btn-secondary shrink-0 px-2.5 py-1 text-xs"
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
          <h3 className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wider text-emerald-400">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Вирішені
          </h3>
          {data.resolved.map((p) => (
            <div
              key={p.id}
              className="card flex items-center justify-between gap-3 p-3 opacity-80"
            >
              <div className="text-xs">{p.title_uk}</div>
              <button
                type="button"
                onClick={() => void setStatus(p.id, "active")}
                className="text-xs text-sky-400 hover:underline"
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
