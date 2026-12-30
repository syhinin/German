import { getTelegramInitData } from "./telegram";

const PIN_STORAGE_KEY = "deutsch_sprint_pin";

export function getStoredPin(): string {
  try {
    return localStorage.getItem(PIN_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

export function setStoredPin(pin: string): void {
  try {
    if (pin) {
      localStorage.setItem(PIN_STORAGE_KEY, pin);
    } else {
      localStorage.removeItem(PIN_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

let unauthorizedListener: ((code?: string, message?: string) => void) | null = null;
export function onUnauthorized(
  cb: (code?: string, message?: string) => void
): void {
  unauthorizedListener = cb;
}

export function getAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  const initData = getTelegramInitData();
  if (initData) {
    // Inside Telegram Mini App, authenticate strictly by Telegram identity — never attach stored web PIN
    headers["X-Telegram-Init-Data"] = initData;
    return headers;
  }
  const pin = getStoredPin();
  if (pin) {
    headers["X-App-Pin"] = pin;
  }
  return headers;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers: Record<string, string> = {
    ...getAuthHeaders(),
    ...(options.headers as Record<string, string> | undefined),
  };

  if (options.body && !(options.body instanceof FormData) && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }

  const res = await fetch(path, { ...options, headers });

  if (res.status === 401) {
    const errBody = (await res.json().catch(() => ({}))) as {
      error?: string;
      code?: string;
    };
    const code = errBody.code ?? "UNAUTHORIZED";
    const msg = errBody.error ?? "Потрібна авторизація.";
    unauthorizedListener?.(code, msg);
    throw new ApiError(msg, 401, code);
  }

  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(
      errBody.error ?? `Помилка запиту (${res.status})`,
      res.status
    );
  }

  return (await res.json()) as T;
}
