export type Phase = 0 | 1 | 2;
export type TargetExam = "universal" | "goethe" | "telc";
export type SessionMode = "20+10" | "15+15" | "30";
export type SplitPart = "full" | "evening" | "morning";
export type TtsVoice = "de-DE-KatjaNeural" | "de-AT-IngridNeural" | "de-CH-LeniNeural";
export type DachAccent = "de-DE" | "de-AT" | "de-CH";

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

// ===== STAGE 2 TYPES =====

export interface FluencyMetrics {
  durationMs: number;
  speakingMs: number;
  wordCount: number;
  syllableCount: number;
  speechRateSpm: number;
  articulationRateSpm: number;
  meanLengthRun: number;
  pauseCount: number;
  avgPauseMs: number;
  midClausePauseRatio: number;
}

export interface PitstopUpgrade {
  phraseDe: string;
  translationUk: string;
  exampleDe: string;
}

export interface PitstopFeedback {
  grammarFixUk: string;
  wrongQuote: string;
  rightQuote: string;
  patternCode: string;
  upgrades: PitstopUpgrade[];
}

export interface FluencyRecording {
  id: string;
  session_date: string;
  topic_key: string;
  topic_title: string;
  round_number: number;
  phase: Phase;
  audio_id: string | null;
  duration_ms: number;
  transcript: string;
  word_count: number;
  syllable_count: number;
  speech_rate_spm: number;
  articulation_rate_spm: number;
  mean_length_run: number;
  pause_count: number;
  avg_pause_ms: number;
  mid_clause_pause_ratio: number;
  pitstop: PitstopFeedback | null;
  is_checkpoint: boolean;
  created_at: string;
}

export interface AudioStorageStats {
  count: number;
  totalBytes: number;
  budgetBytes: number;
  backend: "d1" | "r2";
}

export interface TimeMachineComparison {
  older: FluencyRecording;
  newer: FluencyRecording;
  deltas: {
    speechRateSpm: number;
    articulationRateSpm: number;
    meanLengthRun: number;
    pauseCount: number;
    midClausePauseRatio: number;
  };
  aiComparison: {
    summaryUk: string;
    improvementsUk: string[];
    nextFocusUk: string;
    progressVerdict: "improved" | "steady" | "needs_focus";
  } | null;
}

export interface ListeningReduction {
  spoken: string;
  standard: string;
  noteUk: string;
}

export interface ListeningQuestion {
  questionUk: string;
  options: string[];
  correctIndex: number;
  explanationUk: string;
}

export interface ListeningClip {
  id: string;
  phase: Phase;
  accent: DachAccent;
  voice_name: TtsVoice;
  title: string;
  topic_tag: string;
  transcript_clean: string;
  transcript_reduced: string;
  reductions: ListeningReduction[];
  questions: ListeningQuestion[];
  source: string;
  single_pass_score: number | null;
  shadowing_runs: number;
  last_practiced_at: string | null;
  created_at: string;
}

export interface DailyPodcast {
  id: string;
  podcast_date: string;
  phase: Phase;
  accent: DachAccent;
  title: string;
  script_de: string;
  summary_uk: string;
  featured_chunks: { phraseDe: string; translationUk: string }[];
  audio_id: string | null;
  sent_to_telegram: boolean;
  created_at: string;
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

export const TTS_VOICES: { id: TtsVoice; label: string; region: DachAccent }[] = [
  { id: "de-DE-KatjaNeural", label: "Німеччина (Katja)", region: "de-DE" },
  { id: "de-AT-IngridNeural", label: "Австрія (Ingrid)", region: "de-AT" },
  { id: "de-CH-LeniNeural", label: "Швейцарія (Leni)", region: "de-CH" },
];

export const ACCENT_TO_VOICE: Record<DachAccent, TtsVoice> = {
  "de-DE": "de-DE-KatjaNeural",
  "de-AT": "de-AT-IngridNeural",
  "de-CH": "de-CH-LeniNeural",
};
