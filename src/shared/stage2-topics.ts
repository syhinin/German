import type { Phase } from "./types";

export interface MonologueTopic {
  topicKey: string;
  phase: Phase;
  titleUk: string;
  titleDe: string;
  cuesDe: string[];
  round1Listener: string;
  round2Listener: string;
  round3Listener: string;
}

export const MONOLOGUE_ROUND_DURATIONS_SEC: Record<Phase, [number, number, number]> = {
  0: [120, 90, 60], // Phase 0 (A2->B1): 2 -> 1.5 -> 1 min
  1: [180, 120, 90], // Phase 1 (B1->B2): 3 -> 2 -> 1.5 min
  2: [180, 120, 90], // Phase 2 (B2->C1): 3 -> 2 -> 1.5 min
};

export const MONOLOGUE_TOPICS: MonologueTopic[] = [
  // Phase 0 (A2 -> B1)
  {
    topicKey: "p0-daily-routine",
    phase: 0,
    titleUk: "Мій типовий робочий день і баланс відпочинку",
    titleDe: "Mein typischer Arbeitstag und meine Pausen",
    cuesDe: [
      "Wann fängt dein Tag an und was machst du zuerst?",
      "Was gefällt dir bei deiner Arbeit oder beim Lernen?",
      "Warum sind kurze Pausen für dich wichtig? (weil ...)",
      "Was möchtest du nächste Woche besser machen?",
    ],
    round1Listener: "Lukas (дружній колега з Берліна)",
    round2Listener: "Anna (нова знайома на мовному курсі)",
    round3Listener: "Herr Weber (куратор проєкту — коротко й чітко)",
  },
  {
    topicKey: "p0-city-living",
    phase: 0,
    titleUk: "Життя у великому місті чи в тихому передмісті",
    titleDe: "Leben in der Großstadt oder auf dem Land",
    cuesDe: [
      "Wo wohnst du lieber und warum?",
      "Nenne zwei Vorteile der Stadt (Verkehr, Arbeit, Freizeit).",
      "Welche Nachteile gibt es? (obwohl / aber ...)",
      "Wie wäre deine Traumwohnung?",
    ],
    round1Listener: "Mia (подруга, яка планує переїзд)",
    round2Listener: "Jonas (колега з Відня)",
    round3Listener: "Frau Klein (екзаменатор B1 — чітка структура)",
  },
  {
    topicKey: "p0-learning-german",
    phase: 0,
    titleUk: "Як я вивчаю німецьку за 30 хвилин на день",
    titleDe: "Wie ich jeden Tag 30 Minuten Deutsch lerne",
    cuesDe: [
      "Seit wann lernst du Deutsch und was ist dein Ziel?",
      "Was ist für dich aktuell am schwierigsten?",
      "Welche Übung hilft dir am meisten? (dass / wenn ...)",
      "Was planst du für den nächsten Monat?",
    ],
    round1Listener: "Tobias (мовний партнер)",
    round2Listener: "Sophie (подруга з Цюриха)",
    round3Listener: "Dr. Becker (методист курсу — підсумок за 1 хв)",
  },
  {
    topicKey: "p0-travel-plan",
    phase: 0,
    titleUk: "Ідеальна коротка поїздка на вихідні",
    titleDe: "Ein perfekter Kurztrip am Wochenende",
    cuesDe: [
      "Wohin würdest du fahren und mit wem?",
      "Wie reist du dorthin (Zug, Auto, Bus) und warum?",
      "Was möchtest du dort sehen oder machen?",
      "Was kostet die Reise ungefähr?",
    ],
    round1Listener: "Lena (подруга для подорожі)",
    round2Listener: "Markus (колега, що любить гори)",
    round3Listener: "Mitarbeiter im Reisebüro (коротке резюме)",
  },
  // Phase 1 (B1 -> B2)
  {
    topicKey: "p1-remote-work",
    phase: 1,
    titleUk: "Homeoffice vs. офіс: як знайти баланс",
    titleDe: "Homeoffice oder Präsenz im Büro?",
    cuesDe: [
      "Aktuelle Tendenz in deiner Branche",
      "Persönliche Erfahrungen mit konzentrierter Arbeit",
      "Vor- und Nachteile für Teamkommunikation",
      "Konkreter Kompromissvorschlag (Hybridmodell)",
    ],
    round1Listener: "Stefan (коллега-скептик)",
    round2Listener: "HR-Managerin Frau Berg",
    round3Listener: "Abteilungsleiter (стислий пітч за 90 с)",
  },
  {
    topicKey: "p1-ai-everyday",
    phase: 1,
    titleUk: "Штучний інтелект у щоденній роботі",
    titleDe: "Künstliche Intelligenz im Arbeitsalltag",
    cuesDe: [
      "Wo nutzt du KI bereits konkret?",
      "Welche Aufgaben lassen sich sinnvoll beschleunigen?",
      "Welche Risiken (Qualität, Datenschutz) siehst du?",
      "Fazit: Werkzeug oder Gefahr?",
    ],
    round1Listener: "Max (розробник)",
    round2Listener: "Julia (проєктна менеджерка)",
    round3Listener: "Kunde (лаконічне пояснення бізнес-цінності)",
  },
  {
    topicKey: "p1-public-transport",
    phase: 1,
    titleUk: "Громадський транспорт чи власне авто у Німеччині",
    titleDe: "Öffentliche Verkehrsmittel oder eigenes Auto",
    cuesDe: [
      "Kosten und Zuverlässigkeit im Alltag",
      "Umweltaspekte und Klimaziele",
      "Unterschiede zwischen Stadt und ländlicher Region",
      "Persönliche Position mit Begründung",
    ],
    round1Listener: "Sabine (експертка з мобільності)",
    round2Listener: "Felix (автолюбитель із Баварії)",
    round3Listener: "Moderator (радіо-коментар 90 с)",
  },
  {
    topicKey: "p1-lifelong-learning",
    phase: 1,
    titleUk: "Навчання протягом усього життя для дорослих",
    titleDe: "Lebenslanges Lernen im Berufsleben",
    cuesDe: [
      "Warum reicht die Ausbildung oft nicht mehr aus?",
      "Wie lassen sich Arbeit und Weiterbildung vereinbaren?",
      "Welche Rolle sollte der Arbeitgeber spielen?",
      "Dein persönliches Erfolgsprinzip",
    ],
    round1Listener: "Kathrin (коуч)",
    round2Listener: "Daniel (керівник команди)",
    round3Listener: "Konferenzteilnehmer (фінальна теза)",
  },
  // Phase 2 (B2 -> C1)
  {
    topicKey: "p2-ai-regulation",
    phase: 2,
    titleUk: "Регулювання ШІ в Європі: захист прав чи гальмо інновацій?",
    titleDe: "KI-Regulierung in Europa: Schutz oder Innovationsbremse?",
    cuesDe: [
      "Ausgangslage: europäischer Rechtsrahmen vs. globaler Wettbewerb",
      "Chancen durch Vertrauen und Transparenz",
      "Risiken einer Überregulierung für KMU und Start-ups",
      "Differenzierte Stellungnahme und Ausblick",
    ],
    round1Listener: "Dr. Hartmann (журналістка Handelsblatt)",
    round2Listener: "Goethe/telc C1 Prüfer",
    round3Listener: "Podiumsdiskussion (стисла 90-секундна позиція)",
  },
  {
    topicKey: "p2-four-day-week",
    phase: 2,
    titleUk: "Чотириденний робочий тиждень: реалістична модель чи утопія?",
    titleDe: "Die Vier-Tage-Woche: tragfähiges Modell oder Illusion?",
    cuesDe: [
      "Produktivitätsargumente und Pilotprojekte",
      "Branchenunterschiede (IT vs. Pflege/Handwerk)",
      "Demografischer Wandel und Fachkräftemangel",
      "Abwägende Schlussfolgerung",
    ],
    round1Listener: "Prof. Lindner (економіст)",
    round2Listener: "Unternehmensberaterin",
    round3Listener: "Executive Briefing (90 с)",
  },
  {
    topicKey: "p2-digital-privacy",
    phase: 2,
    titleUk: "Цифрова автономія та захист даних у сучасному суспільстві",
    titleDe: "Datenschutz vs. Komfort in der digitalen Gesellschaft",
    cuesDe: [
      "Spannungsfeld zwischen Bequemlichkeit und Privatheit",
      "Gesellschaftliche Verantwortung von Plattformen",
      "Medienkompetenz als Bildungsauftrag",
      "Konkrete Handlungsempfehlungen",
    ],
    round1Listener: "Datenschutzbeauftragter",
    round2Listener: "C1-Prüfungspartnerin",
    round3Listener: "Presse-Statement (90 с)",
  },
  {
    topicKey: "p2-urban-housing",
    phase: 2,
    titleUk: "Криза доступного житла у великих містах Німеччини",
    titleDe: "Wohnungsknappheit in Metropolen: Lösungsansätze",
    cuesDe: [
      "Ursachen steigender Mieten (Zuzug, Baukosten, Bürokratie)",
      "Wirkung von Mietpreisbremse vs. Neubauförderung",
      "Nachhaltige Stadtentwicklung und Homeoffice-Effekte",
      "Abgewogenes Gesamturteil",
    ],
    round1Listener: "Stadtplanerin (Відень)",
    round2Listener: "Wirtschaftsredakteur (Цюрих)",
    round3Listener: "Debatten-Schlusswort (90 с)",
  },
];
