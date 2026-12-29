export type Phase = 0 | 1 | 2;
export type TargetExam = "universal" | "goethe" | "telc";
export type SessionMode = "20+10" | "15+15" | "30";
export type SplitPart = "full" | "evening" | "morning";
export type TtsVoice = "de-DE-KatjaNeural" | "de-AT-IngridNeural" | "de-CH-LeniNeural";

export interface UserProfile {
  id: string;
  phase: Phase;
  target_exam: TargetExam;
  session_mode: SessionMode;
  speech_rate: number;
  show_hints: boolean;
  interests: string[];
  weekly_goal: number;
  telegram_chat_id: string | null;
  tts_voice: TtsVoice;
  updated_at: string;
}

export interface FsrsCard {
  id: string;
  phrase_de: string;
  article_or_pattern: string;
  translation_uk: string;
  context_sentence: string;
  register: "standard" | "umgangssprache" | "bildungssprache";
  phase: Phase;
  source_session_id: string | null;
  due: string;
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  learning_steps: number;
  reps: number;
  lapses: number;
  state: number;
  last_review: string | null;
  created_at: string;
}

export interface FsrsIntervalPreview {
  rating: 1 | 2 | 3 | 4;
  label: string;
  due: string;
  intervalText: string;
}

export interface FsrsDueCard extends FsrsCard {
  previews: FsrsIntervalPreview[];
}

export interface FossilizationPattern {
  id: string;
  code: string;
  title_uk: string;
  title_de: string;
  category: string;
  priority_rank: number | null;
  status: "active" | "watching" | "resolved";
  occurrences_30d: number;
  self_repairs_30d: number;
  correct_uses_30d: number;
  example_wrong: string;
  example_right: string;
  last_seen_at: string | null;
  created_at: string;
}

export interface Scenario {
  id: string;
  phase: Phase;
  day_of_week: number;
  kind: "dialogue" | "roleplay" | "debate" | "monologue" | "review";
  title: string;
  topic_tag: string;
  ai_role: string;
  situation_uk: string;
  situation_de: string;
  system_prompt: string;
  target_connectors: string[];
  hints: string[];
  content: Record<string, unknown>;
  source: string;
  used_count: number;
  created_at: string;
}

export interface TranscriptTurn {
  id: string;
  role: "user" | "assistant";
  text: string;
  timestamp: string;
  recastNoteUk?: string | null;
  hints?: string[];
  targetConnectorUsed?: boolean;
}

export interface SelfRepairItem {
  id: string;
  wrongQuote: string;
  promptUk: string;
  grammarHint: string;
  targetRight: string;
  patternCode: string;
  userAttempt?: string;
  repaired: boolean;
  feedbackUk?: string;
}

export interface UpgradeChunk {
  phraseDe: string;
  articleOrPattern: string;
  translationUk: string;
  contextSentence: string;
  register: "standard" | "umgangssprache" | "bildungssprache";
  savedCardId?: string;
}

export interface UpgradeItem {
  id: string;
  originalPhrase: string;
  noteUk: string;
  naturalVersion: string;
  formalVersion: string;
  chunks: UpgradeChunk[];
}

export interface StudySession {
  id: string;
  session_date: string;
  split_part: SplitPart;
  phase: Phase;
  day_of_week: number;
  scenario_id: string | null;
  status: "active" | "review" | "completed";
  transcript: TranscriptTurn[];
  review_items: SelfRepairItem[];
  upgrades: UpgradeItem[];
  duration_sec: number;
  fsrs_done: boolean;
  priming_done: boolean;
  dialogue_done: boolean;
  repair_done: boolean;
  upgrade_done: boolean;
  started_at: string;
  completed_at: string | null;
}

export interface DayRhythmItem {
  date: string;
  label: string;
  completed: boolean;
  isToday: boolean;
}

export interface TodayPayload {
  profile: UserProfile;
  todayDate: string;
  dayOfWeek: number;
  dueCount: number;
  reviewedToday: number;
  weeklyCompleted: number;
  weeklyDays: DayRhythmItem[];
  activePatterns: FossilizationPattern[];
  scenario: Scenario | null;
  phaseScenarios: Scenario[];
  session: StudySession | null;
  aiStatus: {
    aiBound: boolean;
    azureTtsConfigured: boolean;
    telegramConfigured: boolean;
  };
}

export interface ContentPackSummary {
  id: string;
  title: string;
  phase: Phase;
  scenarios_count: number;
  cards_count: number;
  imported_at: string;
}

export interface HealthPayload {
  ok: boolean;
  authMode: "telegram-or-pin" | "pin" | "telegram" | "open-dev";
  dbOk: boolean;
  aiBound: boolean;
  azureTtsConfigured: boolean;
  telegramConfigured: boolean;
  timestamp: string;
}

export const PHASE_META: Record<
  Phase,
  { badge: string; title: string; subtitle: string; targetLabel: string }
> = {
  0: {
    badge: "Фаза 0 · A2 → B1",
    title: "Фундамент без фосилізації",
    subtitle: "Nebensätze, Satzklammer, відмінки, артиклі та жива база з підказками",
    targetLabel: "B1+",
  },
  1: {
    badge: "Фаза 1 · B1 → B2",
    title: "Дефосилізація і швидкість",
    subtitle: "Природний темп, Modalpartikeln, керування, дискусії та перші NVV",
    targetLabel: "B2",
  },
  2: {
    badge: "Фаза 2 · B2 → C1",
    title: "Точність, регістри і C1",
    subtitle: "Bildungssprache, NVV, Konjunktiv I, Nominalisierung, Single-Pass",
    targetLabel: "C1",
  },
};

export const DAY_NAMES_UK: Record<number, string> = {
  1: "Понеділок",
  2: "Вівторок",
  3: "Середа",
  4: "Четвер",
  5: "П’ятниця",
  6: "Субота",
  7: "Неділя",
};

export const TTS_VOICES: { id: TtsVoice; label: string; region: string }[] = [
  { id: "de-DE-KatjaNeural", label: "Німеччина (Katja)", region: "de-DE" },
  { id: "de-AT-IngridNeural", label: "Австрія (Ingrid)", region: "de-AT" },
  { id: "de-CH-LeniNeural", label: "Швейцарія (Leni)", region: "de-CH" },
];
