import type { Phase } from "../../shared/types";
import { GERMAN_LEXICON_SEED } from "./lexicon-seed";

const seededDbs = new WeakSet<D1Database>();

const BUILTIN_SCENARIO_HINTS: Record<string, string[]> = {
  "sc-p0-d1": [
    "Am Wochenende habe ich ..., weil ...",
    "Ich denke, dass wir uns am ... treffen könnten.",
    "Deshalb möchte ich heute zuerst ... erledigen.",
    "Hast du morgen Zeit, um kurz über ... zu sprechen?",
  ],
  "sc-p0-d2": [
    "Obwohl es gut aussieht, habe ich eigentlich ... bestellt.",
    "Könnten Sie das bitte umtauschen?",
    "Ich sage kurz Bescheid, damit es kein Missverständnis gibt.",
    "Ich hätte gerne noch ein Glas Wasser und die Rechnung.",
  ],
  "sc-p0-d3": [
    "Ich warte noch auf die Rückmeldung von ...",
    "Es dauert leider etwas länger, weil ...",
    "Trotzdem bin ich sicher, dass wir ... schaffen.",
    "Ich schlage vor, dass wir ... auf ... verschieben.",
  ],
  "sc-p0-d4": [
    "Seit gestern funktioniert die Heizung in der Wohnung nicht mehr.",
    "Es wäre gut, wenn ein Handwerker bald kommen könnte.",
    "Der Wasserhahn im Bad oder in der Küche tropft stark.",
    "Können Sie mir Bescheid geben, wann jemand kommen kann?",
  ],
  "sc-p0-d5": [
    "Mir gefallen die Berge besser, weil ...",
    "Obwohl die Zugfahrt etwas teurer ist, ...",
    "Ich würde lieber ... als ...",
    "Wenn das Wetter gut bleibt, können wir ...",
  ],
  "sc-p0-d6": [
    "Ich merke, dass ich schneller spreche, wenn ...",
    "Deshalb nehme ich mir jeden Tag ... Minuten Zeit.",
    "Wenn ich laut übe, klappt es viel besser.",
    "Mein Ziel für nächste Woche ist es, ... zu üben.",
  ],
  "sc-p1-d1": [
    "Einerseits bietet Homeoffice mehr Fokus, andererseits ...",
    "Das ist sinnvoll, zumal der Arbeitsweg entfällt.",
    "Wohingegen die Zusammenarbeit im Büro spontaner bleibt.",
  ],
  "sc-p1-d3": [
    "Es würde sich langfristig lohnen, in ... zu investieren.",
    "Insofern wäre ein Pilotprojekt für drei Monate ideal.",
    "Könnten wir uns auf eine konkrete Testphase einigen?",
  ],
  "sc-p2-d1": [
    "Man muss beiden Aspekten Rechnung tragen.",
    "Nichtsdestotrotz birgt eine Überregulierung erhebliche Risiken.",
    "Aus meiner Sicht sollte man ... stärker in Betracht ziehen.",
  ],
};

const STARTER_PATTERNS = [
  {
    code: "satzklammer_nebensatz",
    title_uk: "Дієслово в кінці підрядного речення",
    title_de: "Verbendstellung im Nebensatz (weil/dass/wenn/obwohl)",
    category: "syntax",
    priority_rank: 1,
    status: "active",
    example_wrong: "Ich komme heute später, weil ich habe einen Termin.",
    example_right: "Ich komme heute später, weil ich einen Termin habe.",
  },
  {
    code: "kasus_wechselpraep",
    title_uk: "Відмінки після прийменників та керування дієслів",
    title_de: "Kasus nach Präpositionen & Verben",
    category: "grammar",
    priority_rank: 2,
    status: "active",
    example_wrong: "Ich warte auf dem Bus und denke an meinem Urlaub.",
    example_right: "Ich warte auf den Bus und denke an meinen Urlaub.",
  },
  {
    code: "artikel_gender",
    title_uk: "Артиклі та рід іменників у сталих чанках",
    title_de: "Genus & Artikel in Chunks",
    category: "lexis",
    priority_rank: 3,
    status: "active",
    example_wrong: "Ich habe eine Problem mit das Internet.",
    example_right: "Ich habe ein Problem mit dem Internet.",
  },
  {
    code: "nvv_overuse_machen",
    title_uk: "Надмірне вживання «machen» замість точних NVV",
    title_de: "Funktionsverbgefüge statt machen/haben",
    category: "lexis",
    priority_rank: null,
    status: "watching",
    example_wrong: "Wir müssen morgen eine Entscheidung machen.",
    example_right: "Wir müssen morgen eine Entscheidung treffen.",
  },
  {
    code: "modalpartikeln",
    title_uk: "Модальні частки у живій розмові",
    title_de: "Modalpartikeln (doch, ja, halt, eigentlich)",
    category: "pragmatics",
    priority_rank: null,
    status: "watching",
    example_wrong: "Das ist nicht so schwer. Komm mit!",
    example_right: "Das ist doch eigentlich gar nicht so schwer. Komm einfach mal mit!",
  },
  {
    code: "konjunktiv_passiv",
    title_uk: "Konjunktiv I/II та замінники пасиву",
    title_de: "Konjunktiv & Passiv-Ersatzformen",
    category: "grammar",
    priority_rank: null,
    status: "watching",
    example_wrong: "Dieses Gesetz kann man nicht einfach ändern.",
    example_right: "Dieses Gesetz lässt sich nicht ohne Weiteres ändern.",
  },
] as const;

