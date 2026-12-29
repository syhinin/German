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
    formalHintUk: "Використай ввічливий Konjunktiv II (könnten, wäre) та কারণ-зв’язку (weil/da)",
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
  {
    id: "lesen-goethe-t1-1",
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
  {
    id: "ex-goethe-schreiben-1",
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
