export async function ensureSeeded(db: D1Database): Promise<void> {
  const existingProfile = await db
    .prepare("SELECT id FROM user_profile WHERE id = 'owner'")
    .first<{ id: string }>();

  if (existingProfile) {
    return;
  }

  const now = new Date().toISOString();

  await db.batch([
    db
      .prepare(
        `INSERT OR IGNORE INTO user_profile
        (id, phase, target_exam, session_mode, speech_rate, show_hints, interests_json, weekly_goal, tts_voice, updated_at)
        VALUES ('owner', 0, 'universal', '20+10', 0.9, 1, ?, 6, 'de-DE-KatjaNeural', ?)`
      )
      .bind(
        JSON.stringify(["IT & Arbeit", "Alltag in DACH", "Reisen & Kultur"]),
        now
      ),

    // Active Top-3 Fossilization Radar patterns for Phase 0 (A2 -> B1) Ukrainian learners
    db
      .prepare(
        `INSERT OR IGNORE INTO fossilization_patterns
        (id, code, title_uk, title_de, category, priority_rank, status, example_wrong, example_right, created_at)
        VALUES
        ('fp-satzklammer', 'satzklammer_nebensatz', 'Дієслово в кінці підрядного речення', 'Verbendstellung im Nebensatz (weil/dass/wenn/obwohl)', 'syntax', 1, 'active', 'Ich komme heute später, weil ich habe einen Termin.', 'Ich komme heute später, weil ich einen Termin habe.', ?),
        ('fp-kasus', 'kasus_wechselpraep', 'Відмінки після прийменників та керування дієслів', 'Kasus nach Präpositionen & Verben', 'grammar', 2, 'active', 'Ich warte auf dem Bus und denke an meinem Urlaub.', 'Ich warte auf den Bus und denke an meinen Urlaub.', ?),
        ('fp-artikel', 'artikel_gender', 'Артиклі та рід іменників у сталих чанках', 'Genus & Artikel in Chunks', 'lexis', 3, 'active', 'Ich habe eine Problem mit das Internet.', 'Ich habe ein Problem mit dem Internet.', ?),
        ('fp-nvv', 'nvv_overuse_machen', 'Надмірне вживання «machen» замість точних NVV', 'Funktionsverbgefüge statt machen/haben', 'lexis', NULL, 'watching', 'Wir müssen morgen eine Entscheidung machen.', 'Wir müssen morgen eine Entscheidung treffen.', ?),
        ('fp-partikeln', 'modalpartikeln', 'Модальні частки у живій розмові', 'Modalpartikeln (doch, ja, halt, eigentlich)', 'pragmatics', NULL, 'watching', 'Das ist nicht so schwer. Komm mit!', 'Das ist doch eigentlich gar nicht so schwer. Komm einfach mal mit!', ?),
        ('fp-konjunktiv', 'konjunktiv_passiv', 'Konjunktiv I/II та замінники пасиву', 'Konjunktiv & Passiv-Ersatzformen', 'grammar', NULL, 'watching', 'Dieses Gesetz kann man nicht einfach ändern.', 'Dieses Gesetz lässt sich nicht ohne Weiteres ändern.', ?)`
      )
      .bind(now, now, now, now, now, now),

    // Phase 0 (A2 -> B1) scenarios covering Mon-Sat
    db
      .prepare(
        `INSERT OR IGNORE INTO scenarios
        (id, phase, day_of_week, kind, title, topic_tag, ai_role, situation_uk, situation_de, system_prompt, target_connectors_json, hints_json, source, created_at)
        VALUES
        ('sc-p0-d1', 0, 1, 'dialogue', 'Кава-брейк і плани на тиждень', 'Alltag & Arbeit', 'Kollege Lukas aus dem Team', 'Ти зустрів колегу Лукаса на кухні в офісі в понеділок зранку. Розкажи, як пройшли вихідні, і узгодь зустріч щодо поточного завдання на цьому тижні.', 'Du triffst deinen Kollegen Lukas am Montagmorgen in der Büroküche. Ihr sprecht kurz über das Wochenende und plant ein kurzes Meeting für diese Woche.', 'Du bist Lukas, ein freundlicher Kollege in einem kleinen IT-Team. Sprich natürliches, klares Deutsch auf A2+/B1-Niveau. Stelle Fragen, die zu Begründungen (weil/dass) und Terminabsprachen (am/um/auf) einladen.', ?, ?, 'builtin', ?),
        ('sc-p0-d2', 0, 2, 'roleplay', 'Замовлення в ресторані та невелика проблема', 'Alltag in DACH', 'Kellnerin Hannah', 'Ти прийшов на обід у німецький ресторан. Тобі принесли не ту страву або забули напій. Ввічливо поясни проблему, попроси заміну та спитай про рахунок.', 'Du bist im Restaurant zum Mittagessen. Es gibt ein kleines Problem mit deiner Bestellung. Erkläre die Situation höflich, bitte um eine Lösung und frage nach der Rechnung.', 'Du bist Hannah, eine aufmerksame, aber beschäftigte Kellnerin in München. Reagiere realistisch und höflich. Fordere den Lerner sanft auf, Wünsche mit "könnte/hätte gerne" und klare Begründungen zu formulieren.', ?, ?, 'builtin', ?),
        ('sc-p0-d3', 0, 3, 'roleplay', 'Статус проєкту та затримка дедлайну', 'IT & Arbeit', 'Teamleiterin Frau Weber', 'Потрібно коротко доповісти керівниці, що частина завдання затримується через технічну проблему або очікування відповіді. Поясни причину й запропонуй новий план.', 'Du musst deiner Teamleiterin kurz erklären, dass eine Aufgabe etwas länger dauert. Nenne den Grund, sag, auf wen oder was du wartest, und schlage eine Lösung vor.', 'Du bist Frau Weber, eine konstruktive aber direkte Teamleiterin. Frage konkret nach: Woran liegt es? Auf wen wartest du genau? Wann können wir mit dem Ergebnis rechnen?', ?, ?, 'builtin', ?),
        ('sc-p0-d4', 0, 4, 'roleplay', 'Дзвінок орендодавцю щодо ремонту', 'Alltag in DACH', 'Vermieter Herr Becker', 'У твоїй квартирі погано працює опалення або протікає кран на кухні. Поясни проблему господарю житла та домовся про день і час візиту майстра.', 'In deiner Wohnung gibt es ein Problem mit der Heizung oder dem Wasserhahn. Ruf deinen Vermieter an, beschreibe das Problem genau und vereinbare einen Termin für den Handwerker.', 'Du bist Herr Becker, ein etwas beschäftigter Vermieter. Frage genau nach Ort (Wo? In der Küche/im Bad?), Dauer (seit wann?) und Verfügbarkeit (Wann sind Sie zu Hause?).', ?, ?, 'builtin', ?),
        ('sc-p0-d5', 0, 5, 'dialogue', 'Планування короткої поїздки на вихідні', 'Reisen & Kultur', 'Freundin Mia', 'Ви з подругою Мією обираєте між горами та старим містом на вихідні. Порівняй обидва варіанти, вислов власну думку й домовся про транспорт і бюджет.', 'Du planst mit deiner Freundin Mia einen Wochenendausflug. Ihr entscheidet zwischen den Bergen und einer historischen Stadt. Vergleiche beide Ideen und plant die Anreise.', 'Du bist Mia, unternehmungslustig und direkt. Schlage eine Alternative vor, damit der Lerner mit "obwohl", "deshalb" oder "lieber" begründen muss, warum er eine Option bevorzugt.', ?, ?, 'builtin', ?),
        ('sc-p0-d6', 0, 6, 'review', 'Тижневе повторення: улюблена звичка або хобі', 'Alltag & Reflexion', 'Sprachpartner Jonas', 'Поговори з Йонасом про те, що допомагає тобі вивчати німецьку або відпочивати після роботи. Спробуй впевнено вжити щонайменше 2 цільові конектори без пауз.', 'Erzähle deinem Sprachpartner Jonas von deinen Lern- oder Freizeitgewohnheiten. Erkläre, was gut funktioniert, was schwierig ist und was du nächste Woche ändern möchtest.', 'Du bist Jonas, ein neugieriger Gesprächspartner. Greife Antworten auf und stelle Rückfragen zu Gründen (warum?), Bedingungen (wenn...) und Plänen für die nächste Woche.', ?, ?, 'builtin', ?),
        -- Phase 1 (B1 -> B2) starter scenarios
        ('sc-p1-d1', 1, 1, 'debate', 'Homeoffice vs. Büro: де продуктивність вища?', 'IT & Arbeit', 'Kollege Stefan (eher pro Büro)', 'Обговори з колегою, як найкраще організувати гібридну роботу для команди: 2 дні в офісі чи повний remote.', 'Diskutiere mit Stefan über ein sinnvolles Hybrid-Arbeitsmodell. Er bevorzugt mehr Präsenz im Büro, du darfst deine Position vertreten.', 'Du bist Stefan, ein erfahrener Kollege mit klarer Pro-Büro-Meinung. Bleibe freundlich, aber hinterfrage pauschale Aussagen und provoziere präzise Vergleiche.', ?, ?, 'builtin', ?),
        ('sc-p1-d3', 1, 3, 'roleplay', 'Переговори про зміну графіка або оплати', 'IT & Arbeit', 'Abteilungsleiter Dr. Krause', 'Аргументуй, чому тобі потрібен гнучкий графік або бюджет на професійне навчання. Використовуй ввічливі формули Konjunktiv II.', 'Führe ein kurzes Gespräch über ein Weiterbildungsbudget oder flexible Arbeitszeiten. Bringe konkrete Vorteile für das Team ein.', 'Du bist Dr. Krause, sachlich und kostenbewusst. Fordere Belege und konkrete Vorschläge statt allgemeiner Wünsche.', ?, ?, 'builtin', ?),
        -- Phase 2 (B2 -> C1) starter scenario
        ('sc-p2-d1', 2, 1, 'debate', 'Регулювання ШІ в Європі: захист чи гальмо?', 'Gesellschaft & Tech', 'Journalistin Dr. Hartmann', 'Проведи гостру дискусію рівня C1 про баланс між інноваціями та регулюванням штучного інтелекту в ЄС.', 'Diskutiere mit Dr. Hartmann über Chancen und Risiken der KI-Regulierung in Europa. Nutze differenzierte Konnektoren und Funktionsverbgefüge.', 'Du bist Dr. Hartmann, eine scharfsinnige Wirtschaftsjournalistin. Nutze gehobenes C1-Deutsch, hinterfrage Argumente kritisch und verlange differenzierte Einwände.', ?, ?, 'builtin', ?)`
      )
      .bind(
        JSON.stringify(["weil", "dass", "deshalb"]),
        JSON.stringify([
          "Am Wochenende habe ich ..., weil ...",
          "Ich denke, dass wir uns am ... treffen könnten.",
          "Hast du morgen Zeit, um kurz über ... zu sprechen?",
          "Deshalb möchte ich heute zuerst ... erledigen."
        ]),
        now,
        JSON.stringify(["obwohl", "damit", "könnte"]),
        JSON.stringify([
          "Entschuldigung, ich habe eigentlich ... bestellt.",
          "Könnten Sie das bitte umtauschen?",
          "Ich hätte gerne ein Glas Wasser dazu.",
          "Obwohl es gut aussieht, habe ich etwas anderes erwartet."
        ]),
        now,
        JSON.stringify(["weil", "warten auf", "trotzdem"]),
        JSON.stringify([
          "Ich warte noch auf die Rückmeldung von ...",
          "Es dauert leider etwas länger, weil ...",
          "Trotzdem bin ich sicher, dass wir ... schaffen.",
          "Ich schlage vor, dass wir ... auf ... verschieben."
        ]),
        now,
        JSON.stringify(["seit", "wenn", "in der / im"]),
        JSON.stringify([
          "Seit gestern funktioniert ... in der Wohnung nicht mehr.",
          "Es wäre gut, wenn ein Handwerker bald kommen könnte.",
          "Am Donnerstag bin ich ab ... Uhr zu Hause.",
          "Können Sie mir Bescheid geben, wann ...?"
        ]),
        now,
        JSON.stringify(["obwohl", "lieber", "weil"]),
        JSON.stringify([
          "Mir gefallen die Berge besser, weil ...",
          "Obwohl die Zugfahrt etwas teurer ist, ...",
          "Ich würde lieber ... als ...",
          "Wenn das Wetter gut bleibt, können wir ..."
        ]),
        now,
        JSON.stringify(["wenn", "dass", "deshalb"]),
        JSON.stringify([
          "Ich merke, dass ich schneller spreche, wenn ...",
          "Früher war es schwer, aber jetzt ...",
          "Deshalb nehme ich mir jeden Tag ... Minuten Zeit.",
          "Mein Ziel für nächste Woche ist es, ... zu üben."
        ]),
        now,
        JSON.stringify(["wohingegen", "zumal", "einerseits ... andererseits"]),
        JSON.stringify([
          "Einerseits bietet Homeoffice mehr Fokus, andererseits ...",
          "Das ist sinnvoll, zumal der Arbeitsweg entfällt.",
          "Wohingegen die Zusammenarbeit im Büro spontaner bleibt."
        ]),
        now,
        JSON.stringify(["insofern", "hätte/könnte", "sich lohnen"]),
        JSON.stringify([
          "Es würde sich langfristig lohnen, in ... zu investieren.",
          "Insofern wäre ein Pilotprojekt für drei Monate ideal.",
          "Könnten wir uns auf eine konkrete Testphase einigen?"
        ]),
        now,
        JSON.stringify(["nichtsdestotrotz", "in Betracht ziehen", "Rechnung tragen"]),
        JSON.stringify([
          "Man muss beiden Aspekten Rechnung tragen.",
          "Nichtsdestotrotz birgt eine Überregulierung erhebliche Risiken.",
          "Aus meiner Sicht sollte man ... stärker in Betracht ziehen."
        ]),
        now
      ),

    // 8 starter A2 -> B1 formulaic chunks due immediately
    db
      .prepare(
        `INSERT OR IGNORE INTO fsrs_cards
        (id, phrase_de, article_or_pattern, translation_uk, context_sentence, register, phase, due, stability, difficulty, elapsed_days, scheduled_days, learning_steps, reps, lapses, state, created_at)
        VALUES
        ('card-seed-1', 'warten auf (+ Akk)', 'warten auf den/die/das', 'чекати на когось/щось', 'Ich warte schon seit zehn Minuten auf den Bus.', 'standard', 0, ?, 0, 0, 0, 0, 0, 0, 0, 0, ?),
        ('card-seed-2', 'eine Entscheidung treffen', 'die Entscheidung (f)', 'ухвалити рішення', 'Wir müssen heute eine wichtige Entscheidung treffen.', 'standard', 0, ?, 0, 0, 0, 0, 0, 0, 0, 0, ?),
        ('card-seed-3', 'Bescheid geben (+ Dat)', 'jdm. Bescheid geben', 'повідомити / дати знати комусь', 'Ich gebe dir morgen früh kurz Bescheid.', 'standard', 0, ?, 0, 0, 0, 0, 0, 0, 0, 0, ?),
        ('card-seed-4', 'sich freuen auf / über (+ Akk)', 'auf = майбутнє, über = теперішнє', 'радіти чомусь / чекати з радістю', 'Ich freue mich sehr auf das Wochenende in den Bergen.', 'standard', 0, ?, 0, 0, 0, 0, 0, 0, 0, 0, ?),
        ('card-seed-5', 'Lust haben auf (+ Akk)', 'die Lust (f)', 'мати бажання щось зробити', 'Hast du heute Abend Lust auf einen kurzen Spaziergang?', 'umgangssprache', 0, ?, 0, 0, 0, 0, 0, 0, 0, 0, ?),
        ('card-seed-6', 'einen Termin vereinbaren', 'der Termin (m)', 'домовитися про зустріч / візит', 'Ich möchte einen Termin mit dem Handwerker vereinbaren.', 'standard', 0, ?, 0, 0, 0, 0, 0, 0, 0, 0, ?),
        ('card-seed-7', 'Es kommt darauf an, ob ...', 'auf etwas ankommen (Nebensatz)', 'це залежить від того, чи...', 'Es kommt darauf an, ob wir heute genug Zeit haben.', 'standard', 0, ?, 0, 0, 0, 0, 0, 0, 0, 0, ?),
        ('card-seed-8', 'einen Vorschlag machen', 'der Vorschlag (m)', 'внести пропозицію', 'Darf ich dazu einen kurzen Vorschlag machen?', 'standard', 0, ?, 0, 0, 0, 0, 0, 0, 0, 0, ?)`
      )
      .bind(
        now, now,
        now, now,
        now, now,
        now, now,
        now, now,
        now, now,
        now, now,
        now, now
      ),
  ]);
}
