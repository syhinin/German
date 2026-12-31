import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv, AppVariables } from "../types";
import type {
  InlineGlossItem,
  SelfRepairItem,
  TranscriptTurn,
  UpgradeItem,
} from "../../shared/types";
import { normalizeLookupWord, tokenizeGermanText } from "../../shared/german-tokenize";
import { buildLookupCacheKey } from "../lib/dictionary";
import {
  getActivePatterns,
  getAllScenariosForPhase,
  getIsoDateUtc,
  getIsoDayOfWeek,
  getScenarioById,
  getSessionById,
  getUserProfile,
} from "../lib/db-helpers";
import { AiServiceError, runLlmJson, type ChatMessage } from "../lib/ai";
import {
  buildDialogueSystemPrompt,
  buildPostSessionAnalysisPrompt,
  buildSelfRepairCheckPrompt,
} from "../lib/prompts";
import { detectUsedConnectors } from "../../shared/connector-match";

export const sessionRoutes = new Hono<{
  Bindings: AppEnv;
  Variables: AppVariables;
}>();

const StartSessionSchema = z.object({
  scenarioId: z.string().min(1).optional(),
  splitPart: z.enum(["full", "evening", "morning"]).optional().default("full"),
  forceNew: z.boolean().optional().default(false),
});

const nullableGlossStr = (max: number) =>
  z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    z.string().max(max).nullable().optional()
  );

const CompactGlossItemSchema = z.object({
  w: z.string().min(1).max(80),
  l: z.string().min(1).max(120),
  p: z.preprocess((v) => (typeof v === "string" ? v : ""), z.string().max(120)),
  uk: z.string().min(1).max(200),
  ch: nullableGlossStr(160),
  chUk: nullableGlossStr(200),
  g: nullableGlossStr(320),
});

function parseInlineGloss(raw: unknown): InlineGlossItem[] {
  if (!Array.isArray(raw)) return [];
  const items: InlineGlossItem[] = [];
  for (const el of raw) {
    if (items.length >= 10) break;
    const parsed = CompactGlossItemSchema.safeParse(el);
    if (!parsed.success) continue;
    const d = parsed.data;
    const cleanChunk =
      d.ch && d.ch.trim().toLowerCase() !== d.l.trim().toLowerCase()
        ? d.ch.trim()
        : null;
    items.push({
      word: d.w.trim(),
      lemma_de: d.l.trim(),
      article_or_pattern: d.p.trim(),
      translation_uk: d.uk.trim(),
      chunk_de: cleanChunk,
      chunk_translation_uk: cleanChunk ? d.chUk?.trim() || d.uk.trim() : null,
      grammar_note_uk: d.g?.trim() || null,
      register: "standard",
    });
  }
  return items;
}

const TurnReplySchema = z.object({
  replyDe: z.string().min(1),
  replyUk: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    z.string().max(1500).nullable().optional()
  ),
  recastNoteUk: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    z.string().nullable().optional()
  ),
  hints: z.preprocess(
    (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []),
    z.array(z.string())
  ),
  targetConnectorUsed: z.preprocess((v) => Boolean(v), z.boolean()),
  gloss: z.preprocess(parseInlineGloss, z.array(z.custom<InlineGlossItem>())).optional().default([]),
});

