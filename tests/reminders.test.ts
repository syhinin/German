import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../src/worker/index";
import type { AppEnv } from "../src/worker/types";
import { createMigratedTestDb } from "./helpers/sqlite-d1";
import { DEFAULT_REMINDER_SETTINGS } from "../src/shared/types";
import {
  evaluateUserReminders,
  getLocalClock,
  normalizeReminderSettings,
} from "../src/worker/lib/reminders";
import { handleScheduledReminder } from "../src/worker/routes/telegram";
import { seedNewMember } from "../src/worker/lib/seed";
import { GOOGLE_TTS_MONTHLY_LIMIT, getMonthKeyUtc } from "../src/worker/lib/tts-google";

const TEST_PIN = "test-reminders-pin-7777";
const TEST_BOT_TOKEN = "777:SYNTHETIC_BOT";
const TEST_WEBHOOK_SECRET = "synthetic-rem-secret";
const OWNER_TG_ID = "111000";
const BROTHER_TG_ID = "222000";

const headers = {
  "X-App-Pin": TEST_PIN,
  "Content-Type": "application/json",
};

const dummyCtx = {
  waitUntil: () => {},
  passThroughOnException: () => {},
  props: {},
} as unknown as ExecutionContext;

function makeEnv(db: D1Database, overrides: Partial<AppEnv> = {}): AppEnv {
  return {
    DB: db,
    AI: undefined as unknown as Ai,
    APP_ACCESS_KEY: TEST_PIN,
    TELEGRAM_BOT_TOKEN: TEST_BOT_TOKEN,
    TELEGRAM_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
    ALLOWED_TELEGRAM_USER_ID: OWNER_TG_ID,
    APP_PUBLIC_URL: "https://example.test",
    ...overrides,
  } as AppEnv;
}

