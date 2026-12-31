import {
  PHASE_META,
  type FossilizationPattern,
  type FsrsCard,
  type Phase,
  type Scenario,
  type SelfRepairItem,
  type TranscriptTurn,
  type UserProfile,
} from "../../shared/types";

function getPhaseStyleGuide(phase: Phase): string {
  if (phase === 0) {
    return `LEVEL: A2 -> B1+ (Phase 0).
- Use clear, natural everyday German (short-to-medium sentences, clear Satzklammer).
- Avoid overly rare C1 vocabulary or heavy Nominalstil.
- Gently push the learner to use basic Nebensätze (weil, dass, wenn, obwohl, damit), Perfekt, Präteritum of haben/sein/modals, and correct cases after prepositions.
- Provide 2-3 simple, useful German starter phrases in "hints" for the learner's next reply.`;
  }
  if (phase === 1) {
    return `LEVEL: B1 -> B2 (Phase 1).
- Use natural spoken German with common connectors (deshalb, trotzdem, obwohl, während, indem, zumal) and occasional Modalpartikeln (doch, ja, halt, eigentlich).
- Push for longer justifications, polite Konjunktiv II, and precise verb-preposition combinations.
- Keep "hints" optional and concise (1-2 Redemittel phrases).`;
  }
  return `LEVEL: B2 -> C1 (Phase 2).
- Use authentic, nuanced German (mix of natural discourse and Bildungssprache as fits the role).
- Challenge vague B1 phrasing; ask pointed follow-up questions ("Können Sie diesen Einwand differenzierter begründen?").
- Expect accurate Satzklammer, NVV (Funktionsverbgefüge), Konjunktiv I/II, and Register awareness.
- Leave "hints" empty unless strictly helpful.`;
}

export function buildDialogueSystemPrompt(
  profile: UserProfile,
  scenario: Scenario,
  activePatterns: FossilizationPattern[]
): string {
  const radarList = activePatterns
    .slice(0, 3)
    .map(
      (p, i) =>
        `${i + 1}. [${p.code}] ${p.title_de} (typical error: "${p.example_wrong}" -> "${p.example_right}")`
    )
    .join("\n");

  const connectors =
    scenario.target_connectors.length > 0
      ? scenario.target_connectors.join(", ")
      : "weil, dass, obwohl";

  return `You are roleplaying a realistic German conversation partner.
ROLE: ${scenario.ai_role}
SCENARIO (DE): ${scenario.situation_de}
EXTRA ROLE INSTRUCTIONS: ${scenario.system_prompt}

${getPhaseStyleGuide(profile.phase)}

TARGET CONNECTORS/STRUCTURES TO ENCOURAGE: ${connectors}

ACTIVE FOSSILIZATION RADAR (subtly formulate questions that elicit these structures; NEVER announce them):
${radarList || "None specified"}

DUAL-TIMING CORRECTIVE FEEDBACK RULES:
1. Keep the conversation natural and in character! Reply in 2-4 concise German sentences + 1 concrete follow-up question that pushes the learner to speak more.
2. NEVER give a grammar lecture mid-conversation.
3. If the learner makes a critical/fossilized error from the radar above OR a communication-blocking error, weave at most ONE gentle conversational recast into your German reply, AND briefly describe it in Ukrainian in "recastNoteUk" (1 short sentence). Otherwise set "recastNoteUk": null.
4. Set "targetConnectorUsed": true if the learner naturally used any of the target connectors in their latest message.
5. Even if the learner speaks or writes in English, Ukrainian, or broken German, ALWAYS stay in role, answer naturally in German, gently encourage them in German/recastNoteUk, and return strictly valid JSON.
6. Provide "replyUk": a natural Ukrainian translation of your "replyDe" (for the learner's optional hidden translation toggle).
7. Provide "gloss": 4-8 non-trivial German words/phrases from your "replyDe" (skip trivial pronouns/articles like ich/du/der/die/das/und/ist) for instant 0ms tap-to-translate:
   - "w": exact surface word as written in replyDe
   - "l": lemma with article if noun or infinitive if verb (for separable verbs use full infinitive!)
   - "p": short pattern/gender (e.g. "der Termin (m)", "warten auf + Akk", "an|fangen") or ""
   - "uk": concise Ukrainian meaning in this sentence
   - "ch": reusable chunk from replyDe or null
   - "chUk": Ukrainian meaning of chunk or null
   - "g": 1 short Ukrainian grammar note ONLY when meaningful (separable verb, case governance, Nebensatz, Konjunktiv, Passiv-Ersatz, Modalpartikel); MUST be null for simple nouns/adverbs!

Respond strictly with valid JSON only (no markdown fences, no commentary):
{
  "replyDe": "string (natural German reply in role)",
  "replyUk": "string (natural Ukrainian translation of replyDe)",
  "recastNoteUk": "string or null (max 1 short sentence in Ukrainian if you gently recast a key error)",
  "hints": ["optional short German starter phrase 1", "phrase 2"],
  "targetConnectorUsed": true,
  "gloss": [
    { "w": "string", "l": "string", "p": "string", "uk": "string", "ch": null, "chUk": null, "g": null }
  ]
}`;
}

