import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv, AppVariables } from "../types";
import type {
  MonthlyArchiveItem,
  MonthlyDrillItem,
  MonthlyHardCard,
  MonthlyOverviewPayload,
  MonthlyProductionPrompt,
  MonthlyReviewRecord,
  MonthlyStatsSummary,
  MonthlyVerdict,
  Phase,
  SelfRepairItem,
} from "../../shared/types";
import { getUserProfile } from "../lib/db-helpers";
import { analyzeGermanText } from "../lib/german-nlp";
import { runLlmJson } from "../lib/ai";
import {
  buildMonthlyProductionPrompt,
  buildMonthlyVerdictPrompt,
} from "../lib/prompts";
import {
  buildFallbackMonthlyVerdict,
  buildFallbackProductionPrompt,
  buildMonthlyDrillItems,
  computeChunkCoverage,
  computeMonthlyMetrics,
  evaluateMonthlyDrillAnswer,
  getEndOfMonthInfo,
  getMonthRangeUtc,
  isValidMonthKey,
} from "../lib/monthly";
import { sendTelegramMessage } from "./telegram";

export const monthlyRoutes = new Hono<{
  Bindings: AppEnv;
  Variables: AppVariables;
}>();

interface RawMonthlyRow {
  id: string;
  user_id: string;
  month_key: string;
  phase: number;
  stats_json: string;
  drill_items_json: string;
  production_prompt_json: string;
  production_response: string;
  verdict_json: string;
  drill_score_pct: number | null;
  production_score_pct: number | null;
  overall_score_pct: number | null;
  status: string;
  sent_to_telegram: number;
  started_at: string | null;
  completed_at: string | null;
  updated_at: string;
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mapMonthlyRow(row: RawMonthlyRow): MonthlyReviewRecord {
  const promptParsed = safeJsonParse<Partial<MonthlyProductionPrompt>>(
    row.production_prompt_json,
    {}
  );
  const verdictParsed = safeJsonParse<Partial<MonthlyVerdict>>(
    row.verdict_json,
    {}
  );

  return {
    id: row.id,
    month_key: row.month_key,
    phase: row.phase as Phase,
    stats: safeJsonParse<MonthlyStatsSummary>(row.stats_json, {} as MonthlyStatsSummary),
    drill_items: safeJsonParse<MonthlyDrillItem[]>(row.drill_items_json, []),
    production_prompt:
      promptParsed.titleUk ? (promptParsed as MonthlyProductionPrompt) : null,
    production_response: row.production_response ?? "",
    verdict:
      verdictParsed.summaryUk ? (verdictParsed as MonthlyVerdict) : null,
    drill_score_pct: row.drill_score_pct,
    production_score_pct: row.production_score_pct,
    overall_score_pct: row.overall_score_pct,
    status:
      row.status === "completed" || row.status === "in_progress"
        ? row.status
        : "not_started",
    sent_to_telegram: Boolean(row.sent_to_telegram),
    started_at: row.started_at,
    completed_at: row.completed_at,
    updated_at: row.updated_at,
  };
}

async function computeMonthlyOverviewStats(
  db: D1Database,
  userId: string,
  monthKey: string
): Promise<{
  stats: MonthlyStatsSummary;
  sessionRepairs: Array<{
    wrongQuote: string;
    promptUk: string;
    grammarHint: string;
    targetRight: string;
  }>;
  topPattern: {
    title_uk: string;
    title_de: string;
    example_right: string;
  } | null;
}> {
  const range = getMonthRangeUtc(monthKey);
  const startIso = `${range.startDate}T00:00:00.000Z`;
  const endIso = `${range.endDate}T23:59:59.999Z`;

  const [
    profile,
    sessionStatsRow,
    sessionDayRows,
    reviewDayRows,
    cardsReviewedRow,
    newCardsRow,
    stabilizedRow,
    hardestCardRows,
    patternRows,
    fluencyRows,
    writingRow,
    podcastRow,
    examRow,
    repairSessionRows,
  ] = await Promise.all([
    getUserProfile(db, userId),
    db
      .prepare(
        `SELECT
           SUM(CASE WHEN status = 'completed' OR (dialogue_done = 1 AND repair_done = 1) THEN 1 ELSE 0 END) as completed_cnt,
           SUM(CASE WHEN dialogue_done = 1 THEN 1 ELSE 0 END) as dialogue_cnt
         FROM sessions
         WHERE user_id = ? AND session_date >= ? AND session_date <= ?`
      )
      .bind(userId, range.startDate, range.endDate)
      .first<{ completed_cnt: number | null; dialogue_cnt: number | null }>(),
    db
      .prepare(
        `SELECT DISTINCT session_date as d FROM sessions
         WHERE user_id = ? AND session_date >= ? AND session_date <= ?
           AND (dialogue_done = 1 OR fsrs_done = 1 OR status = 'completed')`
      )
      .bind(userId, range.startDate, range.endDate)
      .all<{ d: string }>(),
    db
      .prepare(
        `SELECT DISTINCT substr(reviewed_at, 1, 10) as d FROM fsrs_review_logs
         WHERE user_id = ? AND reviewed_at >= ? AND reviewed_at <= ?`
      )
      .bind(userId, startIso, endIso)
      .all<{ d: string }>(),
    db
      .prepare(
        `SELECT COUNT(*) as cnt FROM fsrs_review_logs
         WHERE user_id = ? AND reviewed_at >= ? AND reviewed_at <= ?`
      )
      .bind(userId, startIso, endIso)
      .first<{ cnt: number }>(),
    db
      .prepare(
        `SELECT COUNT(*) as cnt FROM fsrs_cards
         WHERE user_id = ? AND created_at >= ? AND created_at <= ?`
      )
      .bind(userId, startIso, endIso)
      .first<{ cnt: number }>(),
    db
      .prepare(
        `SELECT COUNT(*) as cnt FROM fsrs_cards
         WHERE user_id = ? AND stability >= 14`
      )
      .bind(userId)
      .first<{ cnt: number }>(),
    db
      .prepare(
        `SELECT id, phrase_de, translation_uk, article_or_pattern, context_sentence, lapses, reps, stability
         FROM fsrs_cards
         WHERE user_id = ?
         ORDER BY lapses DESC, reps DESC, stability ASC
         LIMIT 5`
      )
      .bind(userId)
      .all<MonthlyHardCard>(),
    db
      .prepare(
        `SELECT id, code, title_uk, title_de, status, occurrences_30d, self_repairs_30d, correct_uses_30d, example_right
         FROM fossilization_patterns
         WHERE user_id = ?
         ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'watching' THEN 1 ELSE 2 END, occurrences_30d DESC`
      )
      .bind(userId)
      .all<{
        id: string;
        code: string;
        title_uk: string;
        title_de: string;
        status: "active" | "watching" | "resolved";
        occurrences_30d: number;
        self_repairs_30d: number;
        correct_uses_30d: number;
        example_right: string;
      }>(),
    db
      .prepare(
        `SELECT speech_rate_spm, pause_count, created_at
         FROM fluency_recordings
         WHERE user_id = ? AND session_date >= ? AND session_date <= ?
         ORDER BY created_at ASC`
      )
      .bind(userId, range.startDate, range.endDate)
      .all<{ speech_rate_spm: number; pause_count: number; created_at: string }>(),
    db
      .prepare(
        `SELECT COUNT(*) as cnt FROM writing_submissions
         WHERE user_id = ? AND session_date >= ? AND session_date <= ?`
      )
      .bind(userId, range.startDate, range.endDate)
      .first<{ cnt: number }>(),
    db
      .prepare(
        `SELECT COUNT(*) as cnt FROM daily_podcasts
         WHERE user_id = ? AND podcast_date >= ? AND podcast_date <= ?`
      )
      .bind(userId, range.startDate, range.endDate)
      .first<{ cnt: number }>(),
    db
      .prepare(
        `SELECT COUNT(*) as cnt, AVG((score_low + score_high) / 2.0) as avg_pct
         FROM exam_simulations
         WHERE user_id = ? AND created_at >= ? AND created_at <= ?`
      )
      .bind(userId, startIso, endIso)
      .first<{ cnt: number; avg_pct: number | null }>(),
    db
      .prepare(
        `SELECT review_items_json FROM sessions
         WHERE user_id = ? AND session_date >= ? AND session_date <= ?
         ORDER BY started_at DESC LIMIT 12`
      )
      .bind(userId, range.startDate, range.endDate)
      .all<{ review_items_json: string }>(),
  ]);

  const activeDaySet = new Set<string>();
  sessionDayRows.results.forEach((r) => activeDaySet.add(r.d));
  reviewDayRows.results.forEach((r) => activeDaySet.add(r.d));

  const fList = fluencyRows.results;
  const fluency = {
    recordingsCount: fList.length,
    speechRateStart: fList.length > 0 ? Math.round(fList[0].speech_rate_spm) : null,
    speechRateEnd: fList.length > 0 ? Math.round(fList[fList.length - 1].speech_rate_spm) : null,
    speechRateDelta:
      fList.length >= 2
        ? Math.round(fList[fList.length - 1].speech_rate_spm - fList[0].speech_rate_spm)
        : null,
    pauseDelta:
      fList.length >= 2
        ? Math.round(fList[fList.length - 1].pause_count - fList[0].pause_count)
        : null,
  };

  const sessionRepairs: Array<{
    wrongQuote: string;
    promptUk: string;
    grammarHint: string;
    targetRight: string;
  }> = [];
  for (const row of repairSessionRows.results) {
    const items = safeJsonParse<SelfRepairItem[]>(row.review_items_json, []);
    for (const it of items) {
      if (it.wrongQuote && it.targetRight) {
        sessionRepairs.push({
          wrongQuote: it.wrongQuote,
          promptUk: it.promptUk || "Виправ помилку",
          grammarHint: it.grammarHint || "",
          targetRight: it.targetRight,
        });
      }
    }
  }

  const computed = computeMonthlyMetrics({
    daysInMonth: range.daysInMonth,
    weeklyGoal: profile.weekly_goal,
    activeDays: activeDaySet.size,
    dialogueSessions: sessionStatsRow?.dialogue_cnt ?? 0,
    fluencyRecordingsCount: fList.length,
    cardsReviewed: cardsReviewedRow?.cnt ?? 0,
    patterns: patternRows.results,
  });

  const stats: MonthlyStatsSummary = {
    monthKey: range.monthKey,
    monthLabelUk: range.monthLabelUk,
    daysInMonth: range.daysInMonth,
    activeDays: activeDaySet.size,
    targetMonthlyDays: computed.targetMonthlyDays,
    rhythmPct: computed.rhythmPct,
    completedSessions: sessionStatsRow?.completed_cnt ?? 0,
    dialogueSessions: sessionStatsRow?.dialogue_cnt ?? 0,
    cardsReviewed: cardsReviewedRow?.cnt ?? 0,
    newCardsAdded: newCardsRow?.cnt ?? 0,
    stabilizedCards: stabilizedRow?.cnt ?? 0,
    estimatedSpeakingMinutes: computed.estimatedSpeakingMinutes,
    writingCount: writingRow?.cnt ?? 0,
    podcastsCount: podcastRow?.cnt ?? 0,
    examSimulationsCount: examRow?.cnt ?? 0,
    avgExamPct:
      examRow && examRow.cnt > 0 && examRow.avg_pct !== null
        ? Math.round(examRow.avg_pct)
        : null,
    totalErrors30d: computed.totalErrors30d,
    totalSelfRepairs30d: computed.totalSelfRepairs30d,
    overallSelfRepairRate: computed.overallSelfRepairRate,
    fluency,
    hardestCards: hardestCardRows.results,
    patternStats: computed.patternStats,
  };

  const activeRow = patternRows.results.find((p) => p.status === "active") ?? null;
  const topPattern = activeRow
    ? {
        title_uk: activeRow.title_uk,
        title_de: activeRow.title_de,
        example_right: activeRow.example_right,
      }
    : null;

  return { stats, sessionRepairs, topPattern };
}

monthlyRoutes.get("/monthly/overview", async (c) => {
  const userId = c.get("userId");
  const eom = getEndOfMonthInfo();
  const requested = c.req.query("month");
  const selectedMonthKey = requested && isValidMonthKey(requested) ? requested : eom.currentMonthKey;

  const [{ stats }, reviewRow, archiveRows] = await Promise.all([
    computeMonthlyOverviewStats(c.env.DB, userId, selectedMonthKey),
    c.env.DB.prepare(
      "SELECT * FROM monthly_reviews WHERE user_id = ? AND month_key = ?"
    )
      .bind(userId, selectedMonthKey)
      .first<RawMonthlyRow>(),
    c.env.DB.prepare(
      `SELECT month_key, phase, status, stats_json, overall_score_pct, completed_at
       FROM monthly_reviews
       WHERE user_id = ?
       ORDER BY month_key DESC
       LIMIT 12`
    )
      .bind(userId)
      .all<{
        month_key: string;
        phase: number;
        status: string;
        stats_json: string;
        overall_score_pct: number | null;
        completed_at: string | null;
      }>(),
  ]);

  const archive: MonthlyArchiveItem[] = archiveRows.results.map((r) => {
    const parsedStats = safeJsonParse<Partial<MonthlyStatsSummary>>(r.stats_json, {});
    const label = parsedStats.monthLabelUk ?? getMonthRangeUtc(r.month_key).monthLabelUk;
    return {
      month_key: r.month_key,
      month_label_uk: label,
      phase: r.phase as Phase,
      status:
        r.status === "completed" || r.status === "in_progress"
          ? r.status
          : "not_started",
      active_days: parsedStats.activeDays ?? 0,
      overall_score_pct: r.overall_score_pct,
      completed_at: r.completed_at,
    };
  });

  const payload: MonthlyOverviewPayload = {
    currentMonthKey: eom.currentMonthKey,
    selectedMonthKey,
    daysLeftInMonth: eom.daysLeftInMonth,
    isEndOfMonthWindow: eom.isEndOfMonthWindow,
    stats,
    review: reviewRow ? mapMonthlyRow(reviewRow) : null,
    archive,
  };
  return c.json(payload);
});

const StartCheckpointSchema = z.object({
  monthKey: z.string().optional(),
  forceRestart: z.boolean().optional().default(false),
});

const ProductionPromptAiSchema = z.object({
  titleUk: z.string().min(2).max(120),
  situationUk: z.string().min(10).max(700),
  situationDe: z.string().min(5).max(500),
  focusPatternHintUk: z.string().min(4).max(300),
});

monthlyRoutes.post("/monthly/checkpoint/start", async (c) => {
  const userId = c.get("userId");
  const parsed = StartCheckpointSchema.safeParse(await c.req.json().catch(() => ({})));
  const eom = getEndOfMonthInfo();
  const monthKey =
    parsed.success && parsed.data.monthKey && isValidMonthKey(parsed.data.monthKey)
      ? parsed.data.monthKey
      : eom.currentMonthKey;

  if (!parsed.success || !parsed.data.forceRestart) {
    const existing = await c.env.DB.prepare(
      "SELECT * FROM monthly_reviews WHERE user_id = ? AND month_key = ?"
    )
      .bind(userId, monthKey)
      .first<RawMonthlyRow>();
    if (existing && existing.status !== "not_started") {
      return c.json({ review: mapMonthlyRow(existing), resumed: true });
    }
  }

  const profile = await getUserProfile(c.env.DB, userId);
  const { stats, sessionRepairs, topPattern } = await computeMonthlyOverviewStats(
    c.env.DB,
    userId,
    monthKey
  );

  const drillItems = buildMonthlyDrillItems(stats.hardestCards, sessionRepairs, 5);
  const targetChunks = stats.hardestCards.slice(0, 4).map((card) => card.phrase_de);

  let productionPrompt: MonthlyProductionPrompt = buildFallbackProductionPrompt(
    profile.phase,
    targetChunks,
    topPattern
  );

  if (c.env.AI) {
    try {
      const { data } = await runLlmJson(
        c.env,
        [
          {
            role: "system",
            content: "You are a concise DaF coach. Return strictly valid JSON only.",
          },
          {
            role: "user",
            content: buildMonthlyProductionPrompt(
              profile.phase,
              targetChunks,
              topPattern
            ),
          },
        ],
        ProductionPromptAiSchema,
        { maxTokens: 500, temperature: 0.6 }
      );
      productionPrompt = {
        ...data,
        targetChunks,
      };
    } catch {
      // Deterministic fallback prompt already set
    }
  }

  const nowIso = new Date().toISOString();
  const id = crypto.randomUUID();
  await c.env.DB.prepare(
    `INSERT INTO monthly_reviews
     (id, user_id, month_key, phase, stats_json, drill_items_json, production_prompt_json, production_response, verdict_json, drill_score_pct, production_score_pct, overall_score_pct, status, sent_to_telegram, started_at, completed_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, '', '{}', NULL, NULL, NULL, 'in_progress', 0, ?, NULL, ?)
     ON CONFLICT(user_id, month_key) DO UPDATE SET
       phase = excluded.phase,
       stats_json = excluded.stats_json,
       drill_items_json = excluded.drill_items_json,
       production_prompt_json = excluded.production_prompt_json,
       production_response = '',
       verdict_json = '{}',
       drill_score_pct = NULL,
       production_score_pct = NULL,
       overall_score_pct = NULL,
       status = 'in_progress',
       sent_to_telegram = 0,
       started_at = excluded.started_at,
       completed_at = NULL,
       updated_at = excluded.updated_at`
  )
    .bind(
      id,
      userId,
      monthKey,
      profile.phase,
      JSON.stringify(stats),
      JSON.stringify(drillItems),
      JSON.stringify(productionPrompt),
      nowIso,
      nowIso
    )
    .run();

  const saved = await c.env.DB.prepare(
    "SELECT * FROM monthly_reviews WHERE user_id = ? AND month_key = ?"
  )
    .bind(userId, monthKey)
    .first<RawMonthlyRow>();

  return c.json({ review: saved ? mapMonthlyRow(saved) : null, resumed: false }, 201);
});

const DrillAnswerSchema = z.object({
  monthKey: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  itemId: z.string().min(1),
  answerText: z.string().min(1).max(600),
});

monthlyRoutes.post("/monthly/checkpoint/drill", async (c) => {
  const userId = c.get("userId");
  const parsed = DrillAnswerSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "Введи або надиктуй відповідь німецькою." }, 400);
  }

  const row = await c.env.DB.prepare(
    "SELECT * FROM monthly_reviews WHERE user_id = ? AND month_key = ?"
  )
    .bind(userId, parsed.data.monthKey)
    .first<RawMonthlyRow>();
  if (!row) {
    return c.json({ error: "Місячний чекпоінт ще не запущено." }, 404);
  }

  const items = safeJsonParse<MonthlyDrillItem[]>(row.drill_items_json, []);
  const idx = items.findIndex((i) => i.id === parsed.data.itemId);
  if (idx === -1) {
    return c.json({ error: "Пункт чекпоінту не знайдено." }, 404);
  }

  const evalResult = evaluateMonthlyDrillAnswer(items[idx], parsed.data.answerText);
  items[idx] = {
    ...items[idx],
    userAttempt: parsed.data.answerText.trim(),
    passed: evalResult.passed,
    feedbackUk: evalResult.feedbackUk,
  };

  const attempted = items.filter((i) => i.passed !== undefined);
  const passedCount = attempted.filter((i) => i.passed).length;
  const drillScorePct =
    attempted.length > 0 ? Math.round((passedCount / items.length) * 100) : 0;

  await c.env.DB.prepare(
    `UPDATE monthly_reviews
     SET drill_items_json = ?, drill_score_pct = ?, updated_at = ?
     WHERE user_id = ? AND month_key = ?`
  )
    .bind(
      JSON.stringify(items),
      drillScorePct,
      new Date().toISOString(),
      userId,
      parsed.data.monthKey
    )
    .run();

  return c.json({
    item: items[idx],
    drillScorePct,
    allAttempted: attempted.length === items.length,
  });
});

