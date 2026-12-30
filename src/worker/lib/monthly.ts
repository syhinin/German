import {
  PHASE_META,
  type GermanNlpMetrics,
  type MonthlyDrillItem,
  type MonthlyHardCard,
  type MonthlyPatternStat,
  type MonthlyProductionPrompt,
  type MonthlyVerdict,
  type Phase,
} from "../../shared/types";
import { sanitizeTextForTts } from "../../shared/tts-sanitize";

const MONTH_NAMES_UK = [
  "Січень",
  "Лютий",
  "Березень",
  "Квітень",
  "Травень",
  "Червень",
  "Липень",
  "Серпень",
  "Вересень",
  "Жовтень",
  "Листопад",
  "Грудень",
];

const MONTH_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export function isValidMonthKey(key: string): boolean {
  return MONTH_KEY_RE.test(key);
}

export function getMonthRangeUtc(monthKey: string): {
  monthKey: string;
  startDate: string;
  endDate: string;
  daysInMonth: number;
  monthLabelUk: string;
} {
  if (!isValidMonthKey(monthKey)) {
    throw new Error(`Invalid month key: ${monthKey}`);
  }
  const [yearStr, monthStr] = monthKey.split("-");
  const year = Number(yearStr);
  const monthIdx = Number(monthStr) - 1; // 0..11
  const daysInMonth = new Date(Date.UTC(year, monthIdx + 1, 0)).getUTCDate();
  const startDate = `${monthKey}-01`;
  const endDate = `${monthKey}-${String(daysInMonth).padStart(2, "0")}`;
  const monthLabelUk = `${MONTH_NAMES_UK[monthIdx]} ${year}`;
  return { monthKey, startDate, endDate, daysInMonth, monthLabelUk };
}

export function getEndOfMonthInfo(now: Date = new Date()): {
  currentMonthKey: string;
  daysLeftInMonth: number;
  isEndOfMonthWindow: boolean;
} {
  const year = now.getUTCFullYear();
  const monthIdx = now.getUTCMonth();
  const day = now.getUTCDate();
  const daysInMonth = new Date(Date.UTC(year, monthIdx + 1, 0)).getUTCDate();
  const currentMonthKey = `${year}-${String(monthIdx + 1).padStart(2, "0")}`;
  const daysLeftInMonth = Math.max(0, daysInMonth - day);
  return {
    currentMonthKey,
    daysLeftInMonth,
    isEndOfMonthWindow: daysLeftInMonth <= 3,
  };
}

export function computeMonthlyMetrics(opts: {
  daysInMonth: number;
  weeklyGoal: number;
  activeDays: number;
  dialogueSessions: number;
  fluencyRecordingsCount: number;
  cardsReviewed: number;
  patterns: Array<{
    id: string;
    code: string;
    title_uk: string;
    title_de: string;
    status: "active" | "watching" | "resolved";
    occurrences_30d: number;
    self_repairs_30d: number;
    correct_uses_30d: number;
  }>;
}): {
  targetMonthlyDays: number;
  rhythmPct: number;
  estimatedSpeakingMinutes: number;
  totalErrors30d: number;
  totalSelfRepairs30d: number;
  overallSelfRepairRate: number | null;
  patternStats: MonthlyPatternStat[];
} {
  const safeGoal = Math.min(7, Math.max(1, opts.weeklyGoal));
  const targetMonthlyDays = Math.max(1, Math.round((opts.daysInMonth / 7) * safeGoal));
  const rhythmPct = Math.min(100, Math.round((opts.activeDays / targetMonthlyDays) * 100));

  // Conservative speaking estimate: ~10 min per dialogue + ~3 min per monologue recording + ~0.2 min per card spoken aloud
  const estimatedSpeakingMinutes = Math.round(
    opts.dialogueSessions * 10 + opts.fluencyRecordingsCount * 3 + opts.cardsReviewed * 0.2
  );

  const patternStats: MonthlyPatternStat[] = opts.patterns.map((p) => {
    const selfRepairRate =
      p.occurrences_30d > 0
        ? Math.min(100, Math.round((p.self_repairs_30d / p.occurrences_30d) * 100))
        : null;
    const resolveCandidate =
      p.status === "active" &&
      ((p.occurrences_30d > 0 && (selfRepairRate ?? 0) >= 75) ||
        (p.correct_uses_30d >= 5 && p.occurrences_30d <= 1));

    return {
      ...p,
      selfRepairRate,
      resolveCandidate,
    };
  });

  const totalErrors30d = patternStats.reduce((s, p) => s + p.occurrences_30d, 0);
  const totalSelfRepairs30d = patternStats.reduce((s, p) => s + p.self_repairs_30d, 0);
  const overallSelfRepairRate =
    totalErrors30d > 0
      ? Math.min(100, Math.round((totalSelfRepairs30d / totalErrors30d) * 100))
      : null;

  return {
    targetMonthlyDays,
    rhythmPct,
    estimatedSpeakingMinutes,
    totalErrors30d,
    totalSelfRepairs30d,
    overallSelfRepairRate,
    patternStats,
  };
}