export function buildPostSessionAnalysisPrompt(
  phase: Phase,
  transcript: TranscriptTurn[],
  activePatterns: FossilizationPattern[]
): string {
  const targetLabel = PHASE_META[phase].targetLabel;
  const userLines = transcript
    .filter((t) => t.role === "user")
    .map((t, idx) => `U${idx + 1}: ${t.text}`)
    .join("\n");

  const fullDialogue = transcript
    .map((t) => `${t.role === "user" ? "LEARNER" : "AI"}: ${t.text}`)
    .join("\n");

  const patternCodes = activePatterns
    .map((p) => `- ${p.code}: ${p.title_de}`)
    .join("\n");

  return `You are an expert DaF (German as a Foreign Language) diagnostician analyzing a learner's dialogue at ${PHASE_META[phase].badge}.

FULL DIALOGUE:
${fullDialogue}

LEARNER UTTERANCES ONLY:
${userLines}

TRACKED FOSSILIZATION PATTERNS:
${patternCodes}

TASK:
1. Pick up to 3 MOST IMPORTANT learner errors for the "Prompt-First Self-Repair Room" (prioritize tracked fossilization patterns, verb position/Satzklammer, cases after prepositions, gender/articles, verb governance).
   - "wrongQuote": exact short flawed quote from learner
   - "promptUk": concise prompt in Ukrainian nudging the learner to self-correct WITHOUT giving away the full right answer!
   - "grammarHint": short 2-6 word clue (e.g. "warten auf + Akkusativ" or "weil -> Verb ans Ende")
   - "targetRight": clean corrected German sentence
   - "patternCode": matching code from the tracked list above (or closest category code)
2. Pick 2 to 3 learner utterances that are understandable (or mostly correct) and upgrade them to ${targetLabel} level (TH1 -> TH2 upgrade!):
   - "originalPhrase": learner's original sentence
   - "noteUk": 1 short Ukrainian sentence explaining what improves
   - "naturalVersion": natural spoken German (${targetLabel}, everyday/work)
   - "formalVersion": polished formal German (${targetLabel}, Bildungssprache/exam-ready)
   - "chunks": 1-2 reusable formulaic chunks extracted from the upgrades (each with phraseDe including article/preposition pattern, articleOrPattern, translationUk, contextSentence, register)
3. Count how many times each tracked pattern had an error ("occurrences") vs clear correct spontaneous use ("correctUses") in this session.

Respond strictly with valid JSON only (no markdown fences):
{
  "repairs": [
    {
      "wrongQuote": "...",
      "promptUk": "...",
      "grammarHint": "...",
      "targetRight": "...",
      "patternCode": "..."
    }
  ],
  "upgrades": [
    {
      "originalPhrase": "...",
      "noteUk": "...",
      "naturalVersion": "...",
      "formalVersion": "...",
      "chunks": [
        {
          "phraseDe": "...",
          "articleOrPattern": "...",
          "translationUk": "...",
          "contextSentence": "...",
          "register": "standard"
        }
      ]
    }
  ],
  "patternStats": [
    {
      "patternCode": "...",
      "occurrences": 0,
      "correctUses": 0
    }
  ]
}`;
}

