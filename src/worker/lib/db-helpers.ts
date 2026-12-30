import type {
  FossilizationPattern,
  FsrsCard,
  Phase,
  Scenario,
  SelfRepairItem,
  SessionMode,
  SplitPart,
  StudySession,
  TargetExam,
  TranscriptTurn,
  TtsVoice,
  UpgradeItem,
  UserProfile,
} from "../../shared/types";
import { normalizeReminderSettings } from "./reminders";

interface RawProfileRow {
  id: string;
  role: string;
  display_name: string;
  telegram_user_id: string | null;
  phase: number;
  target_exam: string;
  session_mode: string;
  speech_rate: number;
  show_hints: number;
  interests_json: string;
  weekly_goal: number;
  telegram_chat_id: string | null;
  tts_voice: string;
  reminders_json?: string;
  updated_at: string;
}

interface RawScenarioRow {
  id: string;
  phase: number;
  day_of_week: number;
  kind: string;
  title: string;
  topic_tag: string;
  ai_role: string;
  situation_uk: string;
  situation_de: string;
  system_prompt: string;
  target_connectors_json: string;
  hints_json: string;
  content_json: string;
  source: string;
  used_count: number;
  created_at: string;
}

interface RawSessionRow {
  id: string;
  session_date: string;
  split_part: string;
  phase: number;
  day_of_week: number;
  scenario_id: string | null;
  status: string;
  transcript_json: string;
  review_items_json: string;
  upgrades_json: string;
  duration_sec: number;
  fsrs_done: number;
  priming_done: number;
  dialogue_done: number;
  repair_done: number;
  upgrade_done: number;
  started_at: string;
  completed_at: string | null;
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function mapProfile(row: RawProfileRow): UserProfile {
  return {
    id: row.id,
    role: row.role === "owner" ? "owner" : "member",
    display_name: row.display_name || (row.id === "owner" ? "Власник" : "Учасник"),
    telegram_user_id: row.telegram_user_id ?? null,
    phase: row.phase as Phase,
    target_exam: row.target_exam as TargetExam,
    session_mode: row.session_mode as SessionMode,
    speech_rate: row.speech_rate,
    show_hints: Boolean(row.show_hints),
    interests: safeJsonParse<string[]>(row.interests_json, []),
    weekly_goal: row.weekly_goal,
    telegram_chat_id: row.telegram_chat_id,
    tts_voice: row.tts_voice as TtsVoice,
    reminders: normalizeReminderSettings(row.reminders_json),
    updated_at: row.updated_at,
  };
}

export function mapScenario(row: RawScenarioRow): Scenario {
  return {
    id: row.id,
    phase: row.phase as Phase,
    day_of_week: row.day_of_week,
    kind: row.kind as Scenario["kind"],
    title: row.title,
    topic_tag: row.topic_tag,
    ai_role: row.ai_role,
    situation_uk: row.situation_uk,
    situation_de: row.situation_de,
    system_prompt: row.system_prompt,
    target_connectors: safeJsonParse<string[]>(row.target_connectors_json, []),
    hints: safeJsonParse<string[]>(row.hints_json, []),
    content: safeJsonParse<Record<string, unknown>>(row.content_json, {}),
    source: row.source,
    used_count: row.used_count,
    created_at: row.created_at,
  };
}

export function mapSession(row: RawSessionRow): StudySession {
  return {
    id: row.id,
    session_date: row.session_date,
    split_part: row.split_part as SplitPart,
    phase: row.phase as Phase,
    day_of_week: row.day_of_week,
    scenario_id: row.scenario_id,
    status: row.status as StudySession["status"],
    transcript: safeJsonParse<TranscriptTurn[]>(row.transcript_json, []),
    review_items: safeJsonParse<SelfRepairItem[]>(row.review_items_json, []),
    upgrades: safeJsonParse<UpgradeItem[]>(row.upgrades_json, []),
    duration_sec: row.duration_sec,
    fsrs_done: Boolean(row.fsrs_done),
    priming_done: Boolean(row.priming_done),
    dialogue_done: Boolean(row.dialogue_done),
    repair_done: Boolean(row.repair_done),
    upgrade_done: Boolean(row.upgrade_done),
    started_at: row.started_at,
    completed_at: row.completed_at,
  };
}

export async function getUserProfile(
  db: D1Database,
  userId: string
): Promise<UserProfile> {
  const row = await db
    .prepare("SELECT * FROM user_profile WHERE id = ?")
    .bind(userId)
    .first<RawProfileRow>();
  if (!row) {
    throw new Error("Profile not found");
  }
  return mapProfile(row);
}

export async function getActivePatterns(
  db: D1Database,
  userId: string
): Promise<FossilizationPattern[]> {
  const { results } = await db
    .prepare(
      `SELECT * FROM fossilization_patterns
       WHERE user_id = ? AND status = 'active'
       ORDER BY COALESCE(priority_rank, 99) ASC, occurrences_30d DESC
       LIMIT 3`
    )
    .bind(userId)
    .all<FossilizationPattern>();
  return results;
}

export async function getAllScenariosForPhase(
  db: D1Database,
  phase: Phase,
  userId: string
): Promise<Scenario[]> {
  const { results } = await db
    .prepare(
      `SELECT
         s.id, s.phase, s.day_of_week, s.kind, s.title, s.topic_tag, s.ai_role,
         s.situation_uk, s.situation_de, s.system_prompt, s.target_connectors_json,
         s.hints_json, s.content_json, s.source,
         COALESCE(usu.used_count, 0) AS used_count,
         s.created_at
       FROM scenarios s
       LEFT JOIN user_scenario_usage usu
         ON usu.scenario_id = s.id AND usu.user_id = ?
       WHERE s.phase = ? AND (s.user_id IS NULL OR s.user_id = ?)
       ORDER BY s.day_of_week ASC, COALESCE(usu.used_count, 0) ASC, s.created_at DESC`
    )
    .bind(userId, phase, userId)
    .all<RawScenarioRow>();
  return results.map(mapScenario);
}

export async function getScenarioById(
  db: D1Database,
  id: string,
  userId: string
): Promise<Scenario | null> {
  const row = await db
    .prepare(
      `SELECT
         s.id, s.phase, s.day_of_week, s.kind, s.title, s.topic_tag, s.ai_role,
         s.situation_uk, s.situation_de, s.system_prompt, s.target_connectors_json,
         s.hints_json, s.content_json, s.source,
         COALESCE(usu.used_count, 0) AS used_count,
         s.created_at
       FROM scenarios s
       LEFT JOIN user_scenario_usage usu
         ON usu.scenario_id = s.id AND usu.user_id = ?
       WHERE s.id = ? AND (s.user_id IS NULL OR s.user_id = ?)`
    )
    .bind(userId, id, userId)
    .first<RawScenarioRow>();
  return row ? mapScenario(row) : null;
}

export async function getSessionById(
  db: D1Database,
  id: string,
  userId: string
): Promise<StudySession | null> {
  const row = await db
    .prepare("SELECT * FROM sessions WHERE id = ? AND user_id = ?")
    .bind(id, userId)
    .first<RawSessionRow>();
  return row ? mapSession(row) : null;
}

export async function getLatestSessionForDate(
  db: D1Database,
  userId: string,
  sessionDate: string
): Promise<StudySession | null> {
  const row = await db
    .prepare(
      `SELECT * FROM sessions
       WHERE user_id = ? AND session_date = ?
       ORDER BY started_at DESC
       LIMIT 1`
    )
    .bind(userId, sessionDate)
    .first<RawSessionRow>();
  return row ? mapSession(row) : null;
}

export async function getDueCardCount(
  db: D1Database,
  userId: string
): Promise<number> {
  const nowIso = new Date().toISOString();
  const row = await db
    .prepare("SELECT COUNT(*) as cnt FROM fsrs_cards WHERE user_id = ? AND due <= ?")
    .bind(userId, nowIso)
    .first<{ cnt: number }>();
  return row?.cnt ?? 0;
}

export async function getRecentCards(
  db: D1Database,
  userId: string,
  limit = 25
): Promise<FsrsCard[]> {
  const { results } = await db
    .prepare(
      "SELECT * FROM fsrs_cards WHERE user_id = ? ORDER BY created_at DESC LIMIT ?"
    )
    .bind(userId, limit)
    .all<FsrsCard>();
  return results;
}

export function getIsoDateUtc(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function getIsoDayOfWeek(date: Date = new Date()): number {
  const d = date.getUTCDay(); // 0=Sun..6=Sat
  return d === 0 ? 7 : d;
}