const STARTER_CARDS = [
  {
    key: "1",
    phrase_de: "warten auf (+ Akk)",
    article_or_pattern: "warten auf den/die/das",
    translation_uk: "чекати на когось/щось",
    context_sentence: "Ich warte schon seit zehn Minuten auf den Bus.",
    register: "standard",
  },
  {
    key: "2",
    phrase_de: "eine Entscheidung treffen",
    article_or_pattern: "die Entscheidung (f)",
    translation_uk: "ухвалити рішення",
    context_sentence: "Wir müssen heute eine wichtige Entscheidung treffen.",
    register: "standard",
  },
  {
    key: "3",
    phrase_de: "Bescheid geben (+ Dat)",
    article_or_pattern: "jdm. Bescheid geben",
    translation_uk: "повідомити / дати знати комусь",
    context_sentence: "Ich gebe dir morgen früh kurz Bescheid.",
    register: "standard",
  },
  {
    key: "4",
    phrase_de: "sich freuen auf / über (+ Akk)",
    article_or_pattern: "auf = майбутнє, über = теперішнє",
    translation_uk: "радіти чомусь / чекати з радістю",
    context_sentence: "Ich freue mich sehr auf das Wochenende in den Bergen.",
    register: "standard",
  },
  {
    key: "5",
    phrase_de: "Lust haben auf (+ Akk)",
    article_or_pattern: "die Lust (f)",
    translation_uk: "мати бажання щось зробити",
    context_sentence: "Hast du heute Abend Lust auf einen kurzen Spaziergang?",
    register: "umgangssprache",
  },
  {
    key: "6",
    phrase_de: "einen Termin vereinbaren",
    article_or_pattern: "der Termin (m)",
    translation_uk: "домовитися про зустріч / візит",
    context_sentence: "Ich möchte einen Termin mit dem Handwerker vereinbaren.",
    register: "standard",
  },
  {
    key: "7",
    phrase_de: "Es kommt darauf an, ob ...",
    article_or_pattern: "auf etwas ankommen (Nebensatz)",
    translation_uk: "це залежить від того, чи...",
    context_sentence: "Es kommt darauf an, ob wir heute genug Zeit haben.",
    register: "standard",
  },
  {
    key: "8",
    phrase_de: "einen Vorschlag machen",
    article_or_pattern: "der Vorschlag (m)",
    translation_uk: "внести пропозицію",
    context_sentence: "Darf ich dazu einen kurzen Vorschlag machen?",
    register: "standard",
  },
] as const;