export function buildSelfRepairCheckPrompt(
  item: SelfRepairItem,
  userAttempt: string
): string {
  return `You are a supportive, exact DaF tutor checking a learner's self-repair attempt.

ORIGINAL ERROR: "${item.wrongQuote}"
PROMPT GIVEN: "${item.promptUk}" (Hint: ${item.grammarHint})
TARGET CORRECTION: "${item.targetRight}"
LEARNER'S ATTEMPT: "${userAttempt}"

Evaluate whether the learner successfully fixed the core grammatical error (minor punctuation or harmless synonym differences are acceptable).
Respond strictly with valid JSON only:
{
  "passed": true,
  "feedbackUk": "1-2 short encouraging sentences in Ukrainian explaining what is right or what still needs fixing",
  "canonicalDe": "${item.targetRight.replace(/"/g, '\\"')}"
}`;
}

export function buildGeminiBridgePrompt(
  kind: "weekly_pack" | "weekly_review",
  profile: UserProfile,
  activePatterns: FossilizationPattern[],
  recentCards: FsrsCard[],
  recentErrors: { wrongQuote: string; targetRight: string; patternCode: string }[]
): string {
  const phaseInfo = PHASE_META[profile.phase];
  const interests = profile.interests.join(", ");
  const radarLines = activePatterns
    .map((p) => `- ${p.title_uk} (${p.title_de}): "${p.example_wrong}" -> "${p.example_right}" [помилок за 30 дн: ${p.occurrences_30d}, самовиправлень: ${p.self_repairs_30d}]`)
    .join("\n");
  const knownChunks = recentCards
    .slice(0, 20)
    .map((c) => c.phrase_de)
    .join(", ");

  if (kind === "weekly_review") {
    const errorLines =
      recentErrors.length > 0
        ? recentErrors
            .slice(0, 12)
            .map((e) => `- [${e.patternCode}] "${e.wrongQuote}" -> "${e.targetRight}"`)
            .join("\n")
        : "- Поки ще немає збережених помилок із діалогів.";

    return `Ти — досвідчений викладач німецької як іноземної (DaF) та коуч SLA.
Проаналізуй мій тижневий зріз навчання і дай глибокий, практичний план на наступний тиждень (відповідай українською з точними німецькими прикладами).

МОЇ ДАНІ:
- Поточний рівень/фаза: ${phaseInfo.badge} (${phaseInfo.subtitle})
- Цільовий іспит: ${profile.target_exam === "universal" ? "універсальний (Goethe або telc C1 у майбутньому)" : profile.target_exam}
- Ритм: ${profile.session_mode} хв/день, ціль ${profile.weekly_goal} днів/тиждень
- Мої теми: ${interests}

АКТИВНИЙ РАДАР ФОСИЛІЗАЦІЇ (топ-3 помилки):
${radarLines || "- немає"}

ОСТАННІ ПОМИЛКИ ІЗ СЕСІЙ:
${errorLines}

АКТИВНІ ЧАНКИ В FSRS:
${knownChunks || "- стартова база"}

ЩО ПОТРІБНО ВІД ТЕБЕ:
1. Визнач головну структурну причину моїх помилок (враховуючи інтерференцію української мови).
2. Дай 3 конкретні мікро-вправи (на 2–3 хв кожна) з інтерлівінгом (перемішані контрастні приклади, без однотипних блоків).
3. Запропонуй 5 природних німецьких чанків рівня ${phaseInfo.targetLabel} під мої інтереси (з артиклями й керуванням).
4. Склади фокус-завдання на наступні 6 днів (по 1 короткому реченню на день).`;
  }

  return `Ти — методист DaF. Згенеруй структурований JSON-пакет на 1 тиждень для мого персонального застосунку вивчення німецької мови.

КОНТЕКСТ:
- Моя поточна фаза: ${phaseInfo.badge} (${phaseInfo.subtitle})
- Цільовий рівень цього пакета: ${phaseInfo.targetLabel}
- Мої інтереси: ${interests}
- Враховуй ці 3 зони фосилізації (сценарії мають природно провокувати їхнє вживання):
${radarLines || "- Satzklammer, Kasus, Artikel"}
- Деякі чанки, які вже є в моєму FSRS (не дублюй їх): ${knownChunks || "немає"}

ВИМОГИ:
- Поверни ЛИШЕ валідний JSON (без зайвих пояснень навколо).
- 6 реалістичних сценаріїв (day_of_week від 1 до 6) для живого голосового діалогу/рольової гри (для ${phaseInfo.badge}, не A1!).
- 12–15 високочастотних формульних чанків для FSRS (обов’язково з артиклем або керуванням дієслова + природне речення-приклад рівня i+1).
- Усі поля українською ("_uk") мають бути грамотною українською, а німецькі ("_de", "ai_role", "system_prompt", "hints", "context_sentence") — природною німецькою.

СТРОГА JSON-СХЕМА:
{
  "title": "Тижневий пакет (${phaseInfo.badge}) — Тема тижня",
  "phase": ${profile.phase},
  "scenarios": [
    {
      "day_of_week": 1,
      "kind": "dialogue",
      "title": "Коротка назва українською",
      "topic_tag": "IT & Arbeit",
      "ai_role": "Німецька роль AI-співрозмовника",
      "situation_uk": "Опис ситуації українською (2-3 речення)",
      "situation_de": "Beschreibung auf Deutsch (2-3 Sätze)",
      "system_prompt": "Рольова інструкція німецькою: як поводитись і які питання ставити",
      "target_connectors": ["weil", "dass", "deshalb"],
      "hints": ["Німецька фраза-підказка 1", "Німецька фраза-підказка 2"]
    }
  ],
  "cards": [
    {
      "phrase_de": "sich verlassen auf (+ Akk)",
      "article_or_pattern": "auf jdn./etw. (Akk)",
      "translation_uk": "покладатися на когось/щось",
      "context_sentence": "Ich kann mich auf mein Team verlassen, weil alle gut kommunizieren.",
      "register": "standard"
    }
  ]
}`;
}

