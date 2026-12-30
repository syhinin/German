import type { ExamLesenTask, ExamPromptTask, Phase } from "./types";

export interface RegisterFlipTask {
  id: string;
  phase: Phase;
  titleUk: string;
  situationUk: string;
  informalHintUk: string;
  formalHintUk: string;
}

export interface WritingSprintTask {
  id: string;
  phase: Phase;
  kind: "email_b1" | "goethe_t2" | "goethe_t1" | "telc_eroerterung";
  titleUk: string;
  promptDe: string;
  promptUk: string;
  targetWords: number;
  knockoutMinWords: number;
  recommendedMin: number;
}

export const REGISTER_FLIP_TASKS: RegisterFlipTask[] = [
  {
    id: "rf-p0-deadline",
    phase: 0,
    titleUk: "Затримка завдання на роботі",
    situationUk:
      "Частина завдання не встигає до дедлайну сьогодні. Повідом про це: (1) дружелюбно колезі у чаті, (2) ввічливо й структуровано керівниці поштою.",
    informalHintUk: "Додай хоча б 2 частки: doch, halt, mal, eigentlich",
    formalHintUk: "Використай ввічливий Konjunktiv II (könnten, wäre) та причинову зв’язку (weil/da)",
  },
  {
    id: "rf-p0-meeting",
    phase: 0,
    titleUk: "Перенесення зустрічі",
    situationUk:
      "У тебе виникла термінова справа завтра зранку, тому потрібно перенести зустріч на четвер.",
    informalHintUk: "Неформально (du): «Hey, ... kannst du mal schauen...»",
    formalHintUk: "Офіційно (Sie): «Sehr geehrte/r ..., wäre es möglich, den Termin zu verschieben?»",
  },
  {
    id: "rf-p1-homeoffice",
    phase: 1,
    titleUk: "Незгода з поверненням в офіс",
    situationUk:
      "Компанія хоче скасувати 2 дні Homeoffice на тиждень. Ти вважаєш це поганою ідеєю.",
    informalHintUk: "Жива реакція колезі + Modalpartikeln (doch, ja, eigentlich, halt)",
    formalHintUk: "Коректний аргумент керівництву (einerseits/andererseits, zumal, NVV)",
  },
  {
    id: "rf-p1-budget",
    phase: 1,
    titleUk: "Запит на бюджет для навчання",
    situationUk:
      "Ти хочеш пройти професійний курс, який коштує €600, і просиш підтримку компанії.",
    informalHintUk: "Розмовно про користь курсу з колегою",
    formalHintUk: "Формальна пропозиція керівнику (sich lohnen, in Betracht ziehen, dürfte)",
  },
  {
    id: "rf-p2-ai-policy",
    phase: 2,
    titleUk: "Оцінка нового правила щодо ШІ",
    situationUk:
      "Керівництво ввело суворі правила використання AI-інструментів, що сповільнює роботу команди.",
    informalHintUk: "Stammtisch/колезі: розмовні частки (doch, ja wohl, eigentlich, halt)",
    formalHintUk: "Vorstand/іспит C1: Bildungssprache, NVV, Passiv-Ersatz, без модальних часток!",
  },
  {
    id: "rf-p2-reorg",
    phase: 2,
    titleUk: "Критичний відгук про реорганізацію",
    situationUk:
      "Після злиття двох відділів комунікація погіршилася й дублюються задачі.",
    informalHintUk: "Емоційно, але конструктивно колезі в чаті",
    formalHintUk: "Зважено й аналітично в доповіді (Rechnung tragen, Abhilfe schaffen, nichtsdestotrotz)",
  },
];