async function persistGlossToCache(
  db: D1Database,
  replyDe: string,
  gloss: InlineGlossItem[]
): Promise<void> {
  if (gloss.length === 0) return;
  try {
    const tokens = tokenizeGermanText(replyDe);
    const sentenceByNorm = new Map<string, string>();
    for (const tok of tokens) {
      if (!tok.isWord) continue;
      const norm = normalizeLookupWord(tok.text);
      if (norm && !sentenceByNorm.has(norm)) {
        sentenceByNorm.set(norm, tok.sentence);
      }
    }

    const nowIso = new Date().toISOString();
    const statements: D1PreparedStatement[] = [];
    for (const item of gloss) {
      const wordNorm = normalizeLookupWord(item.word);
      if (!wordNorm || wordNorm.length < 2) continue;
      const sentence = sentenceByNorm.get(wordNorm) ?? replyDe;
      const cacheKey = await buildLookupCacheKey(item.word, sentence);
      statements.push(
        db
          .prepare(
            `INSERT OR REPLACE INTO word_lookup_cache
             (cache_key, word_norm, lemma_de, article_or_pattern, translation_uk, chunk_de, chunk_translation_uk, grammar_note_uk, split_parts_json, register, created_at, last_used_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`
          )
          .bind(
            cacheKey,
            wordNorm,
            item.lemma_de,
            item.article_or_pattern,
            item.translation_uk,
            item.chunk_de ?? null,
            item.chunk_translation_uk ?? null,
            item.grammar_note_uk ?? null,
            item.register ?? "standard",
            nowIso,
            nowIso
          )
      );
    }
    if (statements.length > 0) {
      await db.batch(statements);
    }
  } catch {
    // Opportunistic cache write must never break the dialogue turn
  }
}

function normalizeRegister(val: unknown): "standard" | "umgangssprache" | "bildungssprache" {
  const s = String(val ?? "").toLowerCase();
  if (s.includes("umgang") || s.includes("informal") || s.includes("casual") || s.includes("spoken")) {
    return "umgangssprache";
  }
  if (s.includes("bildung") || s.includes("formal") || s.includes("exam") || s.includes("academic")) {
    return "bildungssprache";
  }
  return "standard";
}

const AnalysisResultSchema = z.object({
  repairs: z.preprocess(
    (v) => (Array.isArray(v) ? v : []),
    z.array(
      z.object({
        wrongQuote: z.string().min(1),
        promptUk: z.string().min(1),
        grammarHint: z.preprocess((v) => (typeof v === "string" ? v : ""), z.string()),
        targetRight: z.string().min(1),
        patternCode: z.preprocess(
          (v) => (typeof v === "string" && v.trim() ? v.trim() : "general"),
          z.string()
        ),
      })
    )
  ),
  upgrades: z.preprocess(
    (v) => (Array.isArray(v) ? v : []),
    z.array(
      z.object({
        originalPhrase: z.string().min(1),
        noteUk: z.preprocess((v) => (typeof v === "string" ? v : ""), z.string()),
        naturalVersion: z.string().min(1),
        formalVersion: z.string().min(1),
        chunks: z.preprocess(
          (v) => (Array.isArray(v) ? v : []),
          z
            .array(
              z.object({
                phraseDe: z.string().min(1),
                articleOrPattern: z.preprocess((v) => (typeof v === "string" ? v : ""), z.string()),
                translationUk: z.string().min(1),
                contextSentence: z.string().min(1),
                register: z.preprocess(
                  normalizeRegister,
                  z.enum(["standard", "umgangssprache", "bildungssprache"])
                ),
              })
            )
            .transform((arr) => arr.slice(0, 3))
        ),
      })
    )
  ),
  patternStats: z.preprocess(
    (v) => (Array.isArray(v) ? v : []),
    z.array(
      z.object({
        patternCode: z.string().min(1),
        occurrences: z.preprocess((v) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0), z.number().int().min(0)),
        correctUses: z.preprocess((v) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0), z.number().int().min(0)),
      })
    )
  ),
});

const RepairVerdictSchema = z.object({
  passed: z.boolean(),
  feedbackUk: z.string().min(1),
  canonicalDe: z.string().min(1),
});

