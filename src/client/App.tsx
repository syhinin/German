import { useCallback, useEffect, useState } from "react";
import {
  BookOpen,
  CalendarCheck,
  GraduationCap,
  Headphones,
  KeyRound,
  Layers,
  Mic,
  Moon,
  Radar,
  Sparkles,
  Sun,
} from "lucide-react";
import { ApiError, apiFetch, onUnauthorized, setStoredPin } from "./lib/api";
import { onTtsNotice } from "./lib/audio";
import {
  getInitialTheme,
  isInsideTelegram,
  toggleTheme,
  type AppTheme,
} from "./lib/telegram";
import { TodayView } from "./views/TodayView";
import { SessionView } from "./views/SessionView";
import { FsrsView } from "./views/FsrsView";
import { RadarView } from "./views/RadarView";
import { StudioView } from "./views/StudioView";
import { MonologueView } from "./views/MonologueView";
import { ListeningView } from "./views/ListeningView";
import { PracticeC1View } from "./views/PracticeC1View";
import { InteractiveTutorial } from "./components/InteractiveTutorial";
import { WordLookupProvider } from "./components/WordLookupProvider";
import { getTutorialStorageKey } from "./lib/tutorial-data";
import type {
  Scenario,
  SplitPart,
  StudySession,
  TodayPayload,
  UserProfile,
} from "../shared/types";

type NavRoute =
  | "today"
  | "monologue"
  | "listening"
  | "practice"
  | "fsrs"
  | "radar"
  | "studio"
  | "session";