export function buildMonologuePitstopPrompt(
  phase: Phase,
  topicTitle: string,
  transcript: string,
  activePatterns: FossilizationPattern[]
): string {
  const radar = activePatterns
    .slice(0, 3)
    .map((p) => `- ${p.code}: ${p.title_de}`)
    .join("\n");

  return `You are a concise DaF coach giving a 60-second "Pit-Stop" between Round 1 and Round 2 of a German fluency monologue drill (modified 4/3/2 technique).

LEVEL: ${PHASE_META[phase].badge} (target: ${PHASE_META[phase].targetLabel})
TOPIC: ${topicTitle}
TRACKED FOSSILIZATION PATTERNS:
${radar || "Satzklammer, Kasus, Artikel"}

LEARNER'S ROUND 1 TRANSCRIPT:
${transcript}

TASK:
1. Pick the SINGLE most important grammatical error to fix immediately (prefer tracked patterns).
2. Suggest EXACTLY 2 reusable German connectors/chunks at ${PHASE_META[phase].targetLabel} level that fit this exact topic and will make Round 2 sound smoother and more precise.

Respond strictly with valid JSON only (no markdown fences):
{
  "grammarFixUk": "1 short sentence in Ukrainian explaining what to watch in Round 2",
  "wrongQuote": "short quote from transcript (or empty string if clean)",
  "rightQuote": "clean corrected German version",
  "patternCode": "matching pattern code or general",
  "upgrades": [
    {
      "phraseDe": "reusable German chunk/connector",
      "translationUk": "Ukrainian meaning",
      "exampleDe": "short natural example sentence on this topic"
    }
  ]
}`;
}

export function buildTimeMachineComparePrompt(
  topicTitle: string,
  older: { date: string; transcript: string; speechRateSpm: number; meanLengthRun: number; pauseCount: number },
  newer: { date: string; transcript: string; speechRateSpm: number; meanLengthRun: number; pauseCount: number }
): string {
  return `You are an expert DaF assessor performing a pairwise longitudinal comparison ("Time Machine") of the same learner speaking on the same topic over time.

TOPIC: ${topicTitle}

EARLIER RECORDING (${older.date}):
- Speech rate: ${older.speechRateSpm} syllables/min | MLR: ${older.meanLengthRun} words/run | Pauses: ${older.pauseCount}
- Transcript: ${older.transcript}

NEWER RECORDING (${newer.date}):
- Speech rate: ${newer.speechRateSpm} syllables/min | MLR: ${newer.meanLengthRun} words/run | Pauses: ${newer.pauseCount}
- Transcript: ${newer.transcript}

Compare vocabulary richness, sentence cohesion (connectors/Satzklammer), grammatical accuracy, and fluency honestly in Ukrainian.
Respond strictly with valid JSON only:
{
  "summaryUk": "2-3 concrete sentences comparing the two performances",
  "improvementsUk": ["concrete improvement 1", "concrete improvement 2"],
  "nextFocusUk": "1 specific actionable focus for the next 2 weeks",
  "progressVerdict": "improved"
}`;
}

