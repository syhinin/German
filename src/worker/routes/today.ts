import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv, AppVariables } from "../types";
import {
  ALL_TTS_VOICE_IDS,
  type DayRhythmItem,
  type Phase,
  type TodayPayload,
} from "../../shared/types";
import {
  getActivePatterns,
  getAllScenariosForPhase,
  getDueCardCount,
  getIsoDateUtc,
  getIsoDayOfWeek,
  getLatestSessionForDate,
  getUserProfile,
} from "../lib/db-helpers";
import {
  normalizeReminderSettings,
  ReminderSettingsSchema,
} from "../lib/reminders";

export const todayRoutes = new Hono<{
  Bindings: AppEnv;
  Variables: AppVariables;
}>();

const WEEKDAY_SHORT_UK = ["Нд", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];

function getCurrentWeekDates(today: Date): string[] {
  const dow = getIsoDayOfWeek(today); // 1..7 (Mon..Sun)
  const monday = new Date(today);
  monday.setUTCDate(today.getUTCDate() - (dow - 1));
  const dates: string[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(monday);
    d.setUTCDate(monday.getUTCDate() + i);
    dates.push(getIsoDateUtc(d));
  }
  return dates;
}

todayRoutes.get("/today", async (c) => {
  const db = c.env.DB;
  const userId = c.get("userId");
  const now = new Date();
  const todayDate = getIsoDateUtc(now);
  const dayOfWeek = getIsoDayOfWeek(now);
  const weekDates = getCurrentWeekDates(now);

  const [profile, activePatterns, dueCount, session] = await Promise.all([
    getUserProfile(db, userId),
    getActivePatterns(db, userId),
    getDueCardCount(db, userId),
    getLatestSessionForDate(db, userId, todayDate),
  ]);

  const phaseScenarios = await getAllScenariosForPhase(db, profile.phase, userId);

  // Pick today's recommended scenario: exact day match, else least used in phase
  const targetDay = dayOfWeek === 7 ? 6 : dayOfWeek;
  const scenario =
    (session?.scenario_id
      ? phaseScenarios.find((s) => s.id === session.scenario_id)
      : undefined) ??
    phaseScenarios.find((s) => s.day_of_week === targetDay) ??
    phaseScenarios[0] ??
    null;

  // Weekly rhythm: count distinct days with at least one completed session or fsrs review >= 3
  const { results: weekSessionRows } = await db
    .prepare(
      `SELECT DISTINCT session_date FROM sessions
       WHERE user_id = ? AND session_date >= ? AND session_date <= ?
         AND (status = 'completed' OR (dialogue_done = 1 AND repair_done = 1) OR fsrs_done = 1)`
    )
    .bind(userId, weekDates[0], weekDates[6])
    .all<{ session_date: string }>();

  const completedSet = new Set(weekSessionRows.map((r) => r.session_date));

  const reviewedTodayRow = await db
    .prepare(
      `SELECT COUNT(*) as cnt FROM fsrs_review_logs
       WHERE user_id = ? AND reviewed_at >= ?`
    )
    .bind(userId, `${todayDate}T00:00:00.000Z`)
    .first<{ cnt: number }>();

  const weeklyDays: DayRhythmItem[] = weekDates.map((dateStr) => {
    const d = new Date(`${dateStr}T00:00:00Z`);
    return {
      date: dateStr,
      label: WEEKDAY_SHORT_UK[d.getUTCDay()],
      completed: completedSet.has(dateStr),
      isToday: dateStr === todayDate,
    };
  });

  const payload: TodayPayload = {
    profile,
    todayDate,
    dayOfWeek,
    dueCount,
    reviewedToday: reviewedTodayRow?.cnt ?? 0,
    weeklyCompleted: completedSet.size,
    weeklyDays,
    activePatterns,
    scenario,
    phaseScenarios,
    session,
    aiStatus: {
      aiBound: Boolean(c.env.AI),
      googleTtsConfigured: Boolean(c.env.GOOGLE_TTS_API_KEY),
      azureTtsConfigured: Boolean(c.env.AZURE_SPEECH_KEY && c.env.AZURE_SPEECH_REGION),
      telegramConfigured: Boolean(c.env.TELEGRAM_BOT_TOKEN),
    },
  };

  return c.json(payload);
});

const ProfilePatchSchema = z.object({
  display_name: z.string().min(1).max(60).optional(),
  phase: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional(),
  target_exam: z.enum(["universal", "goethe", "telc"]).optional(),
  session_mode: z.enum(["20+10", "15+15", "30"]).optional(),
  speech_rate: z.number().min(0.75).max(1.3).optional(),
  show_hints: z.boolean().optional(),
  interests: z.array(z.string().min(1).max(60)).min(1).max(8).optional(),
  weekly_goal: z.number().int().min(3).max(7).optional(),
  tts_voice: z.enum(ALL_TTS_VOICE_IDS).optional(),
  reminders: ReminderSettingsSchema.partial().optional(),
});

todayRoutes.patch("/profile", async (c) => {
  const userId = c.get("userId");
  const body = await c.req.json();
  const parsed = ProfilePatchSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: "Некоректні налаштування профілю.", details: parsed.error.flatten() },
      400
    );
  }

  const current = await getUserProfile(c.env.DB, userId);
  const next = {
    display_name: parsed.data.display_name?.trim() || current.display_name,
    phase: parsed.data.phase ?? current.phase,
    target_exam: parsed.data.target_exam ?? current.target_exam,
    session_mode: parsed.data.session_mode ?? current.session_mode,
    speech_rate: parsed.data.speech_rate ?? current.speech_rate,
    show_hints:
      parsed.data.show_hints !== undefined
        ? parsed.data.show_hints
          ? 1
          : 0
        : current.show_hints
        ? 1
        : 0,
    interests_json: JSON.stringify(parsed.data.interests ?? current.interests),
    weekly_goal: parsed.data.weekly_goal ?? current.weekly_goal,
    tts_voice: parsed.data.tts_voice ?? current.tts_voice,
    reminders_json: JSON.stringify(
      parsed.data.reminders
        ? normalizeReminderSettings(parsed.data.reminders, current.reminders)
        : current.reminders
    ),
    updated_at: new Date().toISOString(),
  };

  await c.env.DB.prepare(
    `UPDATE user_profile
     SET display_name = ?, phase = ?, target_exam = ?, session_mode = ?, speech_rate = ?, show_hints = ?,
         interests_json = ?, weekly_goal = ?, tts_voice = ?, reminders_json = ?, updated_at = ?
     WHERE id = ?`
  )
    .bind(
      next.display_name,
      next.phase,
      next.target_exam,
      next.session_mode,
      next.speech_rate,
      next.show_hints,
      next.interests_json,
      next.weekly_goal,
      next.tts_voice,
      next.reminders_json,
      next.updated_at,
      userId
    )
    .run();

  const updated = await getUserProfile(c.env.DB, userId);
  return c.json({ profile: updated });
});

todayRoutes.get("/scenarios", async (c) => {
  const phaseParam = c.req.query("phase");
  const userId = c.get("userId");
  const profile = await getUserProfile(c.env.DB, userId);
  const phase: Phase =
    phaseParam === "0" || phaseParam === "1" || phaseParam === "2"
      ? (Number(phaseParam) as Phase)
      : profile.phase;

  const scenarios = await getAllScenariosForPhase(c.env.DB, phase, userId);
  return c.json({ phase, scenarios });
});