function buildStarterUserStatements(
  db: D1Database,
  userId: string,
  phase: Phase,
  now: string
): D1PreparedStatement[] {
  const idPrefix = userId === "owner" ? "" : `${userId}-`;
  const statements: D1PreparedStatement[] = [];

  for (const p of STARTER_PATTERNS) {
    const id =
      userId === "owner"
        ? `fp-${p.code.split("_")[0]}`
        : `${idPrefix}fp-${p.code}`;
    statements.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO fossilization_patterns
           (id, user_id, code, title_uk, title_de, category, priority_rank, status, example_wrong, example_right, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          id,
          userId,
          p.code,
          p.title_uk,
          p.title_de,
          p.category,
          p.priority_rank,
          p.status,
          p.example_wrong,
          p.example_right,
          now
        )
    );
  }

  for (const c of STARTER_CARDS) {
    const id = `${idPrefix}card-seed-${c.key}`;
    statements.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO fsrs_cards
           (id, user_id, phrase_de, article_or_pattern, translation_uk, context_sentence, register, phase, due, stability, difficulty, elapsed_days, scheduled_days, learning_steps, reps, lapses, state, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0, 0, 0, 0, 0, ?)`
        )
        .bind(
          id,
          userId,
          c.phrase_de,
          c.article_or_pattern,
          c.translation_uk,
          c.context_sentence,
          c.register,
          phase,
          now,
          now
        )
    );
  }

  return statements;
}

export async function seedNewMember(
  db: D1Database,
  opts: {
    userId: string;
    displayName: string;
    phase: Phase;
    telegramUserId: string;
    telegramChatId: string;
  }
): Promise<void> {
  const now = new Date().toISOString();
  const showHints = opts.phase < 2 ? 1 : 0;

  await db.batch([
    db
      .prepare(
        `INSERT OR IGNORE INTO user_profile
         (id, role, display_name, telegram_user_id, telegram_chat_id, phase, target_exam, session_mode, speech_rate, show_hints, interests_json, weekly_goal, tts_voice, updated_at)
         VALUES (?, 'member', ?, ?, ?, ?, 'universal', '20+10', 0.9, ?, ?, 6, 'de-DE-Chirp3-HD-Aoede', ?)`
      )
      .bind(
        opts.userId,
        opts.displayName.trim() || "Учасник",
        opts.telegramUserId,
        opts.telegramChatId,
        opts.phase,
        showHints,
        JSON.stringify(["IT & Arbeit", "Alltag in Deutschland", "Reisen & Kultur"]),
        now
      ),
    ...buildStarterUserStatements(db, opts.userId, opts.phase, now),
  ]);
}

export async function ensureSeeded(db: D1Database): Promise<void> {
  if (seededDbs.has(db)) {
    return;
  }

  const existingProfile = await db
    .prepare("SELECT id FROM user_profile WHERE id = 'owner'")
    .first<{ id: string }>();

  const now = new Date().toISOString();

  if (!existingProfile) {
    await db.batch([
      db
        .prepare(
          `INSERT OR IGNORE INTO user_profile
          (id, role, display_name, phase, target_exam, session_mode, speech_rate, show_hints, interests_json, weekly_goal, tts_voice, updated_at)
          VALUES ('owner', 'owner', 'Власник', 0, 'universal', '20+10', 0.9, 1, ?, 6, 'de-DE-Chirp3-HD-Aoede', ?)`
        )
        .bind(
          JSON.stringify(["IT & Arbeit", "Alltag in Deutschland", "Reisen & Kultur"]),
          now
        ),

      ...buildStarterUserStatements(db, "owner", 0, now),

      db
        .prepare(
          `INSERT OR IGNORE INTO scenarios
          (id, phase, day_of_week, kind, title, topic_tag, ai_role, situation_uk, situation_de, system_prompt, target_connectors_json, hints_json, source, created_at)
          VALUES
          ('sc-p0-d1', 0, 1, 'dialogue', 'Кава-брейк і плани на тиждень', 'Alltag & Arbeit', 'Kollege Lukas aus dem Team', 'Ти зустрів колегу Лукаса на кухні в офісі в понеділок зранку. Розкажи, як пройшли вихідні, і узгодь зустріч щодо поточного завдання на цьому тижні.', 'Du triffst deinen Kollegen Lukas am Montagmorgen in der Büroküche. Ihr sprecht kurz über das Wochenende und plant ein kurzes Meeting für diese Woche.', 'Du bist Lukas, ein freundlicher Kollege in einem kleinen IT-Team. Sprich natürliches, klares Deutsch auf A2+/B1-Niveau. Stelle Fragen, die zu Begründungen (weil/dass) und Terminabsprachen (am/um/auf) einladen.', ?, ?, 'builtin', ?),
          ('sc-p0-d2', 0, 2, 'roleplay', 'Замовлення в ресторані та невелика проблема', 'Alltag in Deutschland', 'Kellnerin Hannah', 'Ти прийшов на обід у німецький ресторан. Тобі принесли не ту страву або забули напій. Ввічливо поясни проблему, попроси заміну та спитай про рахунок.', 'Du bist im Restaurant zum Mittagessen. Es gibt ein kleines Problem mit deiner Bestellung. Erkläre die Situation höflich, bitte um eine Lösung und frage nach der Rechnung.', 'Du bist Hannah, eine aufmerksame, aber beschäftigte Kellnerin in München. Reagiere realistisch und höflich. Fordere den Lerner sanft auf, Wünsche mit "könnte/hätte gerne" und klare Begründungen zu formulieren.', ?, ?, 'builtin', ?),
          ('sc-p0-d3', 0, 3, 'roleplay', 'Статус проєкту та затримка дедлайну', 'IT & Arbeit', 'Teamleiterin Frau Weber', 'Потрібно коротко доповісти керівниці, що частина завдання затримується через технічну проблему або очікування відповіді. Поясни причину й запропонуй новий план.', 'Du musst deiner Teamleiterin kurz erklären, dass eine Aufgabe etwas länger dauert. Nenne den Grund, sag, auf wen oder was du wartest, und schlage eine Lösung vor.', 'Du bist Frau Weber, eine konstruktive aber direkte Teamleiterin. Frage konkret nach: Woran liegt es? Auf wen wartest du genau? Wann können wir mit dem Ergebnis rechnen?', ?, ?, 'builtin', ?),
          ('sc-p0-d4', 0, 4, 'roleplay', 'Дзвінок орендодавцю щодо ремонту', 'Alltag in Deutschland', 'Vermieter Herr Becker', 'У твоїй квартирі погано працює опалення або протікає кран на кухні. Поясни проблему господарю житла та домовся про день і час візиту майстра.', 'In deiner Wohnung gibt es ein Problem mit der Heizung oder dem Wasserhahn. Ruf deinen Vermieter an, beschreibe das Problem genau und vereinbare einen Termin für den Handwerker.', 'Du bist Herr Becker, ein etwas beschäftigter Vermieter. Frage genau nach Ort (Wo? In der Küche/im Bad?), Dauer (seit wann?) und Verfügbarkeit (Wann sind Sie zu Hause?).', ?, ?, 'builtin', ?),
          ('sc-p0-d5', 0, 5, 'dialogue', 'Планування короткої поїздки на вихідні', 'Reisen & Kultur', 'Freundin Mia', 'Ви з подругою Мією обираєте між горами та старим містом на вихідні. Порівняй обидва варіанти, вислов власну думку й домовся про транспорт і бюджет.', 'Du planst mit deiner Freundin Mia einen Wochenendausflug. Ihr entscheidet zwischen den Bergen und einer historischen Stadt. Vergleiche beide Ideen und plant die Anreise.', 'Du bist Mia, unternehmungslustig und direkt. Schlage eine Alternative vor, damit der Lerner mit "obwohl", "deshalb" oder "lieber" begründen muss, warum er eine Option bevorzugt.', ?, ?, 'builtin', ?),
          ('sc-p0-d6', 0, 6, 'review', 'Тижневе повторення: улюблена звичка або хобі', 'Alltag & Reflexion', 'Sprachpartner Jonas', 'Поговори з Йонасом про те, що допомагає тобі вивчати німецьку або відпочивати після роботи. Спробуй впевнено вжити щонайменше 2 цільові конектори без пауз.', 'Erzähle deinem Sprachpartner Jonas von deinen Lern- oder Freizeitgewohnheiten. Erkläre, was gut funktioniert, was schwierig ist und was du nächste Woche ändern möchtest.', 'Du bist Jonas, ein neugieriger Gesprächspartner. Greife Antworten auf und stelle Rückfragen zu Gründen (warum?), Bedingungen (wenn...) und Plänen für die nächste Woche.', ?, ?, 'builtin', ?),
          ('sc-p1-d1', 1, 1, 'debate', 'Homeoffice vs. Büro: де продуктивність вища?', 'IT & Arbeit', 'Kollege Stefan (eher pro Büro)', 'Обговори з колегою, як найкраще організувати гібридну роботу для команди: 2 дні в офісі чи повний remote.', 'Diskutiere mit Stefan über ein sinnvolles Hybrid-Arbeitsmodell. Er bevorzugt mehr Präsenz im Büro, du darfst deine Position vertreten.', 'Du bist Stefan, ein erfahrener Kollege mit klarer Pro-Büro-Meinung. Bleibe freundlich, aber hinterfrage pauschale Aussagen und provoziere präzise Vergleiche.', ?, ?, 'builtin', ?),
          ('sc-p1-d3', 1, 3, 'roleplay', 'Переговори про зміну графіка або оплати', 'IT & Arbeit', 'Abteilungsleiter Dr. Krause', 'Аргументуй, чому тобі потрібен гнучкий графік або бюджет на професійне навчання. Використовуй ввічливі формули Konjunktiv II.', 'Führe ein kurzes Gespräch über ein Weiterbildungsbudget oder flexible Arbeitszeiten. Bringe konkrete Vorteile für das Team ein.', 'Du bist Dr. Krause, sachlich und kostenbewusst. Fordere Belege und konkrete Vorschläge statt allgemeiner Wünsche.', ?, ?, 'builtin', ?),
          ('sc-p2-d1', 2, 1, 'debate', 'Регулювання ШІ в Європі: захист чи гальмо?', 'Gesellschaft & Tech', 'Journalistin Dr. Hartmann', 'Проведи гостру дискусію рівня C1 про баланс між інноваціями та регулюванням штучного інтелекту в ЄС.', 'Diskutiere mit Dr. Hartmann über Chancen und Risiken der KI-Regulierung in Europa. Nutze differenzierte Konnektoren und Funktionsverbgefüge.', 'Du bist Dr. Hartmann, eine scharfsinnige Wirtschaftsjournalistin. Nutze gehobenes C1-Deutsch, hinterfrage Argumente kritisch und verlange differenzierte Einwände.', ?, ?, 'builtin', ?)`
        )
        .bind(
          JSON.stringify(["weil", "dass", "deshalb"]),
          JSON.stringify(BUILTIN_SCENARIO_HINTS["sc-p0-d1"]),
          now,
          JSON.stringify(["obwohl", "damit", "könnte"]),
          JSON.stringify(BUILTIN_SCENARIO_HINTS["sc-p0-d2"]),
          now,
          JSON.stringify(["weil", "warten auf", "trotzdem"]),
          JSON.stringify(BUILTIN_SCENARIO_HINTS["sc-p0-d3"]),
          now,
          JSON.stringify(["seit", "wenn", "in der / im"]),
          JSON.stringify(BUILTIN_SCENARIO_HINTS["sc-p0-d4"]),
          now,
          JSON.stringify(["obwohl", "lieber", "weil"]),
          JSON.stringify(BUILTIN_SCENARIO_HINTS["sc-p0-d5"]),
          now,
          JSON.stringify(["wenn", "dass", "deshalb"]),
          JSON.stringify(BUILTIN_SCENARIO_HINTS["sc-p0-d6"]),
          now,
          JSON.stringify(["wohingegen", "zumal", "einerseits ... andererseits"]),
          JSON.stringify(BUILTIN_SCENARIO_HINTS["sc-p1-d1"]),
          now,
          JSON.stringify(["insofern", "hätte/könnte", "sich lohnen"]),
          JSON.stringify(BUILTIN_SCENARIO_HINTS["sc-p1-d3"]),
          now,
          JSON.stringify(["nichtsdestotrotz", "in Betracht ziehen", "Rechnung tragen"]),
          JSON.stringify(BUILTIN_SCENARIO_HINTS["sc-p2-d1"]),
          now
        ),
    ]);
  }

  // Sync built-in scenario hints on existing DBs so first 3 hints always cover all target connectors
  try {
    await db.batch(
      Object.entries(BUILTIN_SCENARIO_HINTS).map(([id, hints]) =>
        db
          .prepare(
            "UPDATE scenarios SET hints_json = ? WHERE id = ? AND source = 'builtin'"
          )
          .bind(JSON.stringify(hints), id)
      )
    );
  } catch {
    // non-fatal on pre-migration DBs
  }

  // Stage 2 seed: ensure pluricentric D-A-CH listening clips exist even on already-seeded DBs
  try {
    const clipCount = await db
      .prepare("SELECT COUNT(*) as cnt FROM listening_clips")
      .first<{ cnt: number }>();

    if ((clipCount?.cnt ?? 0) === 0) {
      await seedListeningClips(db, now);
    }
  } catch {
    // Table may not exist yet before 0002_stage2 migration runs
  }

  // Stage 3 seed: ensure interleaving arena items exist even on already-seeded DBs
  try {
    const itemCount = await db
      .prepare("SELECT COUNT(*) as cnt FROM interleaving_items")
      .first<{ cnt: number }>();

    if ((itemCount?.cnt ?? 0) === 0) {
      await seedInterleavingItems(db, now);
    }
  } catch {
    // Table may not exist yet before 0003_stage3 migration runs
  }

  // Instant dictionary seed: ensure core German-Ukrainian lexicon exists and is up to date in D1
  try {
    const [lexCount, sentinel] = await Promise.all([
      db.prepare("SELECT COUNT(*) as cnt FROM german_lexicon").first<{ cnt: number }>(),
      db
        .prepare("SELECT word_norm FROM german_lexicon WHERE word_norm = 'montagmorgen'")
        .first<{ word_norm: string }>(),
    ]);

    if ((lexCount?.cnt ?? 0) < GERMAN_LEXICON_SEED.length || !sentinel) {
      await ensureLexiconSeeded(db);
    }
    seededDbs.add(db);
  } catch {
    // Table may not exist yet before 0012_instant_dictionary migration runs
  }
}

export async function ensureLexiconSeeded(db: D1Database): Promise<void> {
  const CHUNK_SIZE = 50;
  for (let i = 0; i < GERMAN_LEXICON_SEED.length; i += CHUNK_SIZE) {
    const slice = GERMAN_LEXICON_SEED.slice(i, i + CHUNK_SIZE);
    const statements = slice.map((item) =>
      db
        .prepare(
          `INSERT OR REPLACE INTO german_lexicon
           (word_norm, lemma_de, article_or_pattern, translation_uk, chunk_de, chunk_translation_uk, grammar_note_uk, register, is_separable)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          item.word_norm,
          item.lemma_de,
          item.article_or_pattern,
          item.translation_uk,
          item.chunk_de,
          item.chunk_translation_uk,
          item.grammar_note_uk,
          item.register,
          item.is_separable ? 1 : 0
        )
    );
    await db.batch(statements);
  }
}