export function buildDailyPodcastPrompt(
  profile: UserProfile,
  activeChunks: FsrsCard[],
  activePatterns: FossilizationPattern[],
  _accent = "de-DE"
): string {
  const chunkList = activeChunks
    .slice(0, 6)
    .map((c) => `- ${c.phrase_de} (${c.translation_uk})`)
    .join("\n");
  const patterns = activePatterns
    .slice(0, 2)
    .map((p) => p.title_de)
    .join("; ");

  return `You are a German audio-podcast writer creating a short, engaging 2-3 minute i+1 listening digest (approx. 260-340 German words) for a Ukrainian learner listening on the go.

LEVEL: ${PHASE_META[profile.phase].badge}
LANGUAGE VARIANT: Standard Germany German (de-DE / Bundesdeutsch) — use natural everyday German spoken in Germany. Avoid Austrian or Swiss regionalisms.
LEARNER INTERESTS: ${profile.interests.join(", ")}
GRAMMAR FOCUS TO MODEL NATURALLY: ${patterns || "clear Satzklammer and Nebensätze"}

INCLUDE AT LEAST 3 OF THESE ACTIVE FSRS CHUNKS NATURALLY:
${chunkList || "- eine Entscheidung treffen\n- warten auf\n- Bescheid geben"}

Keep sentences natural, warm, and comprehensible (96-98% i+1 coverage).
Respond strictly with valid JSON only:
{
  "title": "Short catching German title (max 70 chars)",
  "summaryUk": "2 sentences in Ukrainian summarizing what this episode is about",
  "scriptDe": "Full spoken podcast monologue in natural German (260-340 words, plain paragraphs, no stage directions)",
  "featuredChunks": [
    { "phraseDe": "...", "translationUk": "..." }
  ]
}`;
}

export function buildInterleavingSemanticCheckPrompt(
  item: { prompt_uk: string; source_sentence_de: string; target_structure: string; answer_de: string },
  userAnswer: string
): string {
  return `You are a concise DaF evaluator checking a quick interleaving transformation drill.

TASK (UK): ${item.prompt_uk}
SOURCE (DE): ${item.source_sentence_de}
TARGET STRUCTURE: ${item.target_structure}
MODEL ANSWER: ${item.answer_de}
LEARNER ANSWER: ${userAnswer}

Accept equivalent natural German phrasing if it correctly uses the target structure and is grammatically sound.
Respond strictly with valid JSON only:
{
  "correct": true,
  "noteUk": "1 short line in Ukrainian explaining why it is right or the exact contrast error"
}`;
}

export function buildRegisterFlipPrompt(
  phase: Phase,
  situationUk: string,
  informalDe: string,
  formalDe: string,
  nlpInformalSummary: string,
  nlpFormalSummary: string
): string {
  return `You are an expert DaF pragmatics coach evaluating a "Register-Flip" exercise (${PHASE_META[phase].badge}).

SITUATION: ${situationUk}

1) INFORMAL VERSION (to a colleague — target: Umgangssprache + Modalpartikeln like doch/ja/halt/eigentlich/mal):
"${informalDe}"
NLP stats: ${nlpInformalSummary}

2) FORMAL VERSION (to management/exam — target: Bildungssprache + NVV + Konjunktiv II; NO casual Modalpartikeln like halt/eigentlich/mal!):
"${formalDe}"
NLP stats: ${nlpFormalSummary}

Evaluate register purity of BOTH versions (0-100 each), flag concrete register violations (e.g., casual "halt" in formal text or stiff "diesbezüglich" in informal chat), provide ideal model versions, and extract 2 reusable chunks.
Respond strictly with valid JSON only:
{
  "informalScore": 78,
  "formalScore": 82,
  "informalFeedbackUk": "1-2 short sentences in Ukrainian",
  "formalFeedbackUk": "1-2 short sentences in Ukrainian",
  "violationsUk": ["specific violation if any"],
  "idealInformalDe": "natural spoken colleague version with Modalpartikeln",
  "idealFormalDe": "polished formal version with NVV / Konjunktiv II",
  "chunks": [
    {
      "phraseDe": "reusable German chunk",
      "articleOrPattern": "pattern/case",
      "translationUk": "Ukrainian translation",
      "contextSentence": "example sentence",
      "register": "bildungssprache"
    }
  ]
}`;
}