sessionRoutes.post("/sessions", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const parsed = StartSessionSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: "Некоректні параметри сесії." }, 400);
  }

  const db = c.env.DB;
  const userId = c.get("userId");
  const now = new Date();
  const todayDate = getIsoDateUtc(now);
  const dow = getIsoDayOfWeek(now);
  const profile = await getUserProfile(db, userId);

  // Resume existing session for today if matching scenario and not forcing new
  if (!parsed.data.forceNew) {
    const existing = await db
      .prepare(
        `SELECT id, scenario_id FROM sessions
         WHERE user_id = ? AND session_date = ? AND status != 'completed'
         ORDER BY started_at DESC LIMIT 1`
      )
      .bind(userId, todayDate)
      .first<{ id: string; scenario_id: string | null }>();

    if (
      existing &&
      (!parsed.data.scenarioId || existing.scenario_id === parsed.data.scenarioId)
    ) {
      const session = await getSessionById(db, existing.id, userId);
      const scenario = session?.scenario_id
        ? await getScenarioById(db, session.scenario_id, userId)
        : null;
      return c.json({ session, scenario, resumed: true });
    }
  }

  let scenario = parsed.data.scenarioId
    ? await getScenarioById(db, parsed.data.scenarioId, userId)
    : null;

  if (!scenario) {
    const all = await getAllScenariosForPhase(db, profile.phase, userId);
    const targetDay = dow === 7 ? 6 : dow;
    scenario = all.find((s) => s.day_of_week === targetDay) ?? all[0] ?? null;
  }

  const sessionId = crypto.randomUUID();
  const nowIso = now.toISOString();

  // Seed a friendly German opening turn so the user immediately hears/sees context
  const starterTurns: TranscriptTurn[] = scenario
    ? [
        {
          id: crypto.randomUUID(),
          role: "assistant",
          text:
            profile.phase === 0
              ? `Hallo! Schön, dass du da bist. ${scenario.situation_de.split(".")[0]}. Wie geht es dir damit — womit fangen wir an?`
              : `Hallo! Lass uns direkt starten: ${scenario.situation_de} Was ist deine erste Einschätzung dazu?`,
          translationUk:
            profile.phase === 0
              ? `Привіт! Радий, що ти тут. ${scenario.situation_uk.split(".")[0]}. Як ти до цього ставишся — з чого почнемо?`
              : `Привіт! Почнімо одразу: ${scenario.situation_uk} Яка твоя перша оцінка?`,
          timestamp: nowIso,
          hints: scenario.hints.slice(0, 3),
        },
      ]
    : [];

  await db
    .prepare(
      `INSERT INTO sessions
       (id, user_id, session_date, split_part, phase, day_of_week, scenario_id, status, transcript_json, started_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`
    )
    .bind(
      sessionId,
      userId,
      todayDate,
      parsed.data.splitPart,
      profile.phase,
      dow,
      scenario?.id ?? null,
      JSON.stringify(starterTurns),
      nowIso
    )
    .run();

  if (scenario) {
    await db
      .prepare(
        `INSERT INTO user_scenario_usage (user_id, scenario_id, used_count, last_used_at)
         VALUES (?, ?, 1, ?)
         ON CONFLICT(user_id, scenario_id) DO UPDATE SET
           used_count = used_count + 1,
           last_used_at = excluded.last_used_at`
      )
      .bind(userId, scenario.id, nowIso)
      .run();
  }

  const session = await getSessionById(db, sessionId, userId);
  return c.json({ session, scenario, resumed: false }, 201);
});

sessionRoutes.get("/sessions/:id", async (c) => {
  const userId = c.get("userId");
  const session = await getSessionById(c.env.DB, c.req.param("id"), userId);
  if (!session) {
    return c.json({ error: "Сесію не знайдено." }, 404);
  }
  const scenario = session.scenario_id
    ? await getScenarioById(c.env.DB, session.scenario_id, userId)
    : null;
  return c.json({ session, scenario });
});

const BlocksPatchSchema = z.object({
  fsrs_done: z.boolean().optional(),
  priming_done: z.boolean().optional(),
  dialogue_done: z.boolean().optional(),
  repair_done: z.boolean().optional(),
  upgrade_done: z.boolean().optional(),
  duration_sec: z.number().int().min(0).max(14400).optional(),
  complete: z.boolean().optional(),
});