function callWorker(
  env: AppEnv,
  urlPath: string,
  init?: RequestInit
): Promise<Response> {
  return Promise.resolve(
    worker.fetch(new Request(`https://example.test${urlPath}`, init), env, dummyCtx)
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Per-user reminders pure engine (unit)", () => {
  it("defaults all reminder types to enabled for legacy empty profiles", () => {
    const r = normalizeReminderSettings("{}");
    expect(r).toEqual(DEFAULT_REMINDER_SETTINGS);
    expect(r.enabled).toBe(true);
    expect(r.morning_enabled).toBe(true);
    expect(r.evening_enabled).toBe(true);
    expect(r.monthly_enabled).toBe(true);
    expect(r.tts_alerts_enabled).toBe(true);
    expect(r.days_of_week).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("handles DST timezone conversion for Berlin and Kyiv", () => {
    // Winter: UTC+1 in Berlin (07:00 UTC -> 08:00 Berlin, 09:00 Kyiv)
    const winter = getLocalClock(new Date("2026-12-30T07:05:00Z"), "Europe/Berlin");
    expect(winter.slot).toBe("08:00");
    expect(winter.isoDow).toBe(3); // Wednesday
    expect(winter.daysLeftInMonth).toBe(1);

    const kyivWinter = getLocalClock(new Date("2026-12-30T07:05:00Z"), "Europe/Kyiv");
    expect(kyivWinter.slot).toBe("09:00");

    // Summer: UTC+2 in Berlin (06:15 UTC -> 08:00 Berlin slot)
    const summer = getLocalClock(new Date("2026-07-15T06:15:00Z"), "Europe/Berlin");
    expect(summer.slot).toBe("08:00");
  });

  it("respects master toggle, per-type toggles, weekdays, dedup, and standalone monthly nudge", () => {
    const morningNow = new Date("2026-12-30T07:00:00Z"); // 08:00 Berlin, Wed, 1 day left
    const eveningNow = new Date("2026-12-30T19:00:00Z"); // 20:00 Berlin, Wed, 1 day left

    // Master off blocks ALL types including monthly
    const allOff = evaluateUserReminders({
      settings: { ...DEFAULT_REMINDER_SETTINGS, enabled: false },
      state: {},
      now: eveningNow,
      dueCount: 5,
      fsrsDoneToday: false,
      dialogueDoneToday: false,
      monthlyCompleted: false,
    });
    expect(allOff.sendMorning).toBe(false);
    expect(allOff.sendEvening).toBe(false);
    expect(allOff.sendMonthly).toBe(false);

    // Standalone monthly reminder fires even when daily evening reminders are OFF
    const monthlyOnly = evaluateUserReminders({
      settings: { ...DEFAULT_REMINDER_SETTINGS, evening_enabled: false, monthly_enabled: true },
      state: {},
      now: eveningNow,
      dueCount: 5,
      fsrsDoneToday: false,
      dialogueDoneToday: false,
      monthlyCompleted: false,
    });
    expect(monthlyOnly.sendEvening).toBe(false);
    expect(monthlyOnly.sendMonthly).toBe(true);

    // Dedup prevents double send on same day/month
    const deduped = evaluateUserReminders({
      settings: DEFAULT_REMINDER_SETTINGS,
      state: { lastMorningDate: "2026-12-30" },
      now: morningNow,
      dueCount: 5,
      fsrsDoneToday: false,
      dialogueDoneToday: false,
      monthlyCompleted: false,
    });
    expect(deduped.sendMorning).toBe(false);

    // Day-of-week filter skips Wed (3) if excluded
    const wrongDay = evaluateUserReminders({
      settings: { ...DEFAULT_REMINDER_SETTINGS, days_of_week: [1, 2, 4, 5] },
      state: {},
      now: morningNow,
      dueCount: 5,
      fsrsDoneToday: false,
      dialogueDoneToday: false,
      monthlyCompleted: false,
    });
    expect(wrongDay.sendMorning).toBe(false);
  });
});

describe("Per-user reminders API, scheduler, Telegram commands & TTS alerts (SQLite D1)", () => {
  it("isolates settings per user, dispatches custom schedules, deduplicates, and suppresses disabled TTS alerts", async () => {
    const { db, sqlite } = createMigratedTestDb();
    const sent: Array<{ chat_id: string; text: string }> = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/sendMessage")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          chat_id: string | number;
          text: string;
        };
        sent.push({ chat_id: String(body.chat_id), text: body.text });
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response("unexpected", { status: 500 });
    });

    try {
      const env = makeEnv(db, { GOOGLE_TTS_API_KEY: "synthetic-google-key" });

      // Seed owner + brother with Telegram chat IDs
      const ownerToday = (await (await callWorker(env, "/api/today", { headers })).json()) as {
        profile: { reminders: { enabled: boolean; morning_enabled: boolean } };
      };
      expect(ownerToday.profile.reminders.enabled).toBe(true);
      expect(ownerToday.profile.reminders.morning_enabled).toBe(true);

      await db
        .prepare(
          "UPDATE user_profile SET telegram_user_id = ?, telegram_chat_id = ? WHERE id = 'owner'"
        )
        .bind(OWNER_TG_ID, OWNER_TG_ID)
        .run();

      await seedNewMember(db, {
        userId: "tg_brother",
        displayName: "Брат",
        phase: 1,
        telegramUserId: BROTHER_TG_ID,
        telegramChatId: BROTHER_TG_ID,
      });

      // Owner turns OFF morning + TTS alerts, moves evening to 21:30 Berlin
      const patchRes = await callWorker(env, "/api/profile", {
        method: "PATCH",
        headers,
        body: JSON.stringify({
          reminders: {
            morning_enabled: false,
            evening_time: "21:30",
            tts_alerts_enabled: false,
          },
        }),
      });
      expect(patchRes.status).toBe(200);

      // Brother's row must stay untouched (defaults ON at 08:00 / 20:00)
      const brotherRow = await db
        .prepare("SELECT reminders_json FROM user_profile WHERE id = 'tg_brother'")
        .first<{ reminders_json: string }>();
      expect(normalizeReminderSettings(brotherRow?.reminders_json).morning_enabled).toBe(true);
      expect(normalizeReminderSettings(brotherRow?.reminders_json).evening_time).toBe("20:00");

      // 1) 08:00 Berlin (07:00 UTC): ONLY brother receives morning reminder
      sent.length = 0;
      const morningUtc = new Date("2026-12-30T07:00:00Z");
      await handleScheduledReminder(env, "*/30 * * * *", morningUtc);
      expect(sent).toHaveLength(1);
      expect(sent[0].chat_id).toBe(BROTHER_TG_ID);
      expect(sent[0].text).toContain("Добрий ранок");

      // Dedup: second run in same slot sends 0 messages
      sent.length = 0;
      await handleScheduledReminder(env, "*/30 * * * *", morningUtc);
      expect(sent).toHaveLength(0);

      // 2) 21:30 Berlin (20:30 UTC): ONLY owner receives evening + monthly reminder
      sent.length = 0;
      await handleScheduledReminder(env, "*/30 * * * *", new Date("2026-12-30T20:30:00Z"));
      expect(sent).toHaveLength(1);
      expect(sent[0].chat_id).toBe(OWNER_TG_ID);
      expect(sent[0].text).toContain("Вечірня сесія");
      expect(sent[0].text).toContain("місячний чекпоінт");

      // 3) Telegram /reminders off & /reminders on only toggle calling user
      await callWorker(env, "/webhook/telegram", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Telegram-Bot-Api-Secret-Token": TEST_WEBHOOK_SECRET,
        },
        body: JSON.stringify({
          message: {
            chat: { id: Number(BROTHER_TG_ID) },
            from: { id: Number(BROTHER_TG_ID), first_name: "Брат" },
            text: "/reminders off",
          },
        }),
      });
      const bAfterOff = await db
        .prepare("SELECT reminders_json FROM user_profile WHERE id = 'tg_brother'")
        .first<{ reminders_json: string }>();
      expect(normalizeReminderSettings(bAfterOff?.reminders_json).enabled).toBe(false);

      // Owner stays enabled
      const oAfterBrotherOff = await db
        .prepare("SELECT reminders_json FROM user_profile WHERE id = 'owner'")
        .first<{ reminders_json: string }>();
      expect(normalizeReminderSettings(oAfterBrotherOff?.reminders_json).enabled).toBe(true);

      // 4) Owner TTS quota alert suppressed because tts_alerts_enabled=false
      sent.length = 0;
      const monthKey = getMonthKeyUtc();
      await db
        .prepare(
          `INSERT INTO tts_monthly_usage (month_key, chars_used, chars_limit, warned_80, warned_100, updated_at)
           VALUES (?, ?, ?, 1, 0, ?)`
        )
        .bind(monthKey, GOOGLE_TTS_MONTHLY_LIMIT, GOOGLE_TTS_MONTHLY_LIMIT, new Date().toISOString())
        .run();

      const ttsRes = await callWorker(env, "/api/voice/tts", {
        method: "POST",
        headers,
        body: JSON.stringify({ text: "Das wird blockiert." }),
      });
      expect(ttsRes.status).toBe(200);
      expect(((await ttsRes.json()) as { mode: string }).mode).toBe("limit_reached");
      expect(sent).toHaveLength(0);
    } finally {
      sqlite.close();
    }
  });
});