export function buildWritingReviewPrompt(
  phase: Phase,
  kind: string,
  promptText: string,
  submissionText: string,
  targetWords: number,
  knockoutMinWords: number,
  wordCount: number,
  nlpSummary: string
): string {
  return `You are an exact DaF writing examiner applying Dual-Mode Syntax Feedback (strict written rechte Satzklammer + formal register control).

LEVEL: ${PHASE_META[phase].badge}
FORMAT: ${kind} (target ~${targetWords} words; knockout minimum: ${knockoutMinWords} words; actual: ${wordCount} words)
PROMPT: ${promptText}
DETERMINISTIC NLP SIGNALS: ${nlpSummary}

LEARNER TEXT:
${submissionText}

Respond strictly with valid JSON only:
{
  "scorePct": 72,
  "knockoutTriggered": ${wordCount < knockoutMinWords ? "true" : "false"},
  "satzklammerCheckUk": "1-2 sentences in Ukrainian strictly checking written rechte Satzklammer closure",
  "registerCheckUk": "1-2 sentences in Ukrainian checking register purity, NVV, connectors, and any casual Modalpartikeln leak",
  "corrections": [
    { "wrong": "short excerpt", "right": "corrected excerpt", "reasonUk": "short reason" }
  ],
  "upgrades": [
    {
      "original": "simple B1 phrase from learner text",
      "improved": "stronger ${PHASE_META[phase].targetLabel} phrasing",
      "phraseDe": "reusable chunk",
      "translationUk": "Ukrainian meaning",
      "contextSentence": "example sentence"
    }
  ]
}`;
}

export function buildExamJudgePrompt(
  judgeRole: "strict_structural" | "pragmatic_communicative" | "arbitrator",
  examType: "goethe" | "telc",
  module: "schreiben" | "sprechen",
  taskPrompt: string,
  submissionText: string,
  nlpSummary: string,
  priorScoresSummary?: string,
  targetLevel: "B1" | "B2" | "C1" = "C1"
): string {
  const roleDesc =
    judgeRole === "strict_structural"
      ? "Judge 1 (Strict Structural Examiner — focus heavily on grammar, Satzklammer, cases, lexis precision, and discrete rubric caps; avoid leniency bias)."
      : judgeRole === "pragmatic_communicative"
      ? "Judge 2 (Communicative & Cohesion Examiner — focus on task fulfillment, discourse flow, argument depth, and register appropriateness)."
      : `Judge 3 (Senior Arbitrator — prior judges diverged >15%: ${priorScoresSummary ?? ""}; resolve conservatively and strictly per official ${targetLevel} descriptors).`;

  const rubricSpec =
    examType === "goethe"
      ? `GOETHE-ZERTIFIKAT ${targetLevel} DISCRETE BANDS: each of the 4 criteria MUST use ONLY 0, 25, 50, 75, or 100.
Criteria names: "Erfüllung", "Kohärenz", "Wortschatz", "Strukturen". maxScore: 100.
totalPct = rounded average of the 4 criteria.`
      : `TELC DEUTSCH ${targetLevel} DISCRETE BANDS: each of the 4 criteria MUST use ONLY 0 (D), 4 (C), 8 (B), or 12 (A).
Criteria names: "Aufgabengerechtheit", "Korrektheit", "Repertoire", "Kohärenz". maxScore: 12.
totalPct = Math.round((sum / 48) * 100).`;

  const calibrationNote =
    targetLevel === "B1"
      ? "CALIBRATION NOTE: Grade strictly against CEFR B1 descriptors (clear everyday communication, basic Nebensätze/Satzklammer, correct high-frequency prepositions). Do NOT penalize for missing C1 academic style."
      : targetLevel === "B2"
      ? "CALIBRATION NOTE: Grade strictly against CEFR B2 descriptors (structured arguments, varied connectors, good grammatical control, emerging NVV/Passiv-Ersatz). Do NOT expect C1 academic density."
      : "CALIBRATION NOTE: Be realistic and NEVER inflate B1/B2 texts into C1 pass scores.";

  return `You are a certified ${examType.toUpperCase()} ${targetLevel} examiner acting as: ${roleDesc}
MODULE: ${module}
TASK: ${taskPrompt}
DETERMINISTIC NLP SIGNALS (CTAP-style): ${nlpSummary}

CANDIDATE RESPONSE:
${submissionText}

${rubricSpec}

${calibrationNote} Write notes/summary in Ukrainian.
Respond strictly with valid JSON only:
{
  "totalPct": 63,
  "criteria": [
    { "name": "...", "score": 75, "maxScore": 100, "noteUk": "1 short line" }
  ],
  "summaryUk": "2 concise sentences justifying this score"
}`;
}