sessionRoutes.patch("/sessions/:id/blocks", async (c) => {
  const id = c.req.param("id");
  const userId = c.get("userId");
  const session = await getSessionById(c.env.DB, id, userId);
  if (!session) {
    return c.json({ error: "Сесію не знайдено." }, 404);
  }
  const parsed = BlocksPatchSchema.safeParse(await c.req.json());
  if (!parsed.success) {
    return c.json({ error: "Некоректні дані оновлення блоків." }, 400);
  }

  const b = parsed.data;
  const fsrsDone = b.fsrs_done !== undefined ? Number(b.fsrs_done) : Number(session.fsrs_done);
  const primingDone =
    b.priming_done !== undefined ? Number(b.priming_done) : Number(session.priming_done);
  const dialogueDone =
    b.dialogue_done !== undefined ? Number(b.dialogue_done) : Number(session.dialogue_done);
  const repairDone =
    b.repair_done !== undefined ? Number(b.repair_done) : Number(session.repair_done);
  const upgradeDone =
    b.upgrade_done !== undefined ? Number(b.upgrade_done) : Number(session.upgrade_done);
  const durationSec = b.duration_sec ?? session.duration_sec;
  const status = b.complete ? "completed" : session.status;
  const completedAt = b.complete ? new Date().toISOString() : session.completed_at;

  await c.env.DB.prepare(
    `UPDATE sessions
     SET fsrs_done = ?, priming_done = ?, dialogue_done = ?, repair_done = ?, upgrade_done = ?,
         duration_sec = ?, status = ?, completed_at = ?
     WHERE id = ? AND user_id = ?`
  )
    .bind(
      fsrsDone,
      primingDone,
      dialogueDone,
      repairDone,
      upgradeDone,
      durationSec,
      status,
      completedAt,
      id,
      userId
    )
    .run();

  const updated = await getSessionById(c.env.DB, id, userId);
  return c.json({ session: updated });
});

const TurnInputSchema = z.object({
  userText: z.string().min(1).max(2000),
});

sessionRoutes.post("/sessions/:id/turn", async (c) => {
  const id = c.req.param("id");
  const userId = c.get("userId");
  const session = await getSessionById(c.env.DB, id, userId);
  if (!session) {
    return c.json({ error: "Сесію не знайдено." }, 404);
  }

  const parsed = TurnInputSchema.safeParse(await c.req.json());
  if (!parsed.success) {
    return c.json({ error: "Введи або надиктуй повідомлення німецькою." }, 400);
  }

  const userText = parsed.data.userText.trim();
  const [profile, activePatterns, scenario] = await Promise.all([
    getUserProfile(c.env.DB, userId),
    getActivePatterns(c.env.DB, userId),
    session.scenario_id ? getScenarioById(c.env.DB, session.scenario_id, userId) : Promise.resolve(null),
  ]);

  if (!scenario) {
    return c.json({ error: "Для цієї сесії не знайдено сценарій." }, 400);
  }

  const nowIso = new Date().toISOString();
  const userTurn: TranscriptTurn = {
    id: crypto.randomUUID(),
    role: "user",
    text: userText,
    timestamp: nowIso,
  };

  const nextTranscript = [...session.transcript, userTurn];

  const messages: ChatMessage[] = [
    {
      role: "system",
      content: buildDialogueSystemPrompt(profile, scenario, activePatterns),
    },
    ...nextTranscript.slice(-12).map((t) => ({
      role: t.role,
      content: t.text,
    })),
  ];

  try {
    const { data, model } = await runLlmJson(c.env, messages, TurnReplySchema, {
      maxTokens: 1200,
      temperature: 0.7,
    });

    const matchedConnectors = detectUsedConnectors(
      userText,
      scenario.target_connectors
    );

    const gloss = data.gloss ?? [];
    const assistantTurn: TranscriptTurn = {
      id: crypto.randomUUID(),
      role: "assistant",
      text: data.replyDe,
      timestamp: new Date().toISOString(),
      recastNoteUk: data.recastNoteUk ?? null,
      hints: data.hints ?? [],
      targetConnectorUsed: matchedConnectors.length > 0,
      matchedConnectors,
      translationUk: data.replyUk ?? null,
      gloss,
    };

    const fullTranscript = [...nextTranscript, assistantTurn];
    await c.env.DB.prepare(
      "UPDATE sessions SET transcript_json = ?, priming_done = 1 WHERE id = ? AND user_id = ?"
    )
      .bind(JSON.stringify(fullTranscript), id, userId)
      .run();

    await persistGlossToCache(c.env.DB, data.replyDe, gloss);

    return c.json({
      userTurn,
      assistantTurn,
      transcript: fullTranscript,
      model,
    });
  } catch (err) {
    if (err instanceof AiServiceError) {
      // Save user turn anyway so input is never lost
      await c.env.DB.prepare(
        "UPDATE sessions SET transcript_json = ? WHERE id = ? AND user_id = ?"
      )
        .bind(JSON.stringify(nextTranscript), id, userId)
        .run();
      return c.json({ error: err.message, userTurn }, err.status as 502 | 503);
    }
    throw err;
  }
});

