export type Phase = 0 | 1 | 2;
export type TargetExam = "universal" | "goethe" | "telc";
export type SessionMode = "20+10" | "15+15" | "30";
export type SplitPart = "full" | "evening" | "morning";
export const ALL_TTS_VOICE_IDS = [
  "de-DE-Chirp3-HD-Aoede",
  "de-DE-Chirp3-HD-Despina",
  "de-DE-Chirp3-HD-Charon",
  "de-DE-Chirp3-HD-Fenrir",
  "de-DE-KatjaNeural",
] as const;

export type TtsVoice = (typeof ALL_TTS_VOICE_IDS)[number];
export type DachAccent = "de-DE";

export interface ReminderSettings {
  enabled: boolean;
  morning_enabled: boolean;
  morning_time: string; // "HH:MM" (00 or 30 mins)
  evening_enabled: boolean;
  evening_time: string; // "HH:MM" (00 or 30 mins)
  monthly_enabled: boolean;
  monthly_days_before_end: number; // 1..5
  tts_alerts_enabled: boolean; // owner-only Google TTS 80%/100% alerts
  days_of_week: number[]; // ISO 1=Mon..7=Sun
  timezone: string; // IANA timezone, e.g. "Europe/Berlin"
}

export const DEFAULT_REMINDER_SETTINGS: ReminderSettings = {
  enabled: true,
  morning_enabled: true,
  morning_time: "08:00",
  evening_enabled: true,
  evening_time: "20:00",
  monthly_enabled: true,
  monthly_days_before_end: 2,
  tts_alerts_enabled: true,
  days_of_week: [1, 2, 3, 4, 5, 6, 7],
  timezone: "Europe/Berlin",
};

export const REMINDER_TIMEZONES = [
  { value: "Europe/Berlin", label: "Берлін (CET/CEST)" },
  { value: "Europe/Kyiv", label: "Київ (EET/EEST)" },
  { value: "Europe/Warsaw", label: "Варшава (CET/CEST)" },
  { value: "Europe/London", label: "Лондон (GMT/BST)" },
  { value: "UTC", label: "UTC" },
] as const;

export interface UserProfile {
  id: string;
  role: "owner" | "member";
  display_name: string;
  telegram_user_id: string | null;
  phase: Phase;
  target_exam: TargetExam;
  session_mode: SessionMode;
  speech_rate: number;
  show_hints: boolean;
  interests: string[];
  weekly_goal: number;
  telegram_chat_id: string | null;
  tts_voice: TtsVoice;
  reminders: ReminderSettings;
  updated_at: string;
}

export interface FamilyMemberSummary {
  id: string;
  display_name: string;
  role: "owner" | "member";
  phase: Phase;
  telegram_connected: boolean;
  cards_count: number;
  sessions_7d: number;
  updated_at: string;
}

export interface FamilyInvite {
  code: string;
  label: string;
  initial_phase: Phase;
  max_uses: number;
  uses_count: number;
  claimed_by_user_id: string | null;
  expires_at: string;
  created_at: string;
  deep_link: string | null;
}

