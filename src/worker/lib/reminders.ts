import { z } from "zod";
import {
  DEFAULT_REMINDER_SETTINGS,
  REMINDER_TIMEZONES,
  type ReminderSettings,
} from "../../shared/types";

const TIME_SLOT_RE = /^([01]\d|2[0-3]):(00|30)$/;
const ALLOWED_TZ_SET = new Set<string>(REMINDER_TIMEZONES.map((t) => t.value));

export const ReminderSettingsSchema = z.object({
  enabled: z.boolean(),
  morning_enabled: z.boolean(),
  morning_time: z.string().regex(TIME_SLOT_RE),
  evening_enabled: z.boolean(),
  evening_time: z.string().regex(TIME_SLOT_RE),
  monthly_enabled: z.boolean(),
  monthly_days_before_end: z.number().int().min(1).max(5),
  tts_alerts_enabled: z.boolean(),
  days_of_week: z
    .array(z.number().int().min(1).max(7))
    .transform((arr) => Array.from(new Set(arr)).sort((a, b) => a - b)),
  timezone: z.string().refine((tz) => {
    if (ALLOWED_TZ_SET.has(tz)) return true;
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, "Unsupported timezone"),
});

export interface ReminderState {
  lastMorningDate?: string;
  lastEveningDate?: string;
  lastMonthlyMonth?: string;
}

export function normalizeReminderSettings(
  raw: unknown,
  base: ReminderSettings = DEFAULT_REMINDER_SETTINGS
): ReminderSettings {
  let obj: Record<string, unknown> = {};
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        obj = parsed as Record<string, unknown>;
      }
    } catch {
      obj = {};
    }
  } else if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    obj = raw as Record<string, unknown>;
  }

  const merged: ReminderSettings = {
    enabled: typeof obj.enabled === "boolean" ? obj.enabled : base.enabled,
    morning_enabled:
      typeof obj.morning_enabled === "boolean"
        ? obj.morning_enabled
        : base.morning_enabled,
    morning_time:
      typeof obj.morning_time === "string" && TIME_SLOT_RE.test(obj.morning_time)
        ? obj.morning_time
        : base.morning_time,
    evening_enabled:
      typeof obj.evening_enabled === "boolean"
        ? obj.evening_enabled
        : base.evening_enabled,
    evening_time:
      typeof obj.evening_time === "string" && TIME_SLOT_RE.test(obj.evening_time)
        ? obj.evening_time
        : base.evening_time,
    monthly_enabled:
      typeof obj.monthly_enabled === "boolean"
        ? obj.monthly_enabled
        : base.monthly_enabled,
    monthly_days_before_end:
      typeof obj.monthly_days_before_end === "number" &&
      Number.isInteger(obj.monthly_days_before_end) &&
      obj.monthly_days_before_end >= 1 &&
      obj.monthly_days_before_end <= 5
        ? obj.monthly_days_before_end
        : base.monthly_days_before_end,
    tts_alerts_enabled:
      typeof obj.tts_alerts_enabled === "boolean"
        ? obj.tts_alerts_enabled
        : base.tts_alerts_enabled,
    days_of_week: Array.isArray(obj.days_of_week)
      ? Array.from(
          new Set(
            obj.days_of_week.filter(
              (d): d is number =>
                typeof d === "number" && Number.isInteger(d) && d >= 1 && d <= 7
            )
          )
        ).sort((a, b) => a - b)
      : [...base.days_of_week],
    timezone: (() => {
      if (typeof obj.timezone !== "string") return base.timezone;
      try {
        new Intl.DateTimeFormat("en-US", { timeZone: obj.timezone });
        return obj.timezone;
      } catch {
        return base.timezone;
      }
    })(),
  };

  return merged;
}

export function parseReminderState(raw: unknown): ReminderState {
  if (typeof raw !== "string" || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const rec = parsed as Record<string, unknown>;
      return {
        lastMorningDate:
          typeof rec.lastMorningDate === "string" ? rec.lastMorningDate : undefined,
        lastEveningDate:
          typeof rec.lastEveningDate === "string" ? rec.lastEveningDate : undefined,
        lastMonthlyMonth:
          typeof rec.lastMonthlyMonth === "string" ? rec.lastMonthlyMonth : undefined,
      };
    }
  } catch {
    // ignore malformed state
  }
  return {};
}