sessionRoutes.post("/sessions/:id/analyze", async (c) => {
  const id = c.req.param("id");
  const userId = c.get("userId");
  const session = await getSessionById(c.env.DB, id, userId);
  if (!session) {
    return c.json({ error: "Сесію не знайдено." }, 404);
  }

  const userTurns = session.transcript.filter((t) => t.role === "user");
  if (userTurns.length === 0) {
    return c.json(
      { error: "Спочатку скажи або напиши хоча б 1–2 репліки у діалозі." },
      400
    );
  }

  const [activePatterns, scenario] = await Promise.all([
    getActivePatterns(c.env.DB, userId),
    session.scenario_id ? getScenarioById(c.env.DB, session.scenario_id, userId) : Promise.resolve(null),
  ]);
  const prompt = buildPostSessionAnalysisPrompt(
    session.phase,
    session.transcript,
    activePatterns
  );

  try {
    const { data, model } = await runLlmJson(
      c.env,
      [
        {
          role: "system",
          content: "You are a precise DaF diagnostician. Return strictly valid JSON only.",
        },
        { role: "user", content: prompt },
      ],
      AnalysisResultSchema,
      { maxTokens: 2000, temperature: 0.3 }
    );

    const reviewItems: SelfRepairItem[] = data.repairs.slice(0, 3).map((r) => ({
      id: crypto.randomUUID(),
      wrongQuote: r.wrongQuote,
      promptUk: r.promptUk,
      grammarHint: r.grammarHint,
      targetRight: r.targetRight,
      patternCode: r.patternCode,
      repaired: false,
    }));

    // Catch unfinished placeholder sentences ("... weil ...") if AI missed them
    if (reviewItems.length === 0) {
      const unfinished = userTurns.find((t) => /(\.{3,}|…)\s*$/.test(t.text.trim()));
      if (unfinished) {
        reviewItems.push({
          id: crypto.randomUUID(),
          wrongQuote: unfinished.text.trim(),
          promptUk: "Спробуй договорити це речення повністю до кінця (із дієсловом у потрібному місці).",
          grammarHint: "закінчене речення (Satzklammer)",
          targetRight:
            scenario?.hints?.[0]?.replace(/\s*(\.{3,}|…)\s*$/, " ich noch eine Rückmeldung brauche.") ??
            unfinished.text.replace(/(\.{3,}|…)\s*$/, "").trim(),
          patternCode: activePatterns[0]?.code ?? "satzklammer_nebensatz",
          repaired: false,
        });
      }
    }

    const upgrades: UpgradeItem[] = data.upgrades.slice(0, 3).map((u) => ({
      id: crypto.randomUUID(),
      originalPhrase: u.originalPhrase,
      noteUk: u.noteUk,
      naturalVersion: u.naturalVersion,
      formalVersion: u.formalVersion,
      chunks: u.chunks,
    }));

    // Guarantee Upgrade tab is never blank after completing analysis
    if (upgrades.length === 0) {
      const sampleTurn = userTurns[userTurns.length - 1].text;
      const hintLine =
        scenario?.hints?.find((h) => !h.includes("...")) ??
        scenario?.hints?.[0] ??
        "Ich warte noch auf eine Rückmeldung, weil wir den Termin einhalten müssen.";
      const conn = scenario?.target_connectors?.[0] ?? "weil";
      upgrades.push({
        id: crypto.randomUUID(),
        originalPhrase: sampleTurn,
        noteUk: `Спробуй поєднати власну думку з цільовою зв’язкою «${conn}» у природній і діловій формі.`,
        naturalVersion: hintLine,
        formalVersion: `Könnten wir das kurz abstimmen, ${conn === "weil" ? "weil wir die Frist einhalten möchten" : "damit alle Bescheid wissen"}?`,
        chunks: scenario?.target_connectors?.slice(0, 2).map((tc) => ({
          phraseDe: tc,
          articleOrPattern: "цільова зв’язка сценарію",
          translationUk: `активне вживання «${tc}» у репліці`,
          contextSentence: hintLine,
          register: "standard" as const,
        })) ?? [],
      });
    }

    const nowIso = new Date().toISOString();
    await c.env.DB.prepare(
      `UPDATE sessions
       SET review_items_json = ?, upgrades_json = ?, dialogue_done = 1, status = 'review'
       WHERE id = ? AND user_id = ?`
    )
      .bind(JSON.stringify(reviewItems), JSON.stringify(upgrades), id, userId)
      .run();

    // Update Fossilization Radar 30d counters based on analysis
    for (const stat of data.patternStats) {
      if (stat.occurrences > 0 || stat.correctUses > 0) {
        await c.env.DB.prepare(
          `UPDATE fossilization_patterns
           SET occurrences_30d = occurrences_30d + ?,
               correct_uses_30d = correct_uses_30d + ?,
               last_seen_at = ?
           WHERE code = ? AND user_id = ?`
        )
          .bind(stat.occurrences, stat.correctUses, nowIso, stat.patternCode, userId)
          .run();
      }
    }

    const updated = await getSessionById(c.env.DB, id, userId);
    return c.json({ session: updated, model });
  } catch (err) {
    if (err instanceof AiServiceError) {
      return c.json({ error: err.message }, err.status as 502 | 503);
    }
    throw err;
  }
});