export const WRITING_SPRINT_TASKS: WritingSprintTask[] = [
  {
    id: "ws-b1-email",
    phase: 0,
    kind: "email_b1",
    titleUk: "Робочий лист: затримка проєкту (~100 слів)",
    promptUk:
      "Напиши короткий лист керівнику: поясни, чому завдання затримується (weil), попроси ще 2 дні (könnte/wäre) і запропонуй план дій.",
    promptDe:
      "Schreiben Sie eine kurze E-Mail an Ihre Teamleiterin. Erklären Sie den Grund der Verzögerung, bitten Sie höflich um zwei zusätzliche Tage und schlagen Sie vor, wie Sie das Problem lösen.",
    targetWords: 100,
    knockoutMinWords: 50,
    recommendedMin: 12,
  },
  {
    id: "ws-b1-forum",
    phase: 0,
    kind: "email_b1",
    titleUk: "Короткий допис: спорт або робота з дому (~90 слів)",
    promptUk:
      "Поділися думкою на форумі про роботу з дому або хобі: використай щонайменше 2 сполучники (weil, obwohl, deshalb) та чітке завершення речень.",
    promptDe:
      "Schreiben Sie einen kurzen Beitrag für ein Online-Forum zum Thema 'Homeoffice im Alltag: Was gefällt mir und was ist schwierig?'. Nennen Sie zwei Vorteile, ein Problem und Ihre persönliche Meinung.",
    targetWords: 90,
    knockoutMinWords: 45,
    recommendedMin: 10,
  },
  {
    id: "ws-goethe-t2",
    phase: 1,
    kind: "goethe_t2",
    titleUk: "Goethe C1 T2 — Офіційний лист (~120 слів)",
    promptUk:
      "Офіційна скарга/пропозиція щодо нових умов роботи в офісі (шум у open-space). Нагадай, що <60 слів = нокаут (0 балів).",
    promptDe:
      "In Ihrem Unternehmen wurde ein Großraumbüro eingeführt, wodurch konzentriertes Arbeiten kaum noch möglich ist. Schreiben Sie eine sachliche E-Mail an die Geschäftsleitung: Schildern Sie die Folgen, gehen Sie auf das Ziel der Umstellung ein und unterbreiten Sie konkrete Lösungsvorschläge.",
    targetWords: 120,
    knockoutMinWords: 60,
    recommendedMin: 15,
  },
  {
    id: "ws-goethe-t1",
    phase: 2,
    kind: "goethe_t1",
    titleUk: "Goethe C1 T1 — Diskussionsbeitrag (~230 слів)",
    promptUk:
      "Дискусійний допис для онлайн-форуму про 4-денний робочий тиждень. <115 слів = нокаут (0 балів у Goethe 2024).",
    promptDe:
      "Verfassen Sie einen Forumsbeitrag zum Thema 'Die Vier-Tage-Woche: Zukunft der Arbeit oder wirtschaftliches Risiko?'. Gehen Sie auf Produktivität, Branchenunterschiede und Vereinbarkeit von Beruf und Familie ein und vertreten Sie eine differenzierte eigene Position.",
    targetWords: 230,
    knockoutMinWords: 115,
    recommendedMin: 25,
  },
  {
    id: "ws-telc-eroerterung",
    phase: 2,
    kind: "telc_eroerterung",
    titleUk: "telc C1 — Erörterung / Stellungnahme (≥350 слів)",
    promptUk:
      "Аргументативне есе про баланс між інноваціями та регулюванням ШІ. У telc C1 рекомендований обсяг ≥350 слів.",
    promptDe:
      "Soll der Einsatz künstlicher Intelligenz in Bildung und Arbeitswelt strenger gesetzlich reguliert werden? Setzen Sie sich differenziert mit Chancen und Risiken auseinander und nehmen Sie begründet Stellung.",
    targetWords: 350,
    knockoutMinWords: 220,
    recommendedMin: 35,
  },
];