async function seedListeningClips(db: D1Database, now: string): Promise<void> {
  const clips = [
    {
      id: "lc-p0-de",
      phase: 0,
      accent: "de-DE",
      voice_name: "de-DE-Chirp3-HD-Aoede",
      title: "Kurze Pause im Büro (Berlin)",
      topic_tag: "Alltag & Arbeit",
      transcript_clean:
        "Hallo! Hast du heute schon eine kurze Pause gemacht? Ich war gerade unten in der Bäckerei, weil ich keinen Kaffee mehr im Büro hatte. Wenn wir nachher noch zwanzig Minuten Zeit haben, können wir kurz über den neuen Termin sprechen. Es kommt darauf an, ob Lukas schon die Datei geschickt hat.",
      transcript_reduced:
        "Hi! Hast du heut schon ’ne kurze Pause g'macht? Ich war grad unten in der Bäckerei, weil ich kein’ Kaffee mehr im Büro hatte. Wenn wir nachher noch zwanzig Minuten Zeit ham, können wir kurz über’n neuen Termin sprechen. Es kommt drauf an, ob Lukas schon die Datei g'schickt hat.",
      reductions: [
        { spoken: "’ne", standard: "eine", noteUk: "Ненаголошений артикль eine скорочується до ’ne" },
        { spoken: "ham", standard: "haben", noteUk: "Типова розмовна елізія у формі plural" },
        { spoken: "über’n", standard: "über den", noteUk: "Злиття прийменника та артикля в Akkusativ" },
        { spoken: "drauf", standard: "darauf", noteUk: "Звичайне скорочення займенникового прислівника" },
      ],
      questions: [
        {
          questionUk: "Чому спікер пішов у пекарню?",
          options: ["Він хотів купити хліб додому", "В офісі закінчилася кава", "Він чекав там на Лукаса"],
          correctIndex: 1,
          explanationUk: "«...weil ich keinen Kaffee mehr im Büro hatte».",
        },
        {
          questionUk: "Від чого залежить коротка розмова про новий термін?",
          options: ["Чи надіслав Лукас файл", "Чи буде завтра дощ", "Чи відкрита переговорна"],
          correctIndex: 0,
          explanationUk: "«Es kommt darauf an, ob Lukas schon die Datei geschickt hat».",
        },
      ],
    },
    {
      id: "lc-p0-at",
      phase: 0,
      accent: "de-DE",
      voice_name: "de-DE-Chirp3-HD-Despina",
      title: "Wochenendplan in München",
      topic_tag: "Reisen & Kultur",
      transcript_clean:
        "Hallo! Am Samstag wollen wir eigentlich in die Berge fahren, aber ich habe gerade den Wetterbericht gesehen. Obwohl es am Vormittag noch sonnig sein soll, fängt es am Nachmittag wahrscheinlich zu regnen an. Deshalb bleiben wir vielleicht lieber in München und gehen in eine Ausstellung oder in ein Café.",
      transcript_reduced:
        "Hi! Am Samstag woll’n wir eigentlich in die Berge fahr’n, aber ich hab grad den Wetterbericht g'sehen. Obwohl’s am Vormittag noch sonnig sein soll, fängt’s am Nachmittag wahrscheinlich an zu regnen. Deshalb bleib’n wir vielleicht lieber in München und geh’n in ’ne Ausstellung oder ins Café.",
      reductions: [
        { spoken: "woll’n / fahr’n", standard: "wollen / fahren", noteUk: "Типове розмовне скорочення закінчення -en у Німеччині" },
        { spoken: "obwohl’s", standard: "obwohl es", noteUk: "Злиття займенника es зі сполучником у швидкому мовленні" },
        { spoken: "’ne Ausstellung", standard: "eine Ausstellung", noteUk: "Ненаголошений артикль eine скорочується до ’ne" },
      ],
      questions: [
        {
          questionUk: "Який прогноз погоди на суботу після обіду?",
          options: ["Буде сонячно цілий день", "Імовірно почнеться дощ", "Буде сильний снігопад"],
          correctIndex: 1,
          explanationUk: "«...fängt es am Nachmittag wahrscheinlich zu regnen an».",
        },
        {
          questionUk: "Який запасний план пропонує спікер?",
          options: ["Залишитися в Мюнхені (виставка або кафе)", "Поїхати поїздом у Гамбург", "Працювати з дому"],
          correctIndex: 0,
          explanationUk: "«Deshalb bleiben wir vielleicht lieber in München...».",
        },
      ],
    },
    {
      id: "lc-p1-de",
      phase: 1,
      accent: "de-DE",
      voice_name: "de-DE-Chirp3-HD-Aoede",
      title: "Hybrides Arbeiten im Team-Alltag",
      topic_tag: "IT & Arbeit",
      transcript_clean:
        "Einerseits schätzen viele Kolleginnen und Kollegen die Ruhe im Homeoffice, zumal der lange Arbeitsweg entfällt. Andererseits fällt es uns manchmal schwer, spontane Ideen auszutauschen, wenn alle nur über Video zugeschaltet sind. Deshalb testen wir jetzt zwei feste Bürotage pro Woche und prüfen nach drei Monaten, ob sich diese Regelung wirklich bewährt.",
      transcript_reduced:
        "Einerseits schätzen viele Kollegen ja die Ruhe im Homeoffice, zumal der lange Weg entfällt. Andererseits isses halt manchmal echt schwer, spontane Ideen auszutauschen, wenn alle nur per Video zugeschaltet sin. Drum testen wir jetzt zwei feste Bürotage und schau’n nach drei Monaten, ob sich’s lohnt.",
      reductions: [
        { spoken: "isses", standard: "ist es", noteUk: "Злиття ist + es у швидкому мовленні" },
        { spoken: "halt", standard: "(Modalpartikel)", noteUk: "Додає відтінок «що ж поробиш / так вже є»" },
        { spoken: "drum", standard: "darum / deshalb", noteUk: "Розмовна скорочена форма сполучника" },
      ],
      questions: [
        {
          questionUk: "Яка головна перевага Homeoffice за словами спікера?",
          options: ["Вища зарплата", "Немає довгої дороги на роботу і більше тиші", "Менше нарад"],
          correctIndex: 1,
          explanationUk: "«...die Ruhe im Homeoffice, zumal der lange Arbeitsweg entfällt».",
        },
        {
          questionUk: "Як довго команда тестуватиме нове правило?",
          options: ["Один місяць", "Три місяці", "Один рік"],
          correctIndex: 1,
          explanationUk: "«...und prüfen nach drei Monaten...».",
        },
      ],
    },
    {
      id: "lc-p1-ch",
      phase: 1,
      accent: "de-DE",
      voice_name: "de-DE-Chirp3-HD-Charon",
      title: "Pünktlichkeit und Pendeln mit der Bahn",
      topic_tag: "Reisen & Kultur",
      transcript_clean:
        "Guten Tag! In Deutschland verlassen sich viele Berufspendler auf den öffentlichen Nahverkehr. Obwohl die Züge nicht immer pünktlich sind, lohnt sich das Deutschlandticket für regelmäßige Fahrten sehr schnell. Wenn man oft zwischen größeren Städten unterwegs ist, kann man im Zug sogar konzentriert arbeiten, statt im Stau zu stehen.",
      transcript_reduced:
        "Hallo! Bei uns verlassen sich viele Pendler auf den ÖPNV. Auch wenn die Züge nich immer pünktlich sin, rechnet sich das Deutschlandticket doch recht schnell. Wenn man oft zwischen größeren Städten unterwegs ist, lässt sich im Zug sogar gut arbeiten, statt im Stau festzuhängen.",
      reductions: [
        { spoken: "ÖPNV", standard: "öffentlicher Personennahverkehr", noteUk: "Стандартна німецька абревіатура для міського й регіонального транспорту" },
        { spoken: "nich / sin", standard: "nicht / sind", noteUk: "Типове розмовне випадіння кінцевого -t / -d у Німеччині" },
        { spoken: "rechnet sich", standard: "lohnt sich", noteUk: "Природний синонім до «окупається / вигідно»" },
      ],
      questions: [
        {
          questionUk: "Чому багатьом вигідне Deutschlandticket?",
          options: ["Воно діє лише на вихідних", "Воно швидко окупається при регулярних поїздках", "Воно дає знижку в готелях"],
          correctIndex: 1,
          explanationUk: "«...lohnt sich das Deutschlandticket für regelmäßige Fahrten sehr schnell».",
        },
        {
          questionUk: "Яку перевагу поїзда згадує спікер?",
          options: ["Можна зосереджено працювати замість стояння в заторі", "Усі квитки безкоштовні", "Поїзди ніколи не запізнюються"],
          correctIndex: 0,
          explanationUk: "«...kann man im Zug sogar konzentriert arbeiten, statt im Stau zu stehen».",
        },
      ],
    },
    {
      id: "lc-p2-de",
      phase: 2,
      accent: "de-DE",
      voice_name: "de-DE-Chirp3-HD-Aoede",
      title: "KI-Regulierung zwischen Rechtssicherheit und Innovation",
      topic_tag: "Gesellschaft & Tech",
      transcript_clean:
        "Befürworter einer verbindlichen KI-Regulierung betonen, dass klare Qualitätsstandards überhaupt erst das Vertrauen der Verbraucher schaffen. Kritiker wenden hingegen ein, übermäßige Dokumentationspflichten könnten insbesondere kleinere Unternehmen ausbremsen. Entscheidend dürfte daher sein, inwiefern sich die Vorgaben praxisnah und risikoorientiert umsetzen lassen.",
      transcript_reduced:
        "Also Befürworter sagen klar, ohne verbindliche Standards gibt’s bei den Leuten einfach kein Vertrauen in KI. Kritiker meinen aber, der ganze Papierkram bremst vor allem kleinere Firmen aus. Am Ende hängt’s wohl davon ab, wie praxisnah man das Ganze wirklich hinbekommt.",
      reductions: [
        { spoken: "gibt’s", standard: "gibt es", noteUk: "Контраст Bildungssprache vs живе мовлення" },
        { spoken: "Papierkram", standard: "Dokumentationspflichten", noteUk: "Розмовний еквівалент формального терміна" },
        { spoken: "hinbekommt", standard: "umsetzen lässt", noteUk: "Виразний розмовний синонім до umsetzen" },
      ],
      questions: [
        {
          questionUk: "Який головний аргумент критиків регулювання ШІ?",
          options: ["Зменшення швидкості інтернету", "Надмірна бюрократія може гальмувати малі компанії", "Висока ціна серверів"],
          correctIndex: 1,
          explanationUk: "«...übermäßige Dokumentationspflichten könnten insbesondere kleinere Unternehmen ausbremsen».",
        },
        {
          questionUk: "Від чого залежить успіх правил на думку автора?",
          options: ["Від повної заборони ШІ", "Від практичної та ризик-орієнтованої реалізації", "Від збільшення податків"],
          correctIndex: 1,
          explanationUk: "«...inwiefern sich die Vorgaben praxisnah und risikoorientiert umsetzen lassen».",
        },
      ],
    },
    {
      id: "lc-p2-at",
      phase: 2,
      accent: "de-DE",
      voice_name: "de-DE-Chirp3-HD-Fenrir",
      title: "Nachhaltige Stadtplanung in Deutschland",
      topic_tag: "Alltag & Gesellschaft",
      transcript_clean:
        "Angesichts steigender Sommerhitze stehen zahlreiche europäische Großstädte unter erheblichem Handlungsdruck. Studien zufolge sollen begrünte Fassaden und schattige Plätze die Oberflächentemperatur spürbar senken. Nichtsdestotrotz lassen sich solche Maßnahmen nur dann zügig realisieren, wenn die Kommunen den dafür erforderlichen finanziellen Spielraum erhalten.",
      transcript_reduced:
        "Wegen der immer stärkeren Hitze im Sommer müssen viele Städte halt endlich handeln. Laut Studien bringen begrünte Fassaden und mehr Schatten wirklich messbar kühlere Straßen. Trotzdem klappt sowas nur dann schnell, wenn die Gemeinden auch genug Budget dafür kriegen.",
      reductions: [
        { spoken: "sowas", standard: "solche Maßnahmen", noteUk: "Типове спрощення у спонтанному мовленні" },
        { spoken: "kriegen", standard: "erhalten", noteUk: "Розмовний відповідник формального erhalten" },
        { spoken: "wegen der Hitze", standard: "angesichts steigender Hitze", noteUk: "Перехід від Alltagssprache до Bildungssprache" },
      ],
      questions: [
        {
          questionUk: "Що допомагає відчутно знизити температуру в містах за даними досліджень?",
          options: ["Ширші автодороги", "Озеленені фасади та затінені площі", "Закриття парків уночі"],
          correctIndex: 1,
          explanationUk: "«...begrünte Fassaden und schattige Plätze die Oberflächentemperatur spürbar senken».",
        },
        {
          questionUk: "Яка умова необхідна для швидкого втілення заходів?",
          options: ["Достатній фінансовий простір для громад", "Повна відмова від будівництва", "Скасування громадського транспорту"],
          correctIndex: 0,
          explanationUk: "«...wenn die Kommunen den dafür erforderlichen finanziellen Spielraum erhalten».",
        },
      ],
    },
  ];

  const statements = clips.map((clip) =>
    db
      .prepare(
        `INSERT OR IGNORE INTO listening_clips
         (id, phase, accent, voice_name, title, topic_tag, transcript_clean, transcript_reduced, reductions_json, questions_json, source, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'builtin', ?)`
      )
      .bind(
        clip.id,
        clip.phase,
        clip.accent,
        clip.voice_name,
        clip.title,
        clip.topic_tag,
        clip.transcript_clean,
        clip.transcript_reduced,
        JSON.stringify(clip.reductions),
        JSON.stringify(clip.questions),
        now
      )
  );

  await db.batch(statements);
}