const RepairAttemptSchema = z.object({
  attemptText: z.string().min(1).max(1000),
});

sessionRoutes.post("/sessions/:id/repair/:itemId", async (c) => {
  const sessionId = c.req.param("id");
  const itemId = c.req.param("itemId");
  const userId = c.get("userId");

  const session = await getSessionById(c.env.DB, sessionId, userId);
  if (!session) {
    return c.json({ error: "Сесію не знайдено." }, 404);
  }

  const parsed = RepairAttemptSchema.safeParse(await c.req.json());
  if (!parsed.success) {
    return c.json({ error: "Проговори або введи свій варіант виправлення." }, 400);
  }

  const idx = session.review_items.findIndex((i) => i.id === itemId);
  if (idx === -1) {
    return c.json({ error: "Пункт самовиправлення не знайдено." }, 404);
  }

  const item = session.review_items[idx];
  const attempt = parsed.data.attemptText.trim();

  try {
    const { data } = await runLlmJson(
      c.env,
      [
        {
          role: "system",
          content: "You evaluate a German learner's self-repair attempt. Return JSON only.",
        },
        { role: "user", content: buildSelfRepairCheckPrompt(item, attempt) },
      ],
      RepairVerdictSchema,
      { maxTokens: 350, temperature: 0.2 }
    );

    const nextItems = [...session.review_items];
    nextItems[idx] = {
      ...item,
      userAttempt: attempt,
      repaired: data.passed,
      feedbackUk: data.feedbackUk,
    };

    const allRepaired = nextItems.every((i) => i.repaired);

    await c.env.DB.prepare(
      `UPDATE sessions
       SET review_items_json = ?, repair_done = ?
       WHERE id = ? AND user_id = ?`
    )
      .bind(
        JSON.stringify(nextItems),
        allRepaired ? 1 : Number(session.repair_done),
        sessionId,
        userId
      )
      .run();

    if (data.passed && !item.repaired) {
      await c.env.DB.prepare(
        `UPDATE fossilization_patterns
         SET self_repairs_30d = self_repairs_30d + 1
         WHERE code = ? AND user_id = ?`
      )
        .bind(item.patternCode, userId)
        .run();
    }

    return c.json({
      item: nextItems[idx],
      allRepaired,
    });
  } catch (err) {
    if (err instanceof AiServiceError) {
      return c.json({ error: err.message }, err.status as 502 | 503);
    }
    throw err;
  }
});