const CompleteCheckpointSchema = z.object({
  monthKey: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  responseText: z.string().min(20).max(5000),
});

const VerdictAiSchema = z.object({
  summaryUk: z.string().min(5).max(600),
  strengthsUk: z.array(z.string().min(1)).max(4).optional().default([]),
  nextMonthFocusUk: z.array(z.string().min(1)).max(4).optional().default([]),
  phaseRecommendation: z
    .enum(["stay", "consider_next", "ready_next"])
    .optional()
    .default("stay"),
  phaseNoteUk: z.string().min(4).max(400),
  productionScorePct: z.number().min(0).max(100),
});

monthlyRoutes.post("/monthly/checkpoint/complete", async (c) => {
  const userId = c.get("userId");
  const parsed = CompleteCheckpointSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json(
      { error: "Напиши або надиктуй хоча б 2–3 речення німецькою (від 20 символів)." },
      400
    );
  }

  const row = await c.env.DB.prepare(
    "SELECT * FROM monthly_reviews WHERE user_id = ? AND month_key = ?"
  )
    .bind(userId, parsed.data.monthKey)
    .first<RawMonthlyRow>();
  if (!row) {
    return c.json({ error: "Місячний чекпоінт ще не запущено." }, 404);
  }

  const review = mapMonthlyRow(row);
  const { stats } = await computeMonthlyOverviewStats(c.env.DB, userId, parsed.data.monthKey);
  const responseText = parsed.data.responseText.trim();
  const targetChunks = review.production_prompt?.targetChunks ?? [];
  const coverage = computeChunkCoverage(responseText, targetChunks);
  const nlp = analyzeGermanText(responseText);

  const drillItems = review.drill_items;
  const drillPassed = drillItems.filter((i) => i.passed).length;
  const drillScorePct =
    drillItems.length > 0 ? Math.round((drillPassed / drillItems.length) * 100) : 100;

  let verdict: MonthlyVerdict = buildFallbackMonthlyVerdict({
    drillScorePct,
    coverage,
    nlp,
    phase: review.phase,
    patternStats: stats.patternStats,
  });

  if (c.env.AI) {
    try {
      const nlpSummary = `words=${nlp.wordCount}, connectors=[${nlp.connectorMatches.join(", ")}], NVV=[${nlp.nvvMatches.join(", ")}]`;
      const activeSummary = stats.patternStats
        .filter((p) => p.status === "active")
        .map((p) => `${p.title_uk} (errors=${p.occurrences_30d}, repairs=${p.self_repairs_30d})`)
        .join("; ");

      const { data } = await runLlmJson(
        c.env,
        [
          {
            role: "system",
            content: "You are a concise, honest DaF coach. Return strictly valid JSON only.",
          },
          {
            role: "user",
            content: buildMonthlyVerdictPrompt({
              phase: review.phase,
              monthLabelUk: stats.monthLabelUk,
              drillScorePct,
              responseText,
              chunksUsed: coverage.used,
              chunksMissed: coverage.missed,
              nlpSummary,
              activePatternsSummary: activeSummary,
            }),
          },
        ],
        VerdictAiSchema,
        { maxTokens: 900, temperature: 0.4 }
      );

      verdict = {
        summaryUk: data.summaryUk,
        strengthsUk: data.strengthsUk.length > 0 ? data.strengthsUk : verdict.strengthsUk,
        nextMonthFocusUk:
          data.nextMonthFocusUk.length > 0 ? data.nextMonthFocusUk : verdict.nextMonthFocusUk,
        chunksUsed: coverage.used,
        chunksMissed: coverage.missed,
        phaseRecommendation: data.phaseRecommendation,
        phaseNoteUk: data.phaseNoteUk,
        productionScorePct: Math.round(data.productionScorePct),
      };
    } catch {
      // Deterministic fallback verdict already computed
    }
  }

  const overallScorePct = Math.round(
    drillScorePct * 0.4 + verdict.productionScorePct * 0.6
  );
  const nowIso = new Date().toISOString();

  await c.env.DB.prepare(
    `UPDATE monthly_reviews
     SET stats_json = ?,
         production_response = ?,
         verdict_json = ?,
         drill_score_pct = ?,
         production_score_pct = ?,
         overall_score_pct = ?,
         status = 'completed',
         completed_at = ?,
         updated_at = ?
     WHERE user_id = ? AND month_key = ?`
  )
    .bind(
      JSON.stringify(stats),
      responseText,
      JSON.stringify(verdict),
      drillScorePct,
      verdict.productionScorePct,
      overallScorePct,
      nowIso,
      nowIso,
      userId,
      parsed.data.monthKey
    )
    .run();

  const updated = await c.env.DB.prepare(
    "SELECT * FROM monthly_reviews WHERE user_id = ? AND month_key = ?"
  )
    .bind(userId, parsed.data.monthKey)
    .first<RawMonthlyRow>();

  return c.json({ review: updated ? mapMonthlyRow(updated) : null });
});