export interface FamilyPayload {
  botUsername: string | null;
  members: FamilyMemberSummary[];
  invites: FamilyInvite[];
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

export interface InlineGlossItem {
  word: string;
  lemma_de: string;
  article_or_pattern: string;
  translation_uk: string;
  chunk_de?: string | null;
  chunk_translation_uk?: string | null;
  grammar_note_uk?: string | null;
  register?: "standard" | "umgangssprache" | "bildungssprache";
}

export interface TranscriptTurn {
  id: string;
  role: "user" | "assistant";
  text: string;
  timestamp: string;
  recastNoteUk?: string | null;
  hints?: string[];
  targetConnectorUsed?: boolean;
  matchedConnectors?: string[];
  translationUk?: string | null;
  gloss?: InlineGlossItem[];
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
    googleTtsConfigured: boolean;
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

export interface TtsUsagePayload {
  month: string;
  usedChars: number;
  limitChars: number;
  pct: number;
  limitReached: boolean;
  cachedItems: number;
  cacheBytes: number;
}

export interface HealthPayload {
  ok: boolean;
  authMode: "telegram-or-pin" | "pin" | "telegram" | "open-dev";
  dbOk: boolean;
  aiBound: boolean;
  googleTtsConfigured: boolean;
  azureTtsConfigured: boolean;
  telegramConfigured: boolean;
  ttsUsage?: TtsUsagePayload;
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
  { id: "de-DE-Chirp3-HD-Aoede", label: "Aoede (жіночий, природний)", region: "de-DE" },
  { id: "de-DE-Chirp3-HD-Despina", label: "Despina (жіночий, дикторський)", region: "de-DE" },
  { id: "de-DE-Chirp3-HD-Charon", label: "Charon (чоловічий, подкаст)", region: "de-DE" },
  { id: "de-DE-Chirp3-HD-Fenrir", label: "Fenrir (чоловічий, виразний)", region: "de-DE" },
];

export const ACCENT_TO_VOICE: Record<DachAccent, TtsVoice> = {
  "de-DE": "de-DE-Chirp3-HD-Aoede",
};

// ===== STAGE 3 TYPES =====

export type InterleavingCategory =
  | "connector"
  | "kasus"
  | "satzklammer"
  | "passiv_ersatz"
  | "nominalisierung"
  | "konjunktiv";

export interface InterleavingItem {
  id: string;
  phase: Phase;
  category: InterleavingCategory;
  prompt_uk: string;
  source_sentence_de: string;
  target_structure: string;
  answer_de: string;
  accepted_variants: string[];
  contrast_note_uk: string;
  attempts: number;
  correct: number;
  last_seen_at: string | null;
  source: string;
}

export interface GermanNlpMetrics {
  wordCount: number;
  sentenceCount: number;
  avgWordsPerSentence: number;
  avgClauseLength: number;
  nvvMatches: string[];
  connectorMatches: string[];
  modalPartikelnMatches: string[];
  nominalisierungCount: number;
  passivErsatzCount: number;
  konjunktivCount: number;
  b1OveruseCount: number;
  lexicalDiversityTtr: number;
}

export interface ExtractedChunk {
  phraseDe: string;
  articleOrPattern: string;
  translationUk: string;
  contextSentence: string;
  register: "standard" | "umgangssprache" | "bildungssprache";
}

export interface RegisterFlipResult {
  submissionId: string;
  informalScore: number;
  formalScore: number;
  informalFeedbackUk: string;
  formalFeedbackUk: string;
  violationsUk: string[];
  idealInformalDe: string;
  idealFormalDe: string;
  chunks: ExtractedChunk[];
  nlpInformal: GermanNlpMetrics;
  nlpFormal: GermanNlpMetrics;
}

export interface WritingFeedback {
  scorePct: number;
  knockoutTriggered: boolean;
  satzklammerCheckUk: string;
  registerCheckUk: string;
  corrections: { wrong: string; right: string; reasonUk: string }[];
  upgrades: {
    original: string;
    improved: string;
    phraseDe: string;
    translationUk: string;
    contextSentence: string;
  }[];
}

export interface WritingSubmission {
  id: string;
  session_date: string;
  phase: Phase;
  kind: string;
  prompt_title: string;
  prompt_text: string;
  submission_text: string;
  secondary_text: string | null;
  word_count: number;
  nlp_metrics: GermanNlpMetrics;
  feedback: WritingFeedback | RegisterFlipResult | Record<string, unknown>;
  created_at: string;
}

export interface ExamCriterionScore {
  name: string;
  score: number;
  maxScore: number;
  noteUk: string;
}

export interface ExamJudgeResult {
  role: "strict_structural" | "pragmatic_communicative" | "arbitrator" | "deterministic";
  totalPct: number;
  criteria: ExamCriterionScore[];
  summaryUk: string;
}

export interface ExamSimulation {
  id: string;
  exam_type: "goethe" | "telc";
  module: "lesen" | "schreiben" | "sprechen";
  task_title: string;
  submission_text: string;
  nlp_metrics: GermanNlpMetrics;
  judge1: ExamJudgeResult;
  judge2: ExamJudgeResult;
  judge3: ExamJudgeResult | null;
  score_low: number;
  score_high: number;
  pass_threshold: number;
  ready_buffer_met: boolean;
  created_at: string;
}

export interface ExamLesenGap {
  gapNumber: number;
  options: string[];
  correctIndex: number;
  explanationUk: string;
}

export interface ExamLesenTask {
  id: string;
  phase: Phase;
  examType: "goethe" | "telc";
  title: string;
  introUk: string;
  textWithGaps: string;
  gaps: ExamLesenGap[];
}

export interface ExamPromptTask {
  id: string;
  phase: Phase;
  examType: "goethe" | "telc";
  module: "schreiben" | "sprechen";
  title: string;
  promptUk: string;
  promptDe: string;
  targetWords: number;
  knockoutMinWords: number;
  cuesDe: string[];
}

export interface MonthlyHardCard {
  id: string;
  phrase_de: string;
  translation_uk: string;
  article_or_pattern: string;
  context_sentence: string;
  lapses: number;
  reps: number;
  stability: number;
}

export interface MonthlyPatternStat {
  id: string;
  code: string;
  title_uk: string;
  title_de: string;
  status: "active" | "watching" | "resolved";
  occurrences_30d: number;
  self_repairs_30d: number;
  correct_uses_30d: number;
  selfRepairRate: number | null;
  resolveCandidate: boolean;
}

export interface MonthlyFluencyDelta {
  recordingsCount: number;
  speechRateStart: number | null;
  speechRateEnd: number | null;
  speechRateDelta: number | null;
  pauseDelta: number | null;
}

export interface MonthlyStatsSummary {
  monthKey: string;
  monthLabelUk: string;
  daysInMonth: number;
  activeDays: number;
  targetMonthlyDays: number;
  rhythmPct: number;
  completedSessions: number;
  dialogueSessions: number;
  cardsReviewed: number;
  newCardsAdded: number;
  stabilizedCards: number;
  estimatedSpeakingMinutes: number;
  writingCount: number;
  podcastsCount: number;
  examSimulationsCount: number;
  avgExamPct: number | null;
  totalErrors30d: number;
  totalSelfRepairs30d: number;
  overallSelfRepairRate: number | null;
  fluency: MonthlyFluencyDelta;
  hardestCards: MonthlyHardCard[];
  patternStats: MonthlyPatternStat[];
}

export interface MonthlyDrillItem {
  id: string;
  sourceType: "card" | "repair";
  promptUk: string;
  hint: string;
  targetDe: string;
  contextDe: string;
  userAttempt?: string;
  passed?: boolean;
  feedbackUk?: string;
}

export interface MonthlyProductionPrompt {
  titleUk: string;
  situationUk: string;
  situationDe: string;
  targetChunks: string[];
  focusPatternHintUk: string;
}

export interface MonthlyVerdict {
  summaryUk: string;
  strengthsUk: string[];
  nextMonthFocusUk: string[];
  chunksUsed: string[];
  chunksMissed: string[];
  phaseRecommendation: "stay" | "consider_next" | "ready_next";
  phaseNoteUk: string;
  productionScorePct: number;
}

export interface MonthlyReviewRecord {
  id: string;
  month_key: string;
  phase: Phase;
  stats: MonthlyStatsSummary;
  drill_items: MonthlyDrillItem[];
  production_prompt: MonthlyProductionPrompt | null;
  production_response: string;
  verdict: MonthlyVerdict | null;
  drill_score_pct: number | null;
  production_score_pct: number | null;
  overall_score_pct: number | null;
  status: "not_started" | "in_progress" | "completed";
  sent_to_telegram: boolean;
  started_at: string | null;
  completed_at: string | null;
  updated_at: string;
}

export interface MonthlyArchiveItem {
  month_key: string;
  month_label_uk: string;
  phase: Phase;
  status: "not_started" | "in_progress" | "completed";
  active_days: number;
  overall_score_pct: number | null;
  completed_at: string | null;
}

export interface MonthlyOverviewPayload {
  currentMonthKey: string;
  selectedMonthKey: string;
  daysLeftInMonth: number;
  isEndOfMonthWindow: boolean;
  stats: MonthlyStatsSummary;
  review: MonthlyReviewRecord | null;
  archive: MonthlyArchiveItem[];
}

export interface WordLookupResult {
  word: string;
  sentence: string;
  lemma_de: string;
  article_or_pattern: string;
  translation_uk: string;
  chunk_de: string | null;
  chunk_translation_uk: string | null;
  grammar_note_uk?: string | null;
  split_parts?: [string, string] | null;
  register: "standard" | "umgangssprache" | "bildungssprache";
  cached: boolean;
  already_in_deck: boolean;
  saved_today_count: number;
}

export interface LexiconEntry {
  word_norm: string;
  lemma_de: string;
  article_or_pattern: string;
  translation_uk: string;
  chunk_de: string | null;
  chunk_translation_uk: string | null;
  grammar_note_uk: string | null;
  register: "standard" | "umgangssprache" | "bildungssprache";
  is_separable: boolean;
}

export interface LexiconPayload {
  version: string;
  entries: Record<string, LexiconEntry>;
  deckPhrases: string[];
  savedTodayCount: number;
}