export function App() {
  const [route, setRoute] = useState<NavRoute>("today");
  const [radarInitialTab, setRadarInitialTab] = useState<"radar" | "monthly">("radar");
  const [theme, setTheme] = useState<AppTheme>(() => getInitialTheme());
  const [todayData, setTodayData] = useState<TodayPayload | null>(null);
  const [activeSession, setActiveSession] = useState<StudySession | null>(null);
  const [activeScenario, setActiveScenario] = useState<Scenario | null>(null);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [needsAuth, setNeedsAuth] = useState(false);
  const [authMessage, setAuthMessage] = useState<string | null>(null);
  const [pinInput, setPinInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [ttsNotice, setTtsNotice] = useState<string | null>(null);
  const [showTutorial, setShowTutorial] = useState(false);
  const [tutorialCheckedFor, setTutorialCheckedFor] = useState<string | null>(null);

  const loadToday = useCallback(async () => {
    setError(null);
    try {
      const data = await apiFetch<TodayPayload>("/api/today");
      setTodayData(data);
      setNeedsAuth(false);
      setAuthMessage(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setNeedsAuth(true);
        setAuthMessage(err.message);
      } else if (err instanceof Error && err.message.includes("авторизація")) {
        setNeedsAuth(true);
      } else {
        setError(err instanceof Error ? err.message : "Помилка завантаження.");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    onUnauthorized((_code, message) => {
      setNeedsAuth(true);
      if (message) setAuthMessage(message);
    });
    const unsubscribeTts = onTtsNotice((msg) => setTtsNotice(msg));
    void loadToday();
    return unsubscribeTts;
  }, [loadToday]);

  useEffect(() => {
    const profileId = todayData?.profile.id;
    if (!profileId || tutorialCheckedFor === profileId) return;
    setTutorialCheckedFor(profileId);
    try {
      const done = localStorage.getItem(getTutorialStorageKey(profileId));
      if (!done) {
        setShowTutorial(true);
      }
    } catch {
      // ignore storage errors
    }
  }, [todayData?.profile.id, tutorialCheckedFor]);

  const handleCloseTutorial = () => {
    setShowTutorial(false);
    const profileId = todayData?.profile.id;
    if (profileId) {
      try {
        localStorage.setItem(getTutorialStorageKey(profileId), "1");
      } catch {
        // ignore storage errors
      }
    }
  };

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

  const handleDueCountSync = useCallback((dueCount: number) => {
    setTodayData((prev) =>
      prev && prev.dueCount !== dueCount ? { ...prev, dueCount } : prev
    );
  }, []);

  if (needsAuth) {
    const insideTg = isInsideTelegram();
    return (
      <div className="flex min-h-screen items-center justify-center p-4">
        {insideTg ? (
          <div className="card w-full max-w-sm space-y-4 p-6">
            <div className="flex items-center gap-2.5">
              <div
                className="flex h-9 w-9 items-center justify-center rounded-xl"
                style={{
                  backgroundColor: "var(--accent-soft)",
                  color: "var(--accent-text)",
                }}
              >
                <KeyRound className="h-5 w-5" />
              </div>
              <h1 className="text-lg font-bold" style={{ color: "var(--text-primary)" }}>
                DeutschSprint
              </h1>
            </div>
            <p className="text-secondary text-sm leading-relaxed">
              {authMessage ||
                "Доступ лише за запрошенням. Перейди за особистим посиланням від власника у Telegram-боті."}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="btn-primary w-full py-2.5 text-sm"
            >
              Оновити
            </button>
          </div>
        ) : (
          <form onSubmit={handleUnlock} className="card w-full max-w-sm space-y-4 p-6">
            <div className="flex items-center gap-2.5">
              <div
                className="flex h-9 w-9 items-center justify-center rounded-xl"
                style={{
                  backgroundColor: "var(--accent-soft)",
                  color: "var(--accent-text)",
                }}
              >
                <KeyRound className="h-5 w-5" />
              </div>
              <h1 className="text-lg font-bold" style={{ color: "var(--text-primary)" }}>
                DeutschSprint
              </h1>
            </div>
            <p className="text-secondary text-sm leading-relaxed">
              Введи особистий PIN-код (APP_ACCESS_KEY) для доступу.
            </p>
            <input
              type="password"
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              placeholder="PIN-код або токен"
              className="input-field w-full px-3.5 py-2.5 text-sm"
            />
            <button type="submit" className="btn-primary w-full py-2.5 text-sm">
              Увійти
            </button>
          </form>
        )}
      </div>
    );
  }

  return (
    <WordLookupProvider
      profile={todayData?.profile ?? null}
      onCardSaved={() => void loadToday()}
    >
      <div className="mx-auto min-h-screen max-w-3xl px-3.5 pb-24 pt-4 sm:px-5">
      {/* Clean Brand Header */}
      <header className="mb-5 flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            setRoute("today");
            void loadToday();
          }}
          className="flex items-center gap-2.5 text-left"
        >
          <div
            className="flex h-9 w-9 items-center justify-center rounded-xl text-xs font-extrabold tracking-tight"
            style={{
              backgroundColor: "var(--accent)",
              color: "#ffffff",
            }}
          >
            DE
          </div>
          <div>
            <div
              className="text-sm font-bold leading-tight"
              style={{ color: "var(--text-primary)" }}
            >
              DeutschSprint
            </div>
            <div className="text-muted text-[11px] leading-tight">
              A2 → C1<span className="hidden sm:inline"> · 30 хв/день</span>
            </div>
          </div>
        </button>

        <div className="flex items-center gap-1.5 sm:gap-2">
          {todayData?.profile.role === "member" && (
            <span className="badge-success inline-flex max-w-[90px] truncate rounded-full px-2.5 py-0.5 text-[11px] font-semibold">
              {todayData.profile.display_name}
            </span>
          )}
          <button
            type="button"
            onClick={() => setShowTutorial(true)}
            className="flex h-9 items-center gap-1 rounded-xl px-2.5 text-xs font-semibold transition sm:gap-1.5"
            style={{
              backgroundColor: showTutorial ? "var(--accent-soft)" : "var(--bg-card)",
              color: showTutorial ? "var(--accent-text)" : "var(--text-primary)",
              border: `1px solid ${
                showTutorial ? "var(--accent-border)" : "var(--border-strong)"
              }`,
            }}
            title="Інтерактивний туторіал"
          >
            <BookOpen className="h-3.5 w-3.5" style={{ color: "var(--accent)" }} />
            <span>Туторіал</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setRadarInitialTab("radar");
              setRoute("radar");
            }}
            className="flex h-9 items-center gap-1 rounded-xl px-2.5 text-xs font-semibold transition sm:gap-1.5"
            style={{
              backgroundColor:
                route === "radar" ? "var(--warning-bg)" : "var(--bg-card)",
              color:
                route === "radar" ? "var(--warning-text)" : "var(--text-primary)",
              border: `1px solid ${
                route === "radar" ? "var(--warning-border)" : "var(--border-strong)"
              }`,
            }}
            title="Радар фосилізації"
          >
            <Radar className="h-3.5 w-3.5" style={{ color: "var(--warning-solid)" }} />
            <span>Радар</span>
          </button>
          <button
            type="button"
            onClick={() => setRoute("studio")}
            className="flex h-9 items-center gap-1 rounded-xl px-2.5 text-xs font-semibold transition sm:gap-1.5"
            style={{
              backgroundColor:
                route === "studio" ? "var(--accent-soft)" : "var(--bg-card)",
              color:
                route === "studio" ? "var(--accent-text)" : "var(--text-primary)",
              border: `1px solid ${
                route === "studio" ? "var(--accent-border)" : "var(--border-strong)"
              }`,
            }}
            title="Контент-студія та запрошення"
          >
            <Sparkles className="h-3.5 w-3.5" style={{ color: "var(--accent)" }} />
            <span>Студія</span>
          </button>
          <button
            type="button"
            onClick={() => setTheme((prev) => toggleTheme(prev))}
            className="btn-secondary flex h-9 w-9 items-center justify-center rounded-xl"
            aria-label={theme === "dark" ? "Світла тема" : "Темна тема"}
            title={theme === "dark" ? "Увімкнути світлу тему" : "Увімкнути темну тему"}
          >
            {theme === "dark" ? (
              <Sun className="h-4 w-4" style={{ color: "var(--warning-solid)" }} />
            ) : (
              <Moon className="h-4 w-4" style={{ color: "var(--text-secondary)" }} />
            )}
          </button>
        </div>
      </header>

      {ttsNotice && (
        <div className="badge-warning mb-4 flex items-start justify-between gap-3 rounded-xl px-3.5 py-2.5 text-xs font-medium">
          <span>{ttsNotice}</span>
          <button
            type="button"
            onClick={() => setTtsNotice(null)}
            className="shrink-0 font-bold opacity-75 hover:opacity-100"
            aria-label="Закрити сповіщення"
          >
            ✕
          </button>
        </div>
      )}

      {error && (
        <div className="badge-danger mb-4 rounded-xl px-3.5 py-2.5 text-xs font-medium">
          {error}
        </div>
      )}

      {loading || !todayData ? (
        <div className="card text-secondary p-10 text-center text-sm">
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
      ) : route === "monologue" ? (
        <MonologueView profile={todayData.profile} />
      ) : route === "listening" ? (
        <ListeningView profile={todayData.profile} />
      ) : route === "practice" ? (
        <PracticeC1View
          profile={todayData.profile}
          onCardAdded={() => void loadToday()}
        />
      ) : route === "fsrs" ? (
        <FsrsView
          profile={todayData.profile}
          externalDueCount={todayData.dueCount}
          onDueCountSync={handleDueCountSync}
          onStatsChanged={() => void loadToday()}
        />
      ) : route === "radar" ? (
        <RadarView
          profile={todayData.profile}
          initialTab={radarInitialTab}
          onOpenStudio={() => setRoute("studio")}
        />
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
          onOpenRadar={() => {
            setRadarInitialTab("radar");
            setRoute("radar");
          }}
          onOpenMonthly={() => {
            setRadarInitialTab("monthly");
            setRoute("radar");
          }}
          onOpenStudio={() => setRoute("studio")}
          onOpenMonologue={() => setRoute("monologue")}
          onOpenListening={() => setRoute("listening")}
          onOpenPractice={() => setRoute("practice")}
        />
      )}

      {showTutorial && todayData && (
        <InteractiveTutorial
          profile={todayData.profile}
          onClose={handleCloseTutorial}
          onFinish={() => {
            handleCloseTutorial();
            setRoute("today");
            void loadToday();
          }}
        />
      )}

      {/* Bottom Navigation */}
      <nav
        className="fixed bottom-0 left-0 right-0 z-20 backdrop-blur-md"
        style={{
          backgroundColor: "var(--bg-nav)",
          borderTop: "1px solid var(--border-subtle)",
        }}
      >
        <div className="mx-auto grid max-w-3xl grid-cols-5 px-1.5 py-1.5">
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
            active={route === "monologue"}
            icon={<Mic className="h-5 w-5" />}
            label="Монолог"
            onClick={() => setRoute("monologue")}
          />
          <NavButton
            active={route === "listening"}
            icon={<Headphones className="h-5 w-5" />}
            label="Слухання"
            onClick={() => setRoute("listening")}
          />
          <NavButton
            active={route === "practice"}
            icon={<GraduationCap className="h-5 w-5" />}
            label={
              todayData?.profile.phase === 0
                ? "Вправи B1"
                : todayData?.profile.phase === 1
                ? "Вправи B2"
                : todayData?.profile.phase === 2
                ? "Вправи C1"
                : "Вправи"
            }
            onClick={() => setRoute("practice")}
          />
          <NavButton
            active={route === "fsrs"}
            icon={<Layers className="h-5 w-5" />}
            label="Картки"
            badge={todayData?.dueCount}
            onClick={() => setRoute("fsrs")}
          />
        </div>
      </nav>
    </div>
    </WordLookupProvider>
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
      className="relative flex flex-col items-center gap-0.5 rounded-xl py-1.5 text-[11px] transition-colors"
      style={{
        color: active ? "var(--accent-text)" : "var(--text-muted)",
        backgroundColor: active ? "var(--accent-soft)" : "transparent",
        fontWeight: active ? 600 : 500,
      }}
    >
      <div className="relative">
        {icon}
        {badge !== undefined && badge > 0 && (
          <span
            className="absolute -right-2.5 -top-1 rounded-full px-1.5 text-[9px] font-bold text-white"
            style={{ backgroundColor: "var(--accent)" }}
          >
            {badge > 99 ? "99+" : badge}
          </span>
        )}
      </div>
      <span>{label}</span>
    </button>
  );
}
