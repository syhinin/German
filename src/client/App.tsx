import { useCallback, useEffect, useState } from "react";
import {
  CalendarCheck,
  KeyRound,
  Radar,
  Repeat,
  Sparkles,
} from "lucide-react";
import {
  apiFetch,
  onUnauthorized,
  setStoredPin,
} from "./lib/api";
import { isInsideTelegram } from "./lib/telegram";
import { TodayView } from "./views/TodayView";
import { SessionView } from "./views/SessionView";
import { FsrsView } from "./views/FsrsView";
import { RadarView } from "./views/RadarView";
import { StudioView } from "./views/StudioView";
import type {
  Scenario,
  SplitPart,
  StudySession,
  TodayPayload,
  UserProfile,
} from "../shared/types";

type NavRoute = "today" | "fsrs" | "radar" | "studio" | "session";

export function App() {
  const [route, setRoute] = useState<NavRoute>("today");
  const [todayData, setTodayData] = useState<TodayPayload | null>(null);
  const [activeSession, setActiveSession] = useState<StudySession | null>(null);
  const [activeScenario, setActiveScenario] = useState<Scenario | null>(null);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [needsAuth, setNeedsAuth] = useState(false);
  const [pinInput, setPinInput] = useState("");
  const [error, setError] = useState<string | null>(null);

  const loadToday = useCallback(async () => {
    setError(null);
    try {
      const data = await apiFetch<TodayPayload>("/api/today");
      setTodayData(data);
      setNeedsAuth(false);
    } catch (err) {
      if (err instanceof Error && err.message.includes("авторизація")) {
        setNeedsAuth(true);
      } else {
        setError(err instanceof Error ? err.message : "Помилка завантаження.");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    onUnauthorized(() => setNeedsAuth(true));
    void loadToday();
  }, [loadToday]);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setStoredPin(pinInput.trim());
    setLoading(true);
    await loadToday();
  };

  const handleStartSession = async (
    scenarioId?: string,
    splitPart: SplitPart = "full"
  ) => {
    setStarting(true);
    setError(null);
    try {
      const res = await apiFetch<{
        session: StudySession;
        scenario: Scenario | null;
      }>("/api/sessions", {
        method: "POST",
        body: JSON.stringify({ scenarioId, splitPart }),
      });
      setActiveSession(res.session);
      setActiveScenario(res.scenario);
      setRoute("session");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Не вдалося запустити сесію."
      );
    } finally {
      setStarting(false);
    }
  };

  const handleProfileSaved = (profile: UserProfile) => {
    setTodayData((prev) => (prev ? { ...prev, profile } : prev));
    void loadToday();
  };

  if (needsAuth) {
    return (
      <div className="flex min-h-screen items-center justify-center p-4">
        <form onSubmit={handleUnlock} className="card w-full max-w-sm space-y-4 p-6">
          <div className="flex items-center gap-2 text-sky-400">
            <KeyRound className="h-5 w-5" />
            <h1 className="text-lg font-bold text-white">DeutschSprint</h1>
          </div>
          <p className="text-muted text-sm">
            {isInsideTelegram()
              ? "Перевір налаштування ALLOWED_TELEGRAM_USER_ID або введи особистий PIN."
              : "Введи особистий PIN-код (APP_ACCESS_KEY) для доступу."}
          </p>
          <input
            type="password"
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value)}
            placeholder="PIN-код або токен"
            className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-sm outline-none focus:border-sky-400"
          />
          <button type="submit" className="btn-primary w-full py-2.5 text-sm">
            Увійти
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="mx-auto min-h-screen max-w-3xl px-3.5 pb-24 pt-4 sm:px-5">
      {/* Compact Brand Header */}
      <header className="mb-4 flex items-center justify-between">
        <button
          type="button"
          onClick={() => {
            setRoute("today");
            void loadToday();
          }}
          className="flex items-center gap-2 text-left"
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-500/20 text-sm font-bold text-sky-300">
            DE
          </div>
          <div>
            <div className="text-sm font-bold leading-tight">DeutschSprint</div>
            <div className="text-muted text-[11px] leading-tight">
              A2 → C1 · 30 хв/день
            </div>
          </div>
        </button>

        {isInsideTelegram() && (
          <span className="rounded-full bg-sky-500/15 px-2.5 py-0.5 text-[11px] font-medium text-sky-300">
            Telegram
          </span>
        )}
      </header>

      {error && (
        <div className="mb-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
          {error}
        </div>
      )}

      {loading || !todayData ? (
        <div className="card p-10 text-center text-sm text-slate-400">
          Завантажую DeutschSprint...
        </div>
      ) : route === "session" && activeSession ? (
        <SessionView
          session={activeSession}
          scenario={activeScenario}
          profile={todayData.profile}
          onSessionUpdate={(updated) => setActiveSession(updated)}
          onBack={() => {
            setRoute("today");
            void loadToday();
          }}
        />
      ) : route === "fsrs" ? (
        <FsrsView
          profile={todayData.profile}
          onStatsChanged={() => void loadToday()}
        />
      ) : route === "radar" ? (
        <RadarView />
      ) : route === "studio" ? (
        <StudioView
          profile={todayData.profile}
          onProfileSaved={handleProfileSaved}
        />
      ) : (
        <TodayView
          data={todayData}
          starting={starting}
          onStartSession={(scId, split) => void handleStartSession(scId, split)}
          onOpenFsrs={() => setRoute("fsrs")}
          onOpenRadar={() => setRoute("radar")}
          onOpenStudio={() => setRoute("studio")}
        />
      )}

      {/* Bottom Navigation */}
      <nav className="fixed bottom-0 left-0 right-0 z-20 border-t border-slate-800/80 bg-[#0b1120]/95 backdrop-blur-md">
        <div className="mx-auto grid max-w-3xl grid-cols-4 px-2 py-1.5">
          <NavButton
            active={route === "today" || route === "session"}
            icon={<CalendarCheck className="h-5 w-5" />}
            label="Сьогодні"
            onClick={() => {
              setRoute("today");
              void loadToday();
            }}
          />
          <NavButton
            active={route === "fsrs"}
            icon={<Repeat className="h-5 w-5" />}
            label="FSRS"
            badge={todayData?.dueCount}
            onClick={() => setRoute("fsrs")}
          />
          <NavButton
            active={route === "radar"}
            icon={<Radar className="h-5 w-5" />}
            label="Радар"
            onClick={() => setRoute("radar")}
          />
          <NavButton
            active={route === "studio"}
            icon={<Sparkles className="h-5 w-5" />}
            label="Студія"
            onClick={() => setRoute("studio")}
          />
        </div>
      </nav>
    </div>
  );
}

function NavButton({
  active,
  icon,
  label,
  badge,
  onClick,
}: {
  active: boolean;
  icon: React.ReactNode;
  label: string;
  badge?: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`relative flex flex-col items-center gap-0.5 rounded-xl py-1.5 text-[11px] font-medium transition ${
        active ? "text-sky-400" : "text-slate-400 hover:text-slate-200"
      }`}
    >
      <div className="relative">
        {icon}
        {badge !== undefined && badge > 0 && (
          <span className="absolute -right-2.5 -top-1 rounded-full bg-sky-500 px-1.5 text-[9px] font-bold text-white">
            {badge > 99 ? "99+" : badge}
          </span>
        )}
      </div>
      <span>{label}</span>
    </button>
  );
}