export const EXAM_LESEN_TASKS: ExamLesenTask[] = [
  // Phase 0 (A2 -> B1)
  {
    id: "lesen-goethe-b1-1",
    phase: 0,
    examType: "goethe",
    title: "Goethe B1 · Lesen / Лексика і сполучники",
    introUk: "Обери правильний варіант рівня B1 для кожного пропуску:",
    textWithGaps:
      "Ich arbeite seit einem Jahr in einer kleinen IT-Firma. Jeden Morgen fahre ich mit dem Zug ins Büro, (1) ___ der Verkehr auf der Straße zu stark ist. Manchmal muss ich zehn Minuten (2) ___ den Zug warten. (3) ___ ich oft müde bin, macht mir die Arbeit Spaß. Heute müssen wir im Team eine wichtige Entscheidung (4) ___. Wenn wir früher fertig sind, gebe ich dir sofort (5) ___. (6) ___ wir am Abend noch Zeit hätten, könnten wir zusammen etwas essen gehen.",
    gaps: [
      {
        gapNumber: 1,
        options: ["weil", "trotzdem", "aber", "deshalb"],
        correctIndex: 0,
        explanationUk: "«weil» вводить причину і відправляє дієслово (ist) у кінець речення.",
      },
      {
        gapNumber: 2,
        options: ["für", "auf", "an", "über"],
        correctIndex: 1,
        explanationUk: "Керування дієслова: «warten auf + Akkusativ» (auf den Zug).",
      },
      {
        gapNumber: 3,
        options: ["Obwohl", "Weil", "Damit", "Trotzdem"],
        correctIndex: 0,
        explanationUk: "«Obwohl» виражає контраст (хоча я часто втомлений…) із дієсловом у кінці.",
      },
      {
        gapNumber: 4,
        options: ["machen", "nehmen", "treffen", "haben"],
        correctIndex: 2,
        explanationUk: "Стале словосполучення: «eine Entscheidung treffen» (ухвалити рішення).",
      },
      {
        gapNumber: 5,
        options: ["Antwort", "Bescheid", "Termin", "Lösung"],
        correctIndex: 1,
        explanationUk: "«jdm. Bescheid geben» = повідомити / дати знати комусь.",
      },
      {
        gapNumber: 6,
        options: ["Wenn", "Dass", "Weil", "Seit"],
        correctIndex: 0,
        explanationUk: "«Wenn» вводить умовне речення (якщо ввечері ще матимемо час…).",
      },
    ],
  },
  {
    id: "lesen-telc-b1-1",
    phase: 0,
    examType: "telc",
    title: "telc B1 · Sprachbausteine (Базова граматика)",
    introUk: "Перевір прийменники, відмінки та базовий порядок слів рівня B1:",
    textWithGaps:
      "Liebe Anna, ich freue mich sehr (1) ___ deinen Besuch nächste Woche! Ich möchte vorher noch einen Termin (2) ___ dem Zahnarzt vereinbaren, (3) ___ ich am Wochenende genug Zeit für dich habe. Es regnet zwar oft im Herbst, (4) ___ können wir am Samstag ins Museum gehen. (5) ___ du mir bitte kurz schreiben, wann dein Zug ankommt? Ich hole dich dann direkt (6) ___ Bahnhof ab.",
    gaps: [
      {
        gapNumber: 1,
        options: ["über", "auf", "für", "mit"],
        correctIndex: 1,
        explanationUk: "«sich freuen auf + Akk» вживається для майбутньої події.",
      },
      {
        gapNumber: 2,
        options: ["bei", "zu", "auf", "nach"],
        correctIndex: 0,
        explanationUk: "«einen Termin bei dem (beim) Arzt» = запис до лікаря.",
      },
      {
        gapNumber: 3,
        options: ["weil", "obwohl", "damit", "aber"],
        correctIndex: 2,
        explanationUk: "«damit» виражає мету (щоб я мав достатньо часу).",
      },
      {
        gapNumber: 4,
        options: ["weil", "trotzdem", "obwohl", "dass"],
        correctIndex: 1,
        explanationUk: "«trotzdem» = «попри це», після нього одразу стоїть дієслово (können wir).",
      },
      {
        gapNumber: 5,
        options: ["Könntest", "Müsst", "Sollst", "Darfst"],
        correctIndex: 0,
        explanationUk: "«Könntest du…?» — ввічливе прохання у Konjunktiv II.",
      },
      {
        gapNumber: 6,
        options: ["am", "im", "auf", "nach"],
        correctIndex: 0,
        explanationUk: "«am Bahnhof» (an dem Bahnhof) = на вокзалі.",
      },
    ],
  },
  // Phase 1 (B1 -> B2)
  {
    id: "lesen-goethe-b2-1",
    phase: 1,
    examType: "goethe",
    title: "Goethe B2 · Lesen / Зв’язність та NVV",
    introUk: "Обери точний варіант рівня B2 для кожного пропуску:",
    textWithGaps:
      "Viele Unternehmen testen derzeit hybride Arbeitsmodelle. Einerseits bietet das Homeoffice mehr Ruhe, (1) ___ der lange Arbeitsweg entfällt. (2) ___ darf man nicht vergessen, dass spontane Gespräche im Team seltener werden. Eine klare Regelung lässt (3) ___ jedoch leicht finden, wenn beide Seiten offen miteinander sprechen. Laut einer neuen Umfrage (4) ___ sich die Produktivität sogar verbessern. Entscheidend ist, ob die Firma auch weiterhin großen Wert (5) ___ regelmäßiges Feedback legt. Nur so kann langfristig Vertrauen (6) ___.",
    gaps: [
      {
        gapNumber: 1,
        options: ["zumal", "wohingegen", "obwohl", "trotzdem"],
        correctIndex: 0,
        explanationUk: "«zumal» = «тим паче, що» (підсилена причина).",
      },
      {
        gapNumber: 2,
        options: ["Andererseits", "Deshalb", "Weil", "Indem"],
        correctIndex: 0,
        explanationUk: "Парна конструкція: «Einerseits … Andererseits …».",
      },
      {
        gapNumber: 3,
        options: ["es", "sich", "man", "uns"],
        correctIndex: 1,
        explanationUk: "Замінник пасиву: «lässt sich finden» (= kann gefunden werden).",
      },
      {
        gapNumber: 4,
        options: ["dürfte", "muss", "sollte", "lässt"],
        correctIndex: 0,
        explanationUk: "«dürfte» передає обережне припущення (ймовірно покращиться).",
      },
      {
        gapNumber: 5,
        options: ["auf", "für", "über", "an"],
        correctIndex: 0,
        explanationUk: "Стале керування: «Wert legen auf + Akk» (надавати значення).",
      },
      {
        gapNumber: 6,
        options: ["entstehen", "entstanden", "entsteht", "zu entstehen"],
        correctIndex: 0,
        explanationUk: "Після модального дієслова «kann» у кінці стоїть інфінітив (entstehen).",
      },
    ],
  },
  {
    id: "lesen-telc-b2-1",
    phase: 1,
    examType: "telc",
    title: "telc B2 · Sprachbausteine (Колокації і керування)",
    introUk: "Перевір точність прийменників, сполучників і сталих виразів рівня B2:",
    textWithGaps:
      "Immer mehr Menschen nutzen öffentliche Verkehrsmittel, (1) ___ einen Beitrag zum Klimaschutz zu leisten. Allerdings verlassen sich viele Pendler (2) ___, dass die Züge pünktlich fahren. (3) ___ starker Verspätungen greifen manche dann doch wieder zum Auto. Experten betonen, dass dieses Problem nur durch höhere Investitionen zu lösen (4) ___. Wenn der Staat diese Pläne in (5) ___ zieht, verbessert sich die Qualität spürbar. Es lohnt (6) ___ daher, geduldig zu bleiben.",
    gaps: [
      {
        gapNumber: 1,
        options: ["um", "damit", "weil", "ohne"],
        correctIndex: 0,
        explanationUk: "Конструкція мети з однаковим підметом: «um … zu + Inf.».",
      },
      {
        gapNumber: 2,
        options: ["daran", "darauf", "dafür", "damit"],
        correctIndex: 1,
        explanationUk: "Керування: «sich verlassen auf + Akk» → корелят «darauf, dass…».",
      },
      {
        gapNumber: 3,
        options: ["Wegen", "Trotz", "Obwohl", "Weil"],
        correctIndex: 0,
        explanationUk: "Причиновий прийменник: «Wegen + Genitiv» (через сильні запізнення).",
      },
      {
        gapNumber: 4,
        options: ["ist", "wird", "hat", "kann"],
        correctIndex: 0,
        explanationUk: "Замінник пасиву: «sein + zu + Inf.» (= kann gelöst werden).",
      },
      {
        gapNumber: 5,
        options: ["Betracht", "Frage", "Kauf", "Anspruch"],
        correctIndex: 0,
        explanationUk: "Стале NVV: «in Betracht ziehen» (розглядати / брати до уваги).",
      },
      {
        gapNumber: 6,
        options: ["sich", "es", "ihm", "dir"],
        correctIndex: 0,
        explanationUk: "Зворотне дієслово: «es lohnt sich» (це варто того).",
      },
    ],
  },
  // Phase 2 (B2 -> C1)
  {
    id: "lesen-goethe-t1-1",
    phase: 2,
    examType: "goethe",
    title: "Goethe C1 · Lesen T1 / NVV & Konnektoren",
    introUk: "Обери єдиний стилістично й граматично точний варіант C1 для кожного пропуску:",
    textWithGaps:
      "Angesichts des Fachkräftemangels müssen Unternehmen neue Wege einschlagen und flexible Arbeitsmodelle in (1) ___ ziehen. Einerseits steigert das Homeoffice die Zufriedenheit, (2) ___ der tägliche Arbeitsweg entfällt. (3) ___ darf nicht außer Acht (4) ___ werden, dass der persönliche Austausch leidet. Experten empfehlen daher, beiden Bedürfnissen Rechnung zu (5) ___, (6) ___ langfristig eine ausgewogene Unternehmenskultur erhalten bleibt.",
    gaps: [
      {
        gapNumber: 1,
        options: ["Betracht", "Meinung", "Ansicht", "Rücksicht"],
        correctIndex: 0,
        explanationUk: "Стале NVV: «etwas in Betracht ziehen» (розглядати / брати до уваги).",
      },
      {
        gapNumber: 2,
        options: ["wohingegen", "zumal", "obgleich", "indem"],
        correctIndex: 1,
        explanationUk: "«zumal» = «тим паче, що» (підсилена причина).",
      },
      {
        gapNumber: 3,
        options: ["Nichtsdestotrotz", "Folglich", "Sodass", "Indem"],
        correctIndex: 0,
        explanationUk: "«Nichtsdestotrotz» = «попри це / тим не менш» (контраст).",
      },
      {
        gapNumber: 4,
        options: ["genommen", "gelassen", "gestellt", "gezogen"],
        correctIndex: 1,
        explanationUk: "Стале NVV: «etwas außer Acht lassen» (не брати до уваги / ігнорувати).",
      },
      {
        gapNumber: 5,
        options: ["machen", "führen", "tragen", "geben"],
        correctIndex: 2,
        explanationUk: "Стале NVV: «einer Sache Rechnung tragen» (враховувати щось).",
      },
      {
        gapNumber: 6,
        options: ["damit", "obwohl", "trotzdem", "während"],
        correctIndex: 0,
        explanationUk: "«damit» вводить підрядне мети (щоб у довгостроковій перспективі зберегти…).",
      },
    ],
  },
  {
    id: "lesen-telc-sb-1",
    phase: 2,
    examType: "telc",
    title: "telc C1 · Sprachbausteine (Präpositionen & Syntax)",
    introUk: "Перевір точність прийменників, замінників пасиву та логічних конекторів:",
    textWithGaps:
      "Die Digitalisierung der Verwaltung lässt (1) ___ nicht mehr aufhalten. Bürgerinnen und Bürger legen großen Wert (2) ___, Anträge unkompliziert online stellen zu können. (3) ___ mangelnder Datenschutzbedenken zögern jedoch einige Kommunen. Studien zufolge (4) ___ eine schrittweise Einführung die Akzeptanz spürbar erhöhen. Es wäre dringend (5) ___, den Behörden entsprechende Mittel zur (6) ___ zu stellen.",
    gaps: [
      {
        gapNumber: 1,
        options: ["sich", "es", "man", "ihr"],
        correctIndex: 0,
        explanationUk: "Замінник пасиву: «sich lassen + Infinitiv» (= kann nicht aufgehalten werden).",
      },
      {
        gapNumber: 2,
        options: ["dafür", "darauf", "daran", "damit"],
        correctIndex: 1,
        explanationUk: "Керування: «Wert legen auf + Akk» → корелят «darauf, … zu …».",
      },
      {
        gapNumber: 3,
        options: ["Wegen", "Trotz", "Während", "Infolge"],
        correctIndex: 1,
        explanationUk: "Контраст у цьому контексті потребує «Trotz + Genitiv» (або перевірки логіки).",
      },
      {
        gapNumber: 4,
        options: ["dürfte", "mag", "braucht", "lässt"],
        correctIndex: 0,
        explanationUk: "Суб’єктивне обережне припущення C1: «dürfte» (ймовірно могло б).",
      },
      {
        gapNumber: 5,
        options: ["gemacht", "geboten", "gelassen", "gegeben"],
        correctIndex: 1,
        explanationUk: "Високий стиль C1: «Es wäre dringend geboten» (= вкрай необхідно).",
      },
      {
        gapNumber: 6,
        options: ["Verfügung", "Entscheidung", "Lösung", "Kenntnis"],
        correctIndex: 0,
        explanationUk: "Стале NVV: «Mittel zur Verfügung stellen» (надати кошти у розпорядження).",
      },
    ],
  },
];