export function normalizeGermanForMatch(raw: string): string {
  return sanitizeTextForTts(raw)
    .toLowerCase()
    .replace(/ä/g, "ä")
    .replace(/[,.;:!?«»"'„“()[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function buildMonthlyDrillItems(
  hardestCards: MonthlyHardCard[],
  sessionRepairs: Array<{
    wrongQuote: string;
    promptUk: string;
    grammarHint: string;
    targetRight: string;
  }>,
  maxItems = 5
): MonthlyDrillItem[] {
  const items: MonthlyDrillItem[] = [];
  const seenTargets = new Set<string>();

  // Prioritize up to 2 real session errors first, then fill with hardest cards
  for (const rep of sessionRepairs) {
    if (items.length >= 2 || items.length >= maxItems) break;
    const norm = normalizeGermanForMatch(rep.targetRight);
    if (!norm || seenTargets.has(norm)) continue;
    seenTargets.add(norm);
    items.push({
      id: `m-rep-${items.length + 1}`,
      sourceType: "repair",
      promptUk: `Виправ фразу зі своєї сесії: «${rep.wrongQuote}» (${rep.promptUk})`,
      hint: rep.grammarHint,
      targetDe: rep.targetRight,
      contextDe: rep.wrongQuote,
    });
  }

  for (const card of hardestCards) {
    if (items.length >= maxItems) break;
    const norm = normalizeGermanForMatch(card.phrase_de);
    if (!norm || seenTargets.has(norm)) continue;
    seenTargets.add(norm);
    items.push({
      id: `m-card-${items.length + 1}`,
      sourceType: "card",
      promptUk: `Скажи німецькою: «${card.translation_uk}»`,
      hint: card.article_or_pattern || "Використай повну форму з артиклем/прийменником",
      targetDe: card.phrase_de,
      contextDe: card.context_sentence,
    });
  }

  return items;
}

export function evaluateMonthlyDrillAnswer(
  item: MonthlyDrillItem,
  userAnswer: string
): { passed: boolean; feedbackUk: string } {
  const normUser = normalizeGermanForMatch(userAnswer);
  const normTarget = normalizeGermanForMatch(item.targetDe);

  if (!normUser) {
    return {
      passed: false,
      feedbackUk: "Введи або надиктуй свою відповідь німецькою.",
    };
  }

  if (normUser === normTarget || normUser.includes(normTarget)) {
    return {
      passed: true,
      feedbackUk: "Чудово! Цільова конструкція точно відтворена.",
    };
  }

  const targetTokens = normTarget.split(" ").filter((t) => t.length >= 2);
  const userTokenSet = new Set(normUser.split(" ").filter(Boolean));
  const matched = targetTokens.filter((tok) => userTokenSet.has(tok)).length;
  const ratio = targetTokens.length > 0 ? matched / targetTokens.length : 0;

  if (targetTokens.length >= 2 && ratio >= 0.75) {
    return {
      passed: true,
      feedbackUk: `Зараховано! Еталонний варіант: «${item.targetDe}».`,
    };
  }

  return {
    passed: false,
    feedbackUk: `Майже! Зверни увагу на підказку (${item.hint}). Еталон: «${item.targetDe}».`,
  };
}

export function computeChunkCoverage(
  responseText: string,
  targetChunks: string[]
): { used: string[]; missed: string[] } {
  const normResponse = normalizeGermanForMatch(responseText);
  const responseWords = new Set(normResponse.split(" ").filter(Boolean));

  const used: string[] = [];
  const missed: string[] = [];

  for (const chunk of targetChunks) {
    const cleanChunk = sanitizeTextForTts(chunk);
    const normChunk = normalizeGermanForMatch(cleanChunk);
    if (!normChunk) continue;

    if (normResponse.includes(normChunk)) {
      used.push(chunk);
      continue;
    }

    // Stem-friendly check for conjugated verbs / inflected articles (e.g. "warten auf" -> "warte ... auf")
    const keyTokens = normChunk
      .split(" ")
      .filter((t) => t.length >= 3 && !["der", "die", "das", "den", "dem", "ein", "eine", "einen", "einem", "sich"].includes(t));
    if (keyTokens.length > 0) {
      const matched = keyTokens.filter((tok) => {
        if (responseWords.has(tok)) return true;
        const prefix = tok.slice(0, Math.min(tok.length, Math.max(4, tok.length - 2)));
        return Array.from(responseWords).some((w) => w.startsWith(prefix));
      }).length;
      if (matched === keyTokens.length || (keyTokens.length >= 2 && matched / keyTokens.length >= 0.7)) {
        used.push(chunk);
        continue;
      }
    }

    missed.push(chunk);
  }

  return { used, missed };
}

export function buildFallbackProductionPrompt(
  phase: Phase,
  targetChunks: string[],
  topPattern?: { title_uk: string; example_right: string } | null
): MonthlyProductionPrompt {
  const target = PHASE_META[phase].targetLabel;
  const focusHint = topPattern
    ? `Особлива увага на помилку місяця: «${topPattern.title_uk}» (приклад: ${topPattern.example_right}).`
    : "Зверни увагу на порядок слів у підрядних реченнях і точність відмінків.";

  return {
    titleUk: `Підсумковий кейс місяця (${target})`,
    situationUk:
      "Уяви, що ти коротко підбиваєш підсумки місяця для свого колеги або ментора в Німеччині: що вдалося добре, яка була головна складність і який план на наступний місяць. Постарайся органічно використати цільові фрази нижче.",
    situationDe:
      "Fasse für einen Kollegen kurz deinen letzten Monat zusammen: Was lief gut, welche Herausforderung gab es und was planst du für den nächsten Monat?",
    targetChunks,
    focusPatternHintUk: focusHint,
  };
}

export function buildFallbackMonthlyVerdict(opts: {
  drillScorePct: number;
  coverage: { used: string[]; missed: string[] };
  nlp: GermanNlpMetrics;
  phase: Phase;
  patternStats: MonthlyPatternStat[];
}): MonthlyVerdict {
  const totalChunks = opts.coverage.used.length + opts.coverage.missed.length;
  const chunkScore =
    totalChunks > 0 ? Math.round((opts.coverage.used.length / totalChunks) * 100) : 70;
  const lengthBonus = opts.nlp.wordCount >= 40 ? 15 : opts.nlp.wordCount >= 20 ? 8 : 0;
  const connectorBonus = Math.min(15, opts.nlp.connectorMatches.length * 5);
  const productionScorePct = Math.min(100, Math.round(chunkScore * 0.7 + lengthBonus + connectorBonus));

  const avg = Math.round((opts.drillScorePct + productionScorePct) / 2);
  const phaseRecommendation: MonthlyVerdict["phaseRecommendation"] =
    opts.phase < 2 && avg >= 82 && opts.nlp.wordCount >= 35
      ? "ready_next"
      : opts.phase < 2 && avg >= 68
      ? "consider_next"
      : "stay";

  const strengthsUk: string[] = [];
  if (opts.coverage.used.length > 0) {
    strengthsUk.push(
      `Ти активно застосував ${opts.coverage.used.length} із ${totalChunks} цільових фраз місяця у власній відповіді.`
    );
  }
  if (opts.nlp.connectorMatches.length > 0) {
    strengthsUk.push(
      `У тексті є живі сполучники: ${opts.nlp.connectorMatches.slice(0, 4).join(", ")}.`
    );
  }
  if (opts.drillScorePct >= 75) {
    strengthsUk.push(`Висока точність у ремонті складних карток (${opts.drillScorePct}%).`);
  }
  if (strengthsUk.length === 0) {
    strengthsUk.push("Ти успішно пройшов місячний чекпоінт і зафіксував точку відліку.");
  }

  const nextMonthFocusUk: string[] = [];
  if (opts.coverage.missed.length > 0) {
    nextMonthFocusUk.push(
      `Повернути в активне мовлення фрази: ${opts.coverage.missed.slice(0, 3).join(", ")}.`
    );
  }
  const activeTop = opts.patternStats.filter((p) => p.status === "active").slice(0, 2);
  for (const p of activeTop) {
    nextMonthFocusUk.push(`Тримати фокус на: ${p.title_uk}.`);
  }

  const nextLabel = opts.phase === 0 ? "B1 → B2" : "B2 → C1";
  const phaseNoteUk =
    phaseRecommendation === "ready_next"
      ? `Результати дуже сильні — можеш перемикатися на наступну фазу (${nextLabel}) у Студії!`
      : phaseRecommendation === "consider_next"
      ? `Ти вже близько до наступного етапу (${nextLabel}). Закріпи ще 2–3 тижні слабкі зони і сміливо переходь.`
      : "Найкраща стратегія зараз — ще один спокійний місяць у поточній фазі, щоб закріпити автоматизм.";

  return {
    summaryUk: `Місячний чекпоінт завершено: ремонт складних пунктів — ${opts.drillScorePct}%, жива інтеграція — ${productionScorePct}%.`,
    strengthsUk,
    nextMonthFocusUk,
    chunksUsed: opts.coverage.used,
    chunksMissed: opts.coverage.missed,
    phaseRecommendation,
    phaseNoteUk,
    productionScorePct,
  };
}