async function seedInterleavingItems(db: D1Database, now: string): Promise<void> {
  const items = [
    // Phase 0 (A2 -> B1)
    {
      id: "il-p0-1",
      phase: 0,
      category: "satzklammer",
      prompt_uk: "Виправ порядок слів у підрядному реченні з «weil»:",
      source_sentence_de: "Ich bleibe heute zu Hause, weil ich bin sehr müde.",
      target_structure: "weil → Verb ans Ende",
      answer_de: "Ich bleibe heute zu Hause, weil ich sehr müde bin.",
      variants: ["weil ich sehr müde bin"],
      contrast_note_uk: "Після weil/dass/wenn/obwohl дієслово завжди йде в самий кінець клаузи.",
    },
    {
      id: "il-p0-2",
      phase: 0,
      category: "kasus",
      prompt_uk: "Постав правильний відмінок після «warten auf»:",
      source_sentence_de: "Wir warten schon lange auf ___ (der Zug).",
      target_structure: "warten auf + Akkusativ",
      answer_de: "Wir warten schon lange auf den Zug.",
      variants: ["auf den Zug", "den Zug"],
      contrast_note_uk: "warten auf вимагає Akkusativ (auf den Zug), а не Dativ (dem).",
    },
    {
      id: "il-p0-3",
      phase: 0,
      category: "connector",
      prompt_uk: "Поєднай два речення через «obwohl» (незважаючи на те, що):",
      source_sentence_de: "Es regnet stark. Wir gehen spazieren.",
      target_structure: "obwohl (Nebensatz) + Inversion",
      answer_de: "Obwohl es stark regnet, gehen wir spazieren.",
      variants: ["Wir gehen spazieren, obwohl es stark regnet."],
      contrast_note_uk: "obwohl виражає контраст і відправляє дієслово в кінець; далі — дієслово на позиції 1.",
    },
    {
      id: "il-p0-4",
      phase: 0,
      category: "konjunktiv",
      prompt_uk: "Перетвори прохання на ввічливий Konjunktiv II (könnte):",
      source_sentence_de: "Können Sie mir das bitte kurz erklären?",
      target_structure: "Höfliche Bitte mit könnte",
      answer_de: "Könnten Sie mir das bitte kurz erklären?",
      variants: ["Könntest du mir das bitte kurz erklären?"],
      contrast_note_uk: "könnten звучить значно ввічливіше за пряме können у робочих проханнях.",
    },
    {
      id: "il-p0-5",
      phase: 0,
      category: "passiv_ersatz",
      prompt_uk: "Передай можливість без громіздкого пасиву (sich lassen):",
      source_sentence_de: "Das Problem kann leicht gelöst werden.",
      target_structure: "sich lassen + Infinitiv",
      answer_de: "Das Problem lässt sich leicht lösen.",
      variants: ["Das Problem lässt sich einfach lösen."],
      contrast_note_uk: "«kann … gelöst werden» природно замінюється на «lässt sich … lösen».",
    },
    {
      id: "il-p0-6",
      phase: 0,
      category: "nominalisierung",
      prompt_uk: "Стисни підрядне речення з «weil» у «wegen + Dat/Gen»:",
      source_sentence_de: "Wir kommen später, weil der Verkehr stark ist.",
      target_structure: "Nominalisierung mit wegen",
      answer_de: "Wegen des starken Verkehrs kommen wir später.",
      variants: ["Wegen dem starken Verkehr kommen wir später."],
      contrast_note_uk: "weil + дієслово перетворюється на компактний іменник після wegen.",
    },
    // Phase 1 (B1 -> B2)
    {
      id: "il-p1-1",
      phase: 1,
      category: "connector",
      prompt_uk: "Обери точніший конектор (підсилена причина замість «weil»):",
      source_sentence_de: "Die Idee ist sinnvoll, ___ wir damit viel Zeit sparen.",
      target_structure: "zumal (підсилена причина)",
      answer_de: "Die Idee ist sinnvoll, zumal wir damit viel Zeit sparen.",
      variants: ["zumal"],
      contrast_note_uk: "zumal = «тим паче, що»; indem описує спосіб дії, а nicht причину.",
    },
    {
      id: "il-p1-2",
      phase: 1,
      category: "passiv_ersatz",
      prompt_uk: "Заміни модальний пасив через «sein + zu + Inf.»:",
      source_sentence_de: "Dieser Fehler muss sofort korrigiert werden.",
      target_structure: "sein + zu + Infinitiv",
      answer_de: "Dieser Fehler ist sofort zu korrigieren.",
      variants: ["ist sofort zu korrigieren"],
      contrast_note_uk: "«muss gemacht werden» → «ist zu machen» (обов’язковість без werden).",
    },
    {
      id: "il-p1-3",
      phase: 1,
      category: "kasus",
      prompt_uk: "Виправ керування дієслова «sich verlassen» та артикль:",
      source_sentence_de: "Ich verlasse mich auf meinem Team.",
      target_structure: "sich verlassen auf + Akk",
      answer_de: "Ich verlasse mich auf mein Team.",
      variants: ["auf mein Team"],
      contrast_note_uk: "sich verlassen auf вимагає Akkusativ (mein Team / den Plan), не Dativ.",
    },
    {
      id: "il-p1-4",
      phase: 1,
      category: "satzklammer",
      prompt_uk: "Закрий праву дієслівну рамку (rechte Satzklammer) для письма:",
      source_sentence_de: "Ich habe gestern gesprochen lange mit der Kundin über den Vertrag.",
      target_structure: "Volle Satzklammer (Perfekt)",
      answer_de: "Ich habe gestern lange mit der Kundin über den Vertrag gesprochen.",
      variants: ["Ich habe gestern mit der Kundin lange über den Vertrag gesprochen."],
      contrast_note_uk: "На письмі Partizip II (gesprochen) має чітко закривати рамку в кінці речення.",
    },
    {
      id: "il-p1-5",
      phase: 1,
      category: "konjunktiv",
      prompt_uk: "Перефразуй чужу думку обережно через суб’єктивний «dürfte»:",
      source_sentence_de: "Das Projekt wird wahrscheinlich nächste Woche fertig.",
      target_structure: "dürfte (імовірне припущення)",
      answer_de: "Das Projekt dürfte nächste Woche fertig werden.",
      variants: ["Das Projekt dürfte nächste Woche fertig sein."],
      contrast_note_uk: "dürfte передає дипломатичне припущення (~70–80% впевненості).",
    },
    {
      id: "il-p1-6",
      phase: 1,
      category: "nominalisierung",
      prompt_uk: "Заміни «machen» на точну Nomen-Verb-Verbindung:",
      source_sentence_de: "Wir müssen morgen eine wichtige Entscheidung machen.",
      target_structure: "eine Entscheidung treffen",
      answer_de: "Wir müssen morgen eine wichtige Entscheidung treffen.",
      variants: ["eine Entscheidung treffen"],
      contrast_note_uk: "Рівень B2/C1 замінює універсальне machen точним treffen (Entscheidung).",
    },
    // Phase 2 (B2 -> C1)
    {
      id: "il-p2-1",
      phase: 2,
      category: "connector",
      prompt_uk: "Встав точний конектор способу дії (indem vs zumal vs wohingegen):",
      source_sentence_de: "Man senkt den Verbrauch, ___ man ältere Geräte ersetzt.",
      target_structure: "indem (спосіб дії)",
      answer_de: "Man senkt den Verbrauch, indem man ältere Geräte ersetzt.",
      variants: ["indem"],
      contrast_note_uk: "indem вказує, ЯКИМ способом досягається результат; zumal — додаткова причина.",
    },
    {
      id: "il-p2-2",
      phase: 2,
      category: "nominalisierung",
      prompt_uk: "Стисни у Partizipialattribut mit zu (C1):",
      source_sentence_de: "Die Maßnahmen, die unbedingt ergriffen werden müssen, sind teuer.",
      target_structure: "zu + Partizip I (Gerundivum)",
      answer_de: "Die unbedingt zu ergreifenden Maßnahmen sind teuer.",
      variants: ["die zu ergreifenden Maßnahmen"],
      contrast_note_uk: "«die … werden müssen» → «die zu + Partizip I + іменник» (типовий C1-стиль).",
    },
    {
      id: "il-p2-3",
      phase: 2,
      category: "konjunktiv",
      prompt_uk: "Передай позицію експерта через Konjunktiv I:",
      source_sentence_de: "Der Experte sagt: «KI verändert den Arbeitsmarkt grundlegend.»",
      target_structure: "Konjunktiv I (indirekte Rede)",
      answer_de: "Der Experte sagt, KI verändere den Arbeitsmarkt grundlegend.",
      variants: ["Dem Experten zufolge verändere KI den Arbeitsmarkt grundlegend."],
      contrast_note_uk: "У нейтральному реферуванні C1 використовуй Konjunktiv I (verändere, sei, habe).",
    },
    {
      id: "il-p2-4",
      phase: 2,
      category: "passiv_ersatz",
      prompt_uk: "Перепиши без werden через «sich lassen»:",
      source_sentence_de: "Dieses Gesetz kann nicht ohne Weiteres geändert werden.",
      target_structure: "sich lassen + Infinitiv",
      answer_de: "Dieses Gesetz lässt sich nicht ohne Weiteres ändern.",
      variants: ["Dieses Gesetz ist nicht ohne Weiteres zu ändern."],
      contrast_note_uk: "Обидва варіанти (lässt sich / ist zu) природні для високого письмового регістру C1.",
    },
    {
      id: "il-p2-5",
      phase: 2,
      category: "satzklammer",
      prompt_uk: "Перевір позицію дієслова після «wohingegen» (протиставлення):",
      source_sentence_de: "Städte wachsen rasant, wohingegen ländliche Regionen verlieren Einwohner.",
      target_structure: "wohingegen → Verb ans Ende",
      answer_de: "Städte wachsen rasant, wohingegen ländliche Regionen Einwohner verlieren.",
      variants: ["wohingegen ländliche Regionen Einwohner verlieren"],
      contrast_note_uk: "wohingegen — підрядний сполучник, тому дієслово (verlieren) стоїть у кінці.",
    },
    {
      id: "il-p2-6",
      phase: 2,
      category: "kasus",
      prompt_uk: "Утвори правильну форму після «angesichts» (Genitiv):",
      source_sentence_de: "___ (die steigende Kosten) müssen wir sparen.",
      target_structure: "angesichts + Genitiv",
      answer_de: "Angesichts der steigenden Kosten müssen wir sparen.",
      variants: ["Angesichts steigender Kosten müssen wir sparen."],
      contrast_note_uk: "angesichts вимагає Genitiv (der steigenden Kosten), не Dativ.",
    },
  ];

  const statements = items.map((item) =>
    db
      .prepare(
        `INSERT OR IGNORE INTO interleaving_items
         (id, phase, category, prompt_uk, source_sentence_de, target_structure, answer_de, accepted_variants_json, contrast_note_uk, source, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'builtin', ?)`
      )
      .bind(
        item.id,
        item.phase,
        item.category,
        item.prompt_uk,
        item.source_sentence_de,
        item.target_structure,
        item.answer_de,
        JSON.stringify(item.variants),
        item.contrast_note_uk,
        now
      )
  );

  await db.batch(statements);
}