export interface LocalClock {
  localDate: string; // YYYY-MM-DD
  localMonth: string; // YYYY-MM
  hour: number;
  minute: number;
  slot: string; // "HH:00" or "HH:30"
  isoDow: number; // 1=Mon..7=Sun
  daysLeftInMonth: number;
}

const WEEKDAY_TO_ISO: Record<string, number> = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 7,
};

export function getLocalClock(now: Date, timezone: string): LocalClock {
  let safeTz = timezone || DEFAULT_REMINDER_SETTINGS.timezone;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: safeTz });
  } catch {
    safeTz = DEFAULT_REMINDER_SETTINGS.timezone;
  }

  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: safeTz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  });

  const parts = fmt.formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const year = Number(get("year"));
  const month = Number(get("month"));
  const day = Number(get("day"));
  const rawHour = Number(get("hour"));
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(get("minute"));
  const weekday = get("weekday");
  const isoDow = WEEKDAY_TO_ISO[weekday] ?? 1;

  const slotMin = minute < 30 ? "00" : "30";
  const slot = `${String(hour).padStart(2, "0")}:${slotMin}`;
  const localMonth = `${year}-${String(month).padStart(2, "0")}`;
  const localDate = `${localMonth}-${String(day).padStart(2, "0")}`;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const daysLeftInMonth = Math.max(0, daysInMonth - day);

  return {
    localDate,
    localMonth,
    hour,
    minute,
    slot,
    isoDow,
    daysLeftInMonth,
  };
}

export interface ReminderDecision {
  sendMorning: boolean;
  sendEvening: boolean;
  sendMonthly: boolean;
  localDate: string;
  localMonth: string;
  slot: string;
}

export function evaluateUserReminders(opts: {
  settings: ReminderSettings;
  state: ReminderState;
  now: Date;
  dueCount: number;
  fsrsDoneToday: boolean;
  dialogueDoneToday: boolean;
  monthlyCompleted: boolean;
}): ReminderDecision {
  const clock = getLocalClock(opts.now, opts.settings.timezone);

  if (!opts.settings.enabled) {
    return {
      sendMorning: false,
      sendEvening: false,
      sendMonthly: false,
      localDate: clock.localDate,
      localMonth: clock.localMonth,
      slot: clock.slot,
    };
  }

  const inAllowedDay = opts.settings.days_of_week.includes(clock.isoDow);

  const sendMorning =
    opts.settings.morning_enabled &&
    inAllowedDay &&
    clock.slot === opts.settings.morning_time &&
    opts.state.lastMorningDate !== clock.localDate &&
    !(opts.dueCount === 0 && opts.fsrsDoneToday);

  const sendEvening =
    opts.settings.evening_enabled &&
    inAllowedDay &&
    clock.slot === opts.settings.evening_time &&
    opts.state.lastEveningDate !== clock.localDate &&
    !opts.dialogueDoneToday;

  const sendMonthly =
    opts.settings.monthly_enabled &&
    clock.daysLeftInMonth <= opts.settings.monthly_days_before_end &&
    clock.slot === opts.settings.evening_time &&
    opts.state.lastMonthlyMonth !== clock.localMonth &&
    !opts.monthlyCompleted;

  return {
    sendMorning,
    sendEvening,
    sendMonthly,
    localDate: clock.localDate,
    localMonth: clock.localMonth,
    slot: clock.slot,
  };
}

export function buildTimeSlotOptions(): Array<{ value: string; label: string }> {
  const out: Array<{ value: string; label: string }> = [];
  for (let h = 5; h <= 23; h++) {
    for (const m of ["00", "30"]) {
      const value = `${String(h).padStart(2, "0")}:${m}`;
      out.push({ value, label: value });
    }
  }
  return out;
}