export const EXAM_PROMPT_TASKS: ExamPromptTask[] = [
  // Phase 0 (A2 -> B1)
  {
    id: "ex-goethe-b1-schreiben",
    phase: 0,
    examType: "goethe",
    module: "schreiben",
    title: "Goethe B1 · Schreiben (E-Mail ~90 слів)",
    promptUk: "Напиши короткий лист другові про зміну планів на вихідні (~90 слів).",
    promptDe:
      "Sie wollten am Samstag mit Ihrem Freund Lukas in die Berge fahren. Jetzt müssen Sie leider arbeiten. Schreiben Sie eine E-Mail: Erklären Sie warum, entschuldigen Sie sich und schlagen Sie einen neuen Termin vor.",
    targetWords: 90,
    knockoutMinWords: 45,
    cuesDe: ["Grund erklären (weil)", "Höflich entschuldigen", "Neuer Termin vorschlagen", "Frage am Ende"],
  },
  {
    id: "ex-goethe-b1-sprechen",
    phase: 0,
    examType: "goethe",
    module: "sprechen",
    title: "Goethe B1 · Sprechen (Коротка презентація)",
    promptUk: "Надиктуй або напиши короткий виступ (~1.5–2 хв) про власний досвід вивчення мов.",
    promptDe:
      "Halten Sie eine kurze Präsentation zum Thema: 'Fremdsprachen lernen mit Apps: Vorteile und Nachteile'.",
    targetWords: 100,
    knockoutMinWords: 45,
    cuesDe: ["Eigene Erfahrung", "Vorteile nennen", "Ein Nachteil nennen", "Ihre Meinung"],
  },
  {
    id: "ex-telc-b1-schreiben",
    phase: 0,
    examType: "telc",
    module: "schreiben",
    title: "telc B1 · Schreiben (Офіційне повідомлення ~95 слів)",
    promptUk: "Напиши короткий лист до мовної школи з проханням перенести урок (~95 слів).",
    promptDe:
      "Schreiben Sie eine kurze Nachricht an Ihre Sprachschule. Sie können nächste Woche wegen einer Dienstreise nicht zum Kurs kommen und bitten um die Hausaufgaben.",
    targetWords: 95,
    knockoutMinWords: 45,
    cuesDe: ["Grund nennen (wegen/weil)", "Zeitraum genau angeben", "Um Hausaufgaben bitten", "Höflicher Gruß"],
  },
  {
    id: "ex-telc-b1-sprechen",
    phase: 0,
    examType: "telc",
    module: "sprechen",
    title: "telc B1 · Sprechen (Пояснення плану)",
    promptUk: "Надиктуй або напиши, як ти організуєш спільну поїздку чи святкування.",
    promptDe:
      "Sie planen einen kurzen Ausflug am Wochenende mit einem Kollegen. Beschreiben Sie Ihren Vorschlag und begründen Sie Ihre Wahl.",
    targetWords: 95,
    knockoutMinWords: 45,
    cuesDe: ["Wohin fahren?", "Verkehrsmittel", "Was machen?", "Kosten / Zeit"],
  },
  // Phase 1 (B1 -> B2)
  {
    id: "ex-goethe-b2-schreiben",
    phase: 1,
    examType: "goethe",
    module: "schreiben",
    title: "Goethe B2 · Schreiben (Формування позиції ~150 слів)",
    promptUk: "Напиши аргументований допис для форуму (~150 слів) про баланс між роботою та відпочинком.",
    promptDe:
      "Verfassen Sie einen Forumsbeitrag zum Thema 'Sollten Unternehmen nach Feierabend keine E-Mails mehr schreiben?'. Nennen Sie Vorteile, mögliche Probleme und Ihre Meinung.",
    targetWords: 150,
    knockoutMinWords: 75,
    cuesDe: ["Ihre Position klar nennen", "Vorteile der Regelung", "Gegenargumente", "Ein konkretes Beispiel"],
  },
  {
    id: "ex-goethe-b2-sprechen",
    phase: 1,
    examType: "goethe",
    module: "sprechen",
    title: "Goethe B2 · Sprechen (Vortrag ~3 хв)",
    promptUk: "Надиктуй або напиши структуру виступу рівня B2 про роботу в міжнародній команді.",
    promptDe:
      "Halten Sie einen kurzen Vortrag: 'Arbeiten im Homeoffice vs. im Büro: Wie finden Teams die richtige Balance?'",
    targetWords: 160,
    knockoutMinWords: 75,
    cuesDe: ["Alternativen beschreiben", "Vor- und Nachteile", "Eigene Erfahrung", "Kurzes Fazit"],
  },
  {
    id: "ex-telc-b2-schreiben",
    phase: 1,
    examType: "telc",
    module: "schreiben",
    title: "telc B2 · Schreiben (Запит або скарга ~150 слів)",
    promptUk: "Напиши ввічливий офіційний лист зі скаргою на сервіс і пропозицією рішення (~150 слів).",
    promptDe:
      "Sie haben einen Online-Kurs gebucht, aber mehrere versprochene Materialien fehlen. Schreiben Sie eine formelle Beschwerde an den Anbieter.",
    targetWords: 150,
    knockoutMinWords: 75,
    cuesDe: ["Grund der Beschwerde", "Konkrete Beispiele", "Lösung erwarten", "Frist setzen"],
  },
  {
    id: "ex-telc-b2-sprechen",
    phase: 1,
    examType: "telc",
    module: "sprechen",
    title: "telc B2 · Sprechen (Презентація теми)",
    promptUk: "Надиктуй презентацію про переваги й виклики цифрового навчання.",
    promptDe:
      "Präsentieren Sie das Thema 'Online-Lernen: Eine echte Alternative zum Präsenzkurs?' mit Vor- und Nachteilen.",
    targetWords: 155,
    knockoutMinWords: 75,
    cuesDe: ["Eigene Situation", "Zwei Vorteile", "Ein Risiko", "Fazit"],
  },
  // Phase 2 (B2 -> C1)
  {
    id: "ex-goethe-schreiben-1",
    phase: 2,
    examType: "goethe",
    module: "schreiben",
    title: "Goethe C1 (2024) · Schreiben T1 (~230 слів)",
    promptUk: "Напиши дискусійний допис для форуму (~230 слів). Нокаут-поріг Goethe: <115 слів = 0 балів.",
    promptDe:
      "Diskutieren Sie in einem Forumsbeitrag: 'Sollte der öffentliche Nahverkehr in Innenstädten kostenlos sein?' Nennen Sie Vorteile, Gegenargumente und Ihre eigene begründete Meinung.",
    targetWords: 230,
    knockoutMinWords: 115,
    cuesDe: ["Finanzierung", "Klimaschutz & Stauentlastung", "Qualität/Taktung", "Eigene Stellungnahme"],
  },
  {
    id: "ex-goethe-sprechen-1",
    phase: 2,
    examType: "goethe",
    module: "sprechen",
    title: "Goethe C1 (2024) · Sprechen T1 Vortrag",
    promptUk: "Надиктуй або введи структуру доповіді (3–5 хв) про дистанційну роботу та корпоративну культуру.",
    promptDe:
      "Halten Sie einen kurzen Vortrag zum Thema: 'Homeoffice: Chance für mehr Lebensqualität oder Verlust des Teamgeists?'",
    targetWords: 220,
    knockoutMinWords: 80,
    cuesDe: [
      "Situation in Ihrem Umfeld beschreiben",
      "Verschiedene Perspektiven (Beschäftigte vs. Unternehmen)",
      "Ein konkretes Beispiel nennen",
      "Fazit und Empfehlung formulieren",
    ],
  },
  {
    id: "ex-telc-schreiben-1",
    phase: 2,
    examType: "telc",
    module: "schreiben",
    title: "telc C1 · Erörterung / Stellungnahme (≥350 слів)",
    promptUk: "Напиши аргументативне есе (ціль telc ≥350 слів). Увімкнено подвійне (+ арбітражне) оцінювання.",
    promptDe:
      "Erörtern Sie die Frage: 'Macht ständige digitale Erreichbarkeit uns produktiver oder schadet sie unserer Gesundheit?' Nehmen Sie am Ende klar Stellung.",
    targetWords: 350,
    knockoutMinWords: 200,
    cuesDe: ["Einleitung & Relevanz", "Pro-Argumente", "Kontra-Argumente", "Abgewogenes Fazit"],
  },
  {
    id: "ex-telc-sprechen-1",
    phase: 2,
    examType: "telc",
    module: "sprechen",
    title: "telc C1 · Präsentation (T1A)",
    promptUk: "Надиктуй презентацію на ~3 хв (структура, зв’язки, власна позиція).",
    promptDe:
      "Präsentieren Sie das Thema 'Lebenslanges Lernen als Schlüssel zum beruflichen Erfolg' anhand eigener Erfahrungen und aktueller Entwicklungen.",
    targetWords: 200,
    knockoutMinWords: 80,
    cuesDe: ["Bedeutung des Themas", "Eigene Beispiele", "Rolle von Arbeitgebern", "Kurzer Ausblick"],
  },
];
