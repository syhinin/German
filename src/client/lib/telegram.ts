export type AppTheme = "light" | "dark";

const THEME_STORAGE_KEY = "deutsch_sprint_theme";

interface TelegramWebApp {
  initData?: string;
  colorScheme?: "light" | "dark";
  ready: () => void;
  expand: () => void;
  HapticFeedback?: {
    impactOccurred: (style: "light" | "medium" | "heavy") => void;
    notificationOccurred: (type: "error" | "success" | "warning") => void;
  };
}

declare global {
  interface Window {
    Telegram?: {
      WebApp?: TelegramWebApp;
    };
  }
}

export function getTelegramWebApp(): TelegramWebApp | null {
  return window.Telegram?.WebApp ?? null;
}

export function getTelegramInitData(): string {
  return getTelegramWebApp()?.initData ?? "";
}

export function isInsideTelegram(): boolean {
  return Boolean(getTelegramInitData());
}

export function getInitialTheme(): AppTheme {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "light" || saved === "dark") {
      return saved;
    }
  } catch {
    // ignore storage errors
  }

  if (isInsideTelegram()) {
    return getTelegramWebApp()?.colorScheme === "dark" ? "dark" : "light";
  }

  return "light";
}

export function applyTheme(theme: AppTheme): void {
  if (theme === "dark") {
    document.documentElement.classList.add("dark");
  } else {
    document.documentElement.classList.remove("dark");
  }
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // ignore storage errors
  }
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute("content", theme === "dark" ? "#0b1120" : "#f5f7fb");
  }
}

export function toggleTheme(current: AppTheme): AppTheme {
  const next: AppTheme = current === "dark" ? "light" : "dark";
  applyTheme(next);
  return next;
}

export function initTelegramApp(): void {
  const theme = getInitialTheme();
  applyTheme(theme);

  const tg = getTelegramWebApp();
  if (!tg) return;
  try {
    tg.ready();
    tg.expand();
  } catch {
    // ignore outside Telegram WebView
  }
}

export function hapticTap(style: "light" | "medium" = "light"): void {
  try {
    getTelegramWebApp()?.HapticFeedback?.impactOccurred(style);
  } catch {
    // no-op
  }
}

export function hapticNotify(type: "success" | "error" | "warning"): void {
  try {
    getTelegramWebApp()?.HapticFeedback?.notificationOccurred(type);
  } catch {
    // no-op
  }
}
