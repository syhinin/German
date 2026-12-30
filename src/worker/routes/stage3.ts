import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv, AppVariables } from "../types";
import type {
  ExamJudgeResult,
  ExamSimulation,
  GermanNlpMetrics,
  InterleavingCategory,
  InterleavingItem,
  Phase,
  RegisterFlipResult,
  WritingFeedback,
  WritingSubmission,
} from "../../shared/types";
import {
  EXAM_LESEN_TASKS,
  EXAM_PROMPT_TASKS,
  REGISTER_FLIP_TASKS,
  WRITING_SPRINT_TASKS,
} from "../../shared/stage3-tasks";
import { analyzeGermanText, interleaveByCategory } from "../lib/german-nlp";
import { getIsoDateUtc, getUserProfile } from "../lib/db-helpers";
import { AiServiceError, runLlmJson } from "../lib/ai";
import {
  buildExamJudgePrompt,
  buildInterleavingSemanticCheckPrompt,
  buildRegisterFlipPrompt,
  buildWritingReviewPrompt,
} from "../lib/prompts";

export const stage3Routes = new Hono<{
  Bindings: AppEnv;
  Variables: AppVariables;
}>();

interface RawInterleavingRow {
  id: string;
  phase: number;
  category: string;
  prompt_uk: string;
  source_sentence_de: string;
  target_structure: string;
  answer_de: string;
  accepted_variants_json: string;
  contrast_note_uk: string;
  attempts: number;
  correct: number;
  last_seen_at: string | null;
  source: string;
}

function mapInterleaving(row: RawInterleavingRow): InterleavingItem {
  let variants: string[];
  try {
    variants = JSON.parse(row.accepted_variants_json) as string[];
  } catch {
    variants = [];
  }
  return {
    id: row.id,
    phase: row.phase as Phase,
    category: row.category as InterleavingCategory,
    prompt_uk: row.prompt_uk,
    source_sentence_de: row.source_sentence_de,
    target_structure: row.target_structure,
    answer_de: row.answer_de,
    accepted_variants: variants,
    contrast_note_uk: row.contrast_note_uk,
    attempts: row.attempts,
    correct: row.correct,
    last_seen_at: row.last_seen_at,
    source: row.source,
  };
}