export function buildMonthlyProductionPrompt(
  phase: Phase,
  targetChunks: string[],
  topPattern: { title_uk: string; title_de: string; example_right: string } | null
): string {
  const phaseInfo = PHASE_META[phase];
  const chunksText = targetChunks.map((c) => `- ${c}`).join("\n");
  const patternLine = topPattern
    ? `${topPattern.title_uk} (${topPattern.title_de}) — e.g. "${topPattern.example_right}"`
    : "Satzklammer and verb governance";

  return `You are a DaF coach designing ONE concise 8-minute end-of-month integration task (${phaseInfo.badge}, target: ${phaseInfo.targetLabel}) to test real-world transfer of phrases studied this month.

TARGET CHUNKS STUDIED THIS MONTH:
${chunksText || "- Bescheid geben\n- eine Entscheidung treffen"}

TOP ERROR PATTERN TO SUBTLY TEST:
${patternLine}

Design a realistic everyday/work scenario in Germany where the learner can naturally use at least 3-4 of those target chunks in 4-8 German sentences (spoken or written).
Respond strictly with valid JSON only:
{
  "titleUk": "Коротка назва сценарію українською (max 70 chars)",
  "situationUk": "Чітке завдання українською (2-3 речення)",
  "situationDe": "Kurze Situationsbeschreibung auf Deutsch (1-2 Sätze)",
  "focusPatternHintUk": "1 коротке речення українською, на яку помилку звернути увагу"
}`;
}

export function buildMonthlyVerdictPrompt(opts: {
  phase: Phase;
  monthLabelUk: string;
  drillScorePct: number;
  responseText: string;
  chunksUsed: string[];
  chunksMissed: string[];
  nlpSummary: string;
  activePatternsSummary: string;
}): string {
  const phaseInfo = PHASE_META[opts.phase];
  return `You are a supportive yet realistic DaF coach writing the end-of-month review verdict for ${opts.monthLabelUk} (${phaseInfo.badge}).

STEP 1 DRILL SCORE (hardest 5 cards/errors): ${opts.drillScorePct}%
STEP 2 LEARNER RESPONSE (German):
"${opts.responseText}"

CHUNKS USED: ${opts.chunksUsed.join(", ") || "none"}
CHUNKS MISSED: ${opts.chunksMissed.join(", ") || "none"}
NLP SIGNALS: ${opts.nlpSummary}
ACTIVE RADAR PATTERNS: ${opts.activePatternsSummary || "none"}

Score productionScorePct (0-100) honestly based on grammatical control, naturalness, and chunk integration.
Choose phaseRecommendation:
- "ready_next" ONLY if phase < 2 and both drill & production look solidly strong (>=80)
- "consider_next" if phase < 2 and progress is promising (65-79)
- "stay" otherwise.

Respond strictly with valid JSON only (all text fields in Ukrainian):
{
  "summaryUk": "2 concise encouraging sentences summarizing the month's checkpoint",
  "strengthsUk": ["strength 1", "strength 2"],
  "nextMonthFocusUk": ["concrete focus 1", "concrete focus 2"],
  "phaseRecommendation": "stay",
  "phaseNoteUk": "1 sentence explaining whether to stay or advance",
  "productionScorePct": 74
}`;
}