const UpgradeSaveSchema = z.object({
  upgradeId: z.string().min(1),
  chunkIndex: z.number().int().min(0),
});

sessionRoutes.post("/sessions/:id/upgrade-save", async (c) => {
  const sessionId = c.req.param("id");
  const userId = c.get("userId");
  const session = await getSessionById(c.env.DB, sessionId, userId);
  if (!session) {
    return c.json({ error: "Сесію не знайдено." }, 404);
  }

  const parsed = UpgradeSaveSchema.safeParse(await c.req.json());
  if (!parsed.success) {
    return c.json({ error: "Некоректний вибір чанку." }, 400);
  }

  const uIdx = session.upgrades.findIndex((u) => u.id === parsed.data.upgradeId);
  if (uIdx === -1) {
    return c.json({ error: "Апгрейд не знайдено." }, 404);
  }
  const chunk = session.upgrades[uIdx].chunks[parsed.data.chunkIndex];
  if (!chunk) {
    return c.json({ error: "Чанк не знайдено." }, 404);
  }

  // Avoid duplicate card phrases per user
  const existing = await c.env.DB.prepare(
    "SELECT id FROM fsrs_cards WHERE user_id = ? AND LOWER(phrase_de) = LOWER(?)"
  )
    .bind(userId, chunk.phraseDe.trim())
    .first<{ id: string }>();

  const cardId = existing?.id ?? crypto.randomUUID();
  if (!existing) {
    const nowIso = new Date().toISOString();
    // Schedule first review for tomorrow morning (Sleep Sandwich consolidation!)
    const tomorrow = new Date(Date.now() + 12 * 3600 * 1000).toISOString();
    await c.env.DB.prepare(
      `INSERT INTO fsrs_cards
       (id, user_id, phrase_de, article_or_pattern, translation_uk, context_sentence, register, phase, source_session_id, due, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        cardId,
        userId,
        chunk.phraseDe.trim(),
        chunk.articleOrPattern.trim(),
        chunk.translationUk.trim(),
        chunk.contextSentence.trim(),
        chunk.register,
        session.phase,
        sessionId,
        tomorrow,
        nowIso
      )
      .run();
  }

  const nextUpgrades = [...session.upgrades];
  nextUpgrades[uIdx] = {
    ...nextUpgrades[uIdx],
    chunks: nextUpgrades[uIdx].chunks.map((ch, i) =>
      i === parsed.data.chunkIndex ? { ...ch, savedCardId: cardId } : ch
    ),
  };

  await c.env.DB.prepare(
    "UPDATE sessions SET upgrades_json = ?, upgrade_done = 1 WHERE id = ? AND user_id = ?"
  )
    .bind(JSON.stringify(nextUpgrades), sessionId, userId)
    .run();

  return c.json({
    cardId,
    alreadyExisted: Boolean(existing),
    upgrades: nextUpgrades,
  });
});