function normalizeGerman(input: string): string {
  return input
    .toLowerCase()
    .replace(/[.,!?;:"„“‚‘'()[\]]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function formatNlpSummary(m: GermanNlpMetrics): string {
  return `words=${m.wordCount}, sentences=${m.sentenceCount}, avgClauseLen=${m.avgClauseLength}, TTR=${m.lexicalDiversityTtr}, NVV=[${m.nvvMatches.join(", ")}], connectors=[${m.connectorMatches.join(", ")}], Modalpartikeln=[${m.modalPartikelnMatches.join(", ")}], nominal=${m.nominalisierungCount}, passivErsatz=${m.passivErsatzCount}, konjunktiv=${m.konjunktivCount}, b1Overuse=${m.b1OveruseCount}`;
}

// ===== 1. INTERLEAVING ARENA =====

stage3Routes.get("/interleaving/deck", async (c) => {
  const userId = c.get("userId");
  const profile = await getUserProfile(c.env.DB, userId);
  const phaseParam = c.req.query("phase");
  const phase: Phase =
    phaseParam === "0" || phaseParam === "1" || phaseParam === "2"
      ? (Number(phaseParam) as Phase)
      : profile.phase;

  const { results } = await c.env.DB.prepare(
    `SELECT
       ii.id, ii.phase, ii.category, ii.prompt_uk, ii.source_sentence_de,
       ii.target_structure, ii.answer_de, ii.accepted_variants_json,
       ii.contrast_note_uk,
       COALESCE(uip.attempts, 0) AS attempts,
       COALESCE(uip.correct, 0) AS correct,
       uip.last_seen_at AS last_seen_at,
       ii.source
     FROM interleaving_items ii
     LEFT JOIN user_interleaving_progress uip
       ON uip.item_id = ii.id AND uip.user_id = ?
     WHERE ii.phase <= ? AND (ii.user_id IS NULL OR ii.user_id = ?)
     ORDER BY (CASE WHEN ii.phase = ? THEN 0 ELSE 1 END) ASC,
              COALESCE(uip.attempts, 0) ASC,
              uip.last_seen_at ASC
     LIMIT 36`
  )
    .bind(userId, phase, userId, phase)
    .all<RawInterleavingRow>();

  const mapped = results.map(mapInterleaving);
  const deck = interleaveByCategory(mapped);

  const totalAttempts = mapped.reduce((s, i) => s + i.attempts, 0);
  const totalCorrect = mapped.reduce((s, i) => s + i.correct, 0);

  return c.json({
    phase,
    deck,
    stats: {
      totalItems: mapped.length,
      totalAttempts,
      accuracyPct:
        totalAttempts > 0 ? Math.round((totalCorrect / totalAttempts) * 100) : null,
    },
  });
});

const InterleavingAnswerSchema = z.object({
  itemId: z.string().min(1),
  answerText: z.string().min(1).max(600),
});

const SemanticCheckSchema = z.object({
  correct: z.boolean(),
  noteUk: z.string().min(1),
});

stage3Routes.post("/interleaving/answer", async (c) => {
  const parsed = InterleavingAnswerSchema.safeParse(
    await c.req.json().catch(() => null)
  );
  if (!parsed.success) {
    return c.json({ error: "Введи або надиктуй свою відповідь." }, 400);
  }

  const userId = c.get("userId");
  const row = await c.env.DB.prepare(
    `SELECT
       ii.id, ii.phase, ii.category, ii.prompt_uk, ii.source_sentence_de,
       ii.target_structure, ii.answer_de, ii.accepted_variants_json,
       ii.contrast_note_uk,
       COALESCE(uip.attempts, 0) AS attempts,
       COALESCE(uip.correct, 0) AS correct,
       uip.last_seen_at AS last_seen_at,
       ii.source
     FROM interleaving_items ii
     LEFT JOIN user_interleaving_progress uip
       ON uip.item_id = ii.id AND uip.user_id = ?
     WHERE ii.id = ? AND (ii.user_id IS NULL OR ii.user_id = ?)`
  )
    .bind(userId, parsed.data.itemId, userId)
    .first<RawInterleavingRow>();
  if (!row) {
    return c.json({ error: "Завдання не знайдено." }, 404);
  }

  const item = mapInterleaving(row);
  const normUser = normalizeGerman(parsed.data.answerText);
  const normAccepted = [item.answer_de, ...item.accepted_variants].map(
    normalizeGerman
  );

  let isCorrect = normAccepted.some(
    (a) => a === normUser || (normUser.length >= 4 && a.includes(normUser) && normUser.split(" ").length >= a.split(" ").length - 2)
  );
  let noteUk = isCorrect ? "Точно в ціль!" : item.contrast_note_uk;

  if (!isCorrect) {
    try {
      const { data } = await runLlmJson(
        c.env,
        [
          {
            role: "system",
            content: "You evaluate short German grammar transformations. Return JSON only.",
          },
          {
            role: "user",
            content: buildInterleavingSemanticCheckPrompt(
              item,
              parsed.data.answerText
            ),
          },
        ],
        SemanticCheckSchema,
        { maxTokens: 200, temperature: 0.1 }
      );
      isCorrect = data.correct;
      noteUk = data.noteUk || item.contrast_note_uk;
    } catch {
      // Fallback safely to exact/contrastive note if AI unavailable
      noteUk = item.contrast_note_uk;
    }
  }

  const nowIso = new Date().toISOString();
  await c.env.DB.prepare(
    `INSERT INTO user_interleaving_progress
       (user_id, item_id, attempts, correct, last_seen_at)
     VALUES (?, ?, 1, ?, ?)
     ON CONFLICT(user_id, item_id) DO UPDATE SET
       attempts = attempts + 1,
       correct = correct + excluded.correct,
       last_seen_at = excluded.last_seen_at`
  )
    .bind(userId, item.id, isCorrect ? 1 : 0, nowIso)
    .run();

  return c.json({
    correct: isCorrect,
    canonicalAnswer: item.answer_de,
    contrastNoteUk: noteUk,
    requeueAfter: isCorrect ? null : 3,
  });
});

// ===== 2. REGISTER-FLIP =====

stage3Routes.get("/register-flip/tasks", async (c) => {
  const userId = c.get("userId");
  const profile = await getUserProfile(c.env.DB, userId);
  const tasks = REGISTER_FLIP_TASKS.filter((t) => t.phase <= profile.phase).sort(
    (a, b) => (a.phase === profile.phase ? -1 : 1) - (b.phase === profile.phase ? -1 : 1)
  );

  const { results } = await c.env.DB.prepare(
    "SELECT * FROM writing_submissions WHERE user_id = ? AND kind = 'register_flip' ORDER BY created_at DESC LIMIT 8"
  )
    .bind(userId)
    .all<Record<string, unknown>>();

  return c.json({ tasks, recent: results });
});

const RegisterFlipSubmitSchema = z.object({
  taskId: z.string().min(1),
  informalText: z.string().min(3).max(2000),
  formalText: z.string().min(3).max(2000),
});

const RegisterFlipAiSchema = z.object({
  informalScore: z.number().min(0).max(100),
  formalScore: z.number().min(0).max(100),
  informalFeedbackUk: z.string().min(1),
  formalFeedbackUk: z.string().min(1),
  violationsUk: z.array(z.string()).max(6).optional().default([]),
  idealInformalDe: z.string().min(1),
  idealFormalDe: z.string().min(1),
  chunks: z
    .array(
      z.object({
        phraseDe: z.string().min(1),
        articleOrPattern: z.string().optional().default(""),
        translationUk: z.string().min(1),
        contextSentence: z.string().min(1),
        register: z
          .enum(["standard", "umgangssprache", "bildungssprache"])
          .optional()
          .default("bildungssprache"),
      })
    )
    .max(4)
    .optional()
    .default([]),
});

stage3Routes.post("/register-flip/evaluate", async (c) => {
  const parsed = RegisterFlipSubmitSchema.safeParse(
    await c.req.json().catch(() => null)
  );
  if (!parsed.success) {
    return c.json({ error: "Заповни обидві версії — неформальну та офіційну." }, 400);
  }

  const task = REGISTER_FLIP_TASKS.find((t) => t.id === parsed.data.taskId);
  if (!task) {
    return c.json({ error: "Завдання не знайдено." }, 404);
  }

  const userId = c.get("userId");
  const profile = await getUserProfile(c.env.DB, userId);
  const nlpInformal = analyzeGermanText(parsed.data.informalText);
  const nlpFormal = analyzeGermanText(parsed.data.formalText);

  try {
    const { data } = await runLlmJson(
      c.env,
      [
        {
          role: "system",
          content: "You evaluate German register switching (Umgangssprache vs Bildungssprache). Return JSON only.",
        },
        {
          role: "user",
          content: buildRegisterFlipPrompt(
            profile.phase,
            task.situationUk,
            parsed.data.informalText,
            parsed.data.formalText,
            formatNlpSummary(nlpInformal),
            formatNlpSummary(nlpFormal)
          ),
        },
      ],
      RegisterFlipAiSchema,
      { maxTokens: 900, temperature: 0.35 }
    );

    const id = crypto.randomUUID();
    const now = new Date();
    const result: RegisterFlipResult = {
      submissionId: id,
      informalScore: Math.round(data.informalScore),
      formalScore: Math.round(data.formalScore),
      informalFeedbackUk: data.informalFeedbackUk,
      formalFeedbackUk: data.formalFeedbackUk,
      violationsUk: data.violationsUk,
      idealInformalDe: data.idealInformalDe,
      idealFormalDe: data.idealFormalDe,
      chunks: data.chunks,
      nlpInformal,
      nlpFormal,
    };

    await c.env.DB.prepare(
      `INSERT INTO writing_submissions
       (id, user_id, session_date, phase, kind, prompt_title, prompt_text, submission_text, secondary_text, word_count, nlp_metrics_json, feedback_json, created_at)
       VALUES (?, ?, ?, ?, 'register_flip', ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        id,
        userId,
        getIsoDateUtc(now),
        profile.phase,
        task.titleUk,
        task.situationUk,
        parsed.data.informalText.trim(),
        parsed.data.formalText.trim(),
        nlpInformal.wordCount + nlpFormal.wordCount,
        JSON.stringify({ informal: nlpInformal, formal: nlpFormal }),
        JSON.stringify(result),
        now.toISOString()
      )
      .run();

    return c.json({ result });
  } catch (err) {
    if (err instanceof AiServiceError) {
      return c.json({ error: err.message }, err.status as 502 | 503);
    }
    throw err;
  }
});

// ===== 3. WRITING SPRINTS (DUAL-MODE SYNTAX FEEDBACK) =====

interface RawWritingRow {
  id: string;
  session_date: string;
  phase: number;
  kind: string;
  prompt_title: string;
  prompt_text: string;
  submission_text: string;
  secondary_text: string | null;
  word_count: number;
  nlp_metrics_json: string;
  feedback_json: string;
  created_at: string;
}

function mapWritingRow(row: RawWritingRow): WritingSubmission {
  return {
    id: row.id,
    session_date: row.session_date,
    phase: row.phase as Phase,
    kind: row.kind,
    prompt_title: row.prompt_title,
    prompt_text: row.prompt_text,
    submission_text: row.submission_text,
    secondary_text: row.secondary_text,
    word_count: row.word_count,
    nlp_metrics: JSON.parse(row.nlp_metrics_json || "{}") as GermanNlpMetrics,
    feedback: JSON.parse(row.feedback_json || "{}") as WritingFeedback,
    created_at: row.created_at,
  };
}

stage3Routes.get("/writing/tasks", async (c) => {
  const userId = c.get("userId");
  const profile = await getUserProfile(c.env.DB, userId);
  const { results } = await c.env.DB.prepare(
    `SELECT * FROM writing_submissions
     WHERE user_id = ? AND kind != 'register_flip'
     ORDER BY created_at DESC LIMIT 12`
  )
    .bind(userId)
    .all<RawWritingRow>();

  const tasks = WRITING_SPRINT_TASKS.filter((t) => t.phase <= profile.phase).sort(
    (a, b) => (a.phase === profile.phase ? -1 : 1) - (b.phase === profile.phase ? -1 : 1)
  );

  return c.json({
    tasks,
    recent: results.map(mapWritingRow),
  });
});

const WritingSubmitSchema = z.object({
  taskId: z.string().min(1),
  text: z.string().min(10).max(8000),
});

const WritingAiSchema = z.object({
  scorePct: z.number().min(0).max(100),
  knockoutTriggered: z.boolean(),
  satzklammerCheckUk: z.string().min(1),
  registerCheckUk: z.string().min(1),
  corrections: z
    .array(
      z.object({
        wrong: z.string().min(1),
        right: z.string().min(1),
        reasonUk: z.string().min(1),
      })
    )
    .max(5)
    .optional()
    .default([]),
  upgrades: z
    .array(
      z.object({
        original: z.string().min(1),
        improved: z.string().min(1),
        phraseDe: z.string().min(1),
        translationUk: z.string().min(1),
        contextSentence: z.string().min(1),
      })
    )
    .max(4)
    .optional()
    .default([]),
});

stage3Routes.post("/writing/submit", async (c) => {
  const parsed = WritingSubmitSchema.safeParse(
    await c.req.json().catch(() => null)
  );
  if (!parsed.success) {
    return c.json({ error: "Напиши текст німецькою (мінімум 10 символів)." }, 400);
  }

  const task = WRITING_SPRINT_TASKS.find((t) => t.id === parsed.data.taskId);
  if (!task) {
    return c.json({ error: "Завдання не знайдено." }, 404);
  }

  const userId = c.get("userId");
  const profile = await getUserProfile(c.env.DB, userId);
  const nlp = analyzeGermanText(parsed.data.text);

  try {
    const { data } = await runLlmJson(
      c.env,
      [
        {
          role: "system",
          content: "You are a strict DaF written-syntax examiner. Return JSON only.",
        },
        {
          role: "user",
          content: buildWritingReviewPrompt(
            profile.phase,
            task.kind,
            task.promptDe,
            parsed.data.text,
            task.targetWords,
            task.knockoutMinWords,
            nlp.wordCount,
            formatNlpSummary(nlp)
          ),
        },
      ],
      WritingAiSchema,
      { maxTokens: 1100, temperature: 0.3 }
    );

    const feedback: WritingFeedback = {
      ...data,
      scorePct: Math.round(data.scorePct),
      knockoutTriggered: nlp.wordCount < task.knockoutMinWords,
    };

    const id = crypto.randomUUID();
    const now = new Date();
    await c.env.DB.prepare(
      `INSERT INTO writing_submissions
       (id, user_id, session_date, phase, kind, prompt_title, prompt_text, submission_text, word_count, nlp_metrics_json, feedback_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        id,
        userId,
        getIsoDateUtc(now),
        profile.phase,
        task.kind,
        task.titleUk,
        task.promptDe,
        parsed.data.text.trim(),
        nlp.wordCount,
        JSON.stringify(nlp),
        JSON.stringify(feedback),
        now.toISOString()
      )
      .run();

    const row = await c.env.DB.prepare(
      "SELECT * FROM writing_submissions WHERE id = ? AND user_id = ?"
    )
      .bind(id, userId)
      .first<RawWritingRow>();

    return c.json({ submission: row ? mapWritingRow(row) : null });
  } catch (err) {
    if (err instanceof AiServiceError) {
      return c.json({ error: err.message }, err.status as 502 | 503);
    }
    throw err;
  }
});

// ===== 4. GOETHE C1 (2024) / TELC C1 MICRO-SIMULATOR (HYBRID DUAL-JUDGE) =====

interface RawExamRow {
  id: string;
  exam_type: string;
  module: string;
  task_title: string;
  submission_text: string;
  nlp_metrics_json: string;
  judge1_json: string;
  judge2_json: string;
  judge3_json: string | null;
  score_low: number;
  score_high: number;
  pass_threshold: number;
  ready_buffer_met: number;
  created_at: string;
}

function mapExamRow(row: RawExamRow): ExamSimulation {
  return {
    id: row.id,
    exam_type: row.exam_type as "goethe" | "telc",
    module: row.module as "lesen" | "schreiben" | "sprechen",
    task_title: row.task_title,
    submission_text: row.submission_text,
    nlp_metrics: JSON.parse(row.nlp_metrics_json || "{}") as GermanNlpMetrics,
    judge1: JSON.parse(row.judge1_json || "{}") as ExamJudgeResult,
    judge2: JSON.parse(row.judge2_json || "{}") as ExamJudgeResult,
    judge3: row.judge3_json
      ? (JSON.parse(row.judge3_json) as ExamJudgeResult)
      : null,
    score_low: row.score_low,
    score_high: row.score_high,
    pass_threshold: row.pass_threshold,
    ready_buffer_met: Boolean(row.ready_buffer_met),
    created_at: row.created_at,
  };
}

stage3Routes.get("/exam/tasks", async (c) => {
  const userId = c.get("userId");
  const profile = await getUserProfile(c.env.DB, userId);
  const { results } = await c.env.DB.prepare(
    "SELECT * FROM exam_simulations WHERE user_id = ? ORDER BY created_at DESC LIMIT 20"
  )
    .bind(userId)
    .all<RawExamRow>();
  const history = results.map(mapExamRow);
  const last3 = history.slice(0, 3);
  const readyForRealExam =
    last3.length === 3 && last3.every((s) => s.ready_buffer_met);

  const targetLevel: "B1" | "B2" | "C1" =
    profile.phase === 0 ? "B1" : profile.phase === 1 ? "B2" : "C1";

  return c.json({
    targetLevel,
    lesenTasks: EXAM_LESEN_TASKS.filter((t) => t.phase === profile.phase),
    promptTasks: EXAM_PROMPT_TASKS.filter((t) => t.phase === profile.phase),
    history,
    readyForRealExam,
  });
});

const ExamJudgeAiSchema = z.object({
  totalPct: z.number().min(0).max(100),
  criteria: z
    .array(
      z.object({
        name: z.string().min(1),
        score: z.number().min(0).max(100),
        maxScore: z.number().min(1).max(100),
        noteUk: z.string().optional().default(""),
      })
    )
    .min(1)
    .max(5),
  summaryUk: z.string().min(1),
});

const ExamSimulateSchema = z.discriminatedUnion("module", [
  z.object({
    module: z.literal("lesen"),
    taskId: z.string().min(1),
    answers: z.record(z.string(), z.number().int().min(0).max(3)),
  }),
  z.object({
    module: z.enum(["schreiben", "sprechen"]),
    taskId: z.string().min(1),
    text: z.string().min(15).max(10000),
  }),
]);

stage3Routes.post("/exam/simulate", async (c) => {
  const parsed = ExamSimulateSchema.safeParse(
    await c.req.json().catch(() => null)
  );
  if (!parsed.success) {
    return c.json({ error: "Некоректні дані екзаменаційної симуляції." }, 400);
  }

  const nowIso = new Date().toISOString();
  const id = crypto.randomUUID();
  const userId = c.get("userId");

  // Deterministic Lesen / Sprachbausteine grading (0 LLM leniency bias!)
  if (parsed.data.module === "lesen") {
    const lesenAnswers = parsed.data.answers;
    const task = EXAM_LESEN_TASKS.find((t) => t.id === parsed.data.taskId);
    if (!task) return c.json({ error: "Завдання Lesen не знайдено." }, 404);

    let correctCount = 0;
    const gapResults = task.gaps.map((g) => {
      const picked = lesenAnswers[String(g.gapNumber)];
      const ok = picked === g.correctIndex;
      if (ok) correctCount++;
      return {
        gapNumber: g.gapNumber,
        picked: picked ?? null,
        correctIndex: g.correctIndex,
        correct: ok,
        correctWord: g.options[g.correctIndex],
        explanationUk: g.explanationUk,
      };
    });

    const pct = Math.round((correctCount / task.gaps.length) * 100);
    const taskLevel: "B1" | "B2" | "C1" =
      task.phase === 0 ? "B1" : task.phase === 1 ? "B2" : "C1";
    const detJudge: ExamJudgeResult = {
      role: "deterministic",
      totalPct: pct,
      criteria: [
        {
          name: task.examType === "goethe" ? `Lesen (${taskLevel})` : `Sprachbausteine (${taskLevel})`,
          score: correctCount,
          maxScore: task.gaps.length,
          noteUk: `${correctCount} із ${task.gaps.length} правильних відповідей`,
        },
      ],
      summaryUk:
        pct >= 72
          ? `Сильний результат рівня ${taskLevel} із запасом безпеки!`
          : pct >= 60
          ? `Межа проходження ${taskLevel} (60%). Потрібен запас ≥72%.`
          : `Потрібно ще закріпити структури ${taskLevel} в Інтерлівінг-арені.`,
    };

    const emptyNlp = analyzeGermanText("");
    await c.env.DB.prepare(
      `INSERT INTO exam_simulations
       (id, user_id, exam_type, module, task_title, submission_text, nlp_metrics_json, judge1_json, judge2_json, judge3_json, score_low, score_high, pass_threshold, ready_buffer_met, created_at)
       VALUES (?, ?, ?, 'lesen', ?, ?, ?, ?, ?, NULL, ?, ?, 60, ?, ?)`
    )
      .bind(
        id,
        userId,
        task.examType,
        task.title,
        JSON.stringify(parsed.data.answers),
        JSON.stringify(emptyNlp),
        JSON.stringify(detJudge),
        JSON.stringify(detJudge),
        pct,
        pct,
        pct >= 72 ? 1 : 0,
        nowIso
      )
      .run();

    const row = await c.env.DB.prepare(
      "SELECT * FROM exam_simulations WHERE id = ? AND user_id = ?"
    )
      .bind(id, userId)
      .first<RawExamRow>();

    return c.json({
      simulation: row ? mapExamRow(row) : null,
      gapResults,
    });
  }

  // Hybrid Dual-Judge (+ Arbitrator if divergence > 15%) for Schreiben / Sprechen
  const task = EXAM_PROMPT_TASKS.find((t) => t.id === parsed.data.taskId);
  if (!task) return c.json({ error: "Завдання не знайдено." }, 404);

  const nlp = analyzeGermanText(parsed.data.text);
  const nlpSummary = formatNlpSummary(nlp);
  const targetLevel: "B1" | "B2" | "C1" =
    task.phase === 0 ? "B1" : task.phase === 1 ? "B2" : "C1";

  try {
    const [res1, res2] = await Promise.all([
      runLlmJson(
        c.env,
        [
          {
            role: "system",
            content: `You are a strict certified ${targetLevel} examiner. Return JSON only.`,
          },
          {
            role: "user",
            content: buildExamJudgePrompt(
              "strict_structural",
              task.examType,
              task.module,
              task.promptDe,
              parsed.data.text,
              nlpSummary,
              undefined,
              targetLevel
            ),
          },
        ],
        ExamJudgeAiSchema,
        { maxTokens: 700, temperature: 0.2 }
      ),
      runLlmJson(
        c.env,
        [
          {
            role: "system",
            content: `You are a pragmatic certified ${targetLevel} examiner. Return JSON only.`,
          },
          {
            role: "user",
            content: buildExamJudgePrompt(
              "pragmatic_communicative",
              task.examType,
              task.module,
              task.promptDe,
              parsed.data.text,
              nlpSummary,
              undefined,
              targetLevel
            ),
          },
        ],
        ExamJudgeAiSchema,
        { maxTokens: 700, temperature: 0.35 }
      ),
    ]);

    const judge1: ExamJudgeResult = {
      role: "strict_structural",
      ...res1.data,
      totalPct: Math.round(res1.data.totalPct),
    };
    const judge2: ExamJudgeResult = {
      role: "pragmatic_communicative",
      ...res2.data,
      totalPct: Math.round(res2.data.totalPct),
    };

    let judge3: ExamJudgeResult | null = null;
    if (Math.abs(judge1.totalPct - judge2.totalPct) > 15) {
      const res3 = await runLlmJson(
        c.env,
        [
          {
            role: "system",
            content: `You are a senior ${targetLevel} arbitration examiner. Return JSON only.`,
          },
          {
            role: "user",
            content: buildExamJudgePrompt(
              "arbitrator",
              task.examType,
              task.module,
              task.promptDe,
              parsed.data.text,
              nlpSummary,
              `Judge1=${judge1.totalPct}%, Judge2=${judge2.totalPct}%`,
              targetLevel
            ),
          },
        ],
        ExamJudgeAiSchema,
        { maxTokens: 700, temperature: 0.2 }
      );
      judge3 = {
        role: "arbitrator",
        ...res3.data,
        totalPct: Math.round(res3.data.totalPct),
      };
    }

    const allScores = judge3
      ? [judge1.totalPct, judge2.totalPct, judge3.totalPct]
      : [judge1.totalPct, judge2.totalPct];
    // Apply conservative -5 leniency bias guard to lower bound
    const rawMin = Math.min(...allScores);
    const rawMax = Math.max(...allScores);
    const scoreLow =
      nlp.wordCount < task.knockoutMinWords ? 0 : Math.max(0, rawMin - 5);
    const scoreHigh =
      nlp.wordCount < task.knockoutMinWords ? 0 : Math.min(100, rawMax);
    const readyBufferMet = scoreLow >= 72;

    await c.env.DB.prepare(
      `INSERT INTO exam_simulations
       (id, user_id, exam_type, module, task_title, submission_text, nlp_metrics_json, judge1_json, judge2_json, judge3_json, score_low, score_high, pass_threshold, ready_buffer_met, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 60, ?, ?)`
    )
      .bind(
        id,
        userId,
        task.examType,
        task.module,
        task.title,
        parsed.data.text.trim(),
        JSON.stringify(nlp),
        JSON.stringify(judge1),
        JSON.stringify(judge2),
        judge3 ? JSON.stringify(judge3) : null,
        scoreLow,
        scoreHigh,
        readyBufferMet ? 1 : 0,
        nowIso
      )
      .run();

    const row = await c.env.DB.prepare(
      "SELECT * FROM exam_simulations WHERE id = ? AND user_id = ?"
    )
      .bind(id, userId)
      .first<RawExamRow>();

    return c.json({ simulation: row ? mapExamRow(row) : null });
  } catch (err) {
    if (err instanceof AiServiceError) {
      return c.json({ error: err.message }, err.status as 502 | 503);
    }
    throw err;
  }
});