const SendTelegramSchema = z.object({
  monthKey: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
});

monthlyRoutes.post("/monthly/checkpoint/send-telegram", async (c) => {
  const userId = c.get("userId");
  const parsed = SendTelegramSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "Некоректний місяць." }, 400);
  }

  const profile = await getUserProfile(c.env.DB, userId);
  if (!c.env.TELEGRAM_BOT_TOKEN || !profile.telegram_chat_id) {
    return c.json(
      {
        error: "Telegram Bot ще не підключений. Напиши /start боту, щоб отримувати підсумки.",
      },
      400
    );
  }

  const row = await c.env.DB.prepare(
    "SELECT * FROM monthly_reviews WHERE user_id = ? AND month_key = ?"
  )
    .bind(userId, parsed.data.monthKey)
    .first<RawMonthlyRow>();
  if (!row) {
    return c.json({ error: "Місячний підсумок не знайдено." }, 404);
  }

  const review = mapMonthlyRow(row);
  const label = review.stats.monthLabelUk ?? getMonthRangeUtc(review.month_key).monthLabelUk;
  const text =
    `📅 <b>Підсумок місяця: ${label}</b>\n` +
    `• Активних днів: <b>${review.stats.activeDays ?? 0} / ${review.stats.targetMonthlyDays ?? 24}</b>\n` +
    `• Живого мовлення: <b>~${review.stats.estimatedSpeakingMinutes ?? 0} хв</b>\n` +
    `• Повторень карток: <b>${review.stats.cardsReviewed ?? 0}</b>\n` +
    (review.overall_score_pct !== null
      ? `• Бал чекпоінту: <b>${review.overall_score_pct}%</b> (ремонт: ${review.drill_score_pct ?? 0}%, практика: ${review.production_score_pct ?? 0}%)\n`
      : "") +
    (review.verdict?.summaryUk ? `\n${review.verdict.summaryUk}` : "");

  const sent = await sendTelegramMessage(
    c.env.TELEGRAM_BOT_TOKEN,
    profile.telegram_chat_id,
    text,
    c.env.APP_PUBLIC_URL
  );

  if (sent) {
    await c.env.DB.prepare(
      "UPDATE monthly_reviews SET sent_to_telegram = 1, updated_at = ? WHERE user_id = ? AND month_key = ?"
    )
      .bind(new Date().toISOString(), userId, parsed.data.monthKey)
      .run();
  }

  return c.json({ sent });
});
