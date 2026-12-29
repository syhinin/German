import type { GermanNlpMetrics } from "../../shared/types";

const NVV_PATTERNS: { label: string; regex: RegExp }[] = [
  { label: "in Betracht ziehen", regex: /\bin\s+betracht\s+(?:zu\s+)?(?:ziehen|zieht|zog|gezogen)\b/i },
  { label: "Rechnung tragen", regex: /\brechnung\s+(?:zu\s+)?(?:tragen|trägt|trug|getragen)\b/i },
  { label: "Abhilfe schaffen", regex: /\babhilfe\s+(?:zu\s+)?(?:schaffen|schafft|schuf|geschaffen)\b/i },
  { label: "zur Verfügung stellen", regex: /\bzur\s+verfügung\s+(?:zu\s+)?(?:stellen|stellt|stellte|gestellt|stehen|steht|stand)\b/i },
  { label: "Kritik üben", regex: /\bkritik\s+(?:zu\s+)?(?:üben|übt|übte|geübt)\b/i },
  { label: "Entscheidung treffen", regex: /\bentscheidung(?:en)?\s+(?:zu\s+)?(?:treffen|trifft|traf|getroffen)\b/i },
  { label: "Maßnahmen ergreifen", regex: /\bmaßnahme(?:n)?\s+(?:zu\s+)?(?:ergreifen|ergreift|ergriff|ergriffen)\b/i },
  { label: "in Anspruch nehmen", regex: /\bin\s+anspruch\s+(?:zu\s+)?(?:nehmen|nimmt|nahm|genommen)\b/i },
  { label: "Stellung nehmen", regex: /\bstellung\s+(?:zu\s+)?(?:nehmen|nimmt|nahm|genommen)\b/i },
  { label: "in Kauf nehmen", regex: /\bin\s+kauf\s+(?:zu\s+)?(?:nehmen|nimmt|nahm|genommen)\b/i },
  { label: "Rücksicht nehmen", regex: /\brücksicht\s+(?:zu\s+)?(?:nehmen|nimmt|nahm|genommen)\b/i },
  { label: "in Frage stellen", regex: /\bin\s+frage\s+(?:zu\s+)?(?:stellen|stellt|stellte|gestellt)\b/i },
  { label: "in Gang setzen", regex: /\bin\s+gang\s+(?:zu\s+)?(?:setzen|setzt|setzte|gesetzt)\b/i },
  { label: "eine Rolle spielen", regex: /\brolle\s+(?:zu\s+)?(?:spielen|spielt|spielte|gespielt)\b/i },
  { label: "Bescheid geben", regex: /\bbescheid\s+(?:zu\s+)?(?:geben|gibt|gab|gegeben|wissen|weiß)\b/i },
  { label: "Wert legen auf", regex: /\bwert\s+(?:zu\s+)?(?:legen|legt|legte|gelegt)\b/i },
  { label: "Bezug nehmen auf", regex: /\bbezug\s+(?:zu\s+)?(?:nehmen|nimmt|nahm|genommen)\b/i },
  { label: "Einfluss nehmen auf", regex: /\beinfluss\s+(?:zu\s+)?(?:nehmen|nimmt|nahm|genommen|üben|ausüben)\b/i },
  { label: "in Erscheinung treten", regex: /\bin\s+erscheinung\s+(?:zu\s+)?(?:treten|tritt|trat|getreten)\b/i },
  { label: "unter Beweis stellen", regex: /\bunter\s+beweis\s+(?:zu\s+)?(?:stellen|stellt|stellte|gestellt)\b/i },
  { label: "in Kraft treten", regex: /\bin\s+kraft\s+(?:zu\s+)?(?:treten|tritt|trat|getreten|setzen)\b/i },
  { label: "zum Ausdruck bringen", regex: /\bzum\s+ausdruck\s+(?:zu\s+)?(?:bringen|bringt|brachte|gebracht)\b/i },
  { label: "außer Acht lassen", regex: /\baußer\s+acht\s+(?:zu\s+)?(?:lassen|lässt|ließ|gelassen)\b/i },
  { label: "zu dem Schluss kommen", regex: /\b(?:zu\s+dem|zum)\s+schluss\s+(?:zu\s+)?(?:kommen|kommt|kam|gekommen)\b/i },
  { label: "Mittel aufstocken", regex: /\bmittel\s+(?:zu\s+)?(?:aufstocken|aufgestockt)\b/i },
  { label: "einen Beitrag leisten", regex: /\bbeitrag\s+(?:zu\s+)?(?:leisten|leistet|leistete|geleistet)\b/i },
  { label: "Folge leisten", regex: /\bfolge\s+(?:zu\s+)?(?:leisten|leistet|leistete|geleistet)\b/i },
  { label: "Verantwortung übernehmen", regex: /\bverantwortung\s+(?:zu\s+)?(?:übernehmen|übernimmt|übernahm|übernommen)\b/i },
  { label: "einen Kompromiss eingehen", regex: /\bkompromiss\s+(?:zu\s+)?(?:eingehen|eingegangen|finden)\b/i },
  { label: "Zustimmung finden", regex: /\bzustimmung\s+(?:zu\s+)?(?:finden|findet|fand|gefunden)\b/i },
];

const CONNECTORS: string[] = [
  "dadurch dass",
  "insofern als",
  "darüber hinaus",
  "nichtsdestotrotz",
  "infolgedessen",
  "einerseits",
  "andererseits",
  "wohingegen",
  "wenngleich",
  "obgleich",
  "hingegen",
  "allerdings",
  "insofern",
  "dennoch",
  "trotzdem",
  "obwohl",
  "zumal",
  "indem",
  "sodass",
  "so dass",
  "während",
  "damit",
  "deshalb",
  "jedoch",
  "folglich",
];

const MODAL_PARTIKELN: string[] = [
  "eigentlich",
  "doch",
  "halt",
  "eben",
  "mal",
  "ja",
  "wohl",
  "bloß",
  "schon",
];

const KONJUNKTIV_REGEX = /\b(sei|seien|habe|dürfte|dürften|könnte|könnten|müsste|müssten|hätte|hätten|wäre|wären|würde|würden|sollte|sollten)\b/gi;
const B1_OVERUSE_REGEX = /\b(machen|macht|gemacht|sagen|sagt|gesagt|weil|aber|sehr|gut|schlecht|viele|dinge|sache|sachen)\b/gi;
const PASSIV_ERSATZ_REGEX = /\b(lässt sich|lassen sich|ist\s+\w+\s+zu\s+\w+|sind\s+\w+\s+zu\s+\w+)\b/gi;

export function analyzeGermanText(text: string): GermanNlpMetrics {
  const clean = text.trim();
  if (!clean) {
    return {
      wordCount: 0,
      sentenceCount: 0,
      avgWordsPerSentence: 0,
      avgClauseLength: 0,
      nvvMatches: [],
      connectorMatches: [],
      modalPartikelnMatches: [],
      nominalisierungCount: 0,
      passivErsatzCount: 0,
      konjunktivCount: 0,
      b1OveruseCount: 0,
      lexicalDiversityTtr: 0,
    };
  }

  const words = clean
    .replace(/[^\p{L}\p{N}'’-]+/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
  const wordCount = words.length;
  const sentences = clean.split(/[.!?]+/).filter((s) => s.trim().length > 0);
  const sentenceCount = Math.max(1, sentences.length);
  const clauses = clean.split(/[.!?;:,]+/).filter((s) => s.trim().length > 0);
  const clauseCount = Math.max(1, clauses.length);

  const nvvMatches = NVV_PATTERNS.filter((p) => p.regex.test(clean)).map(
    (p) => p.label
  );

  const lower = clean.toLowerCase();
  const connectorMatches: string[] = [];
  for (const conn of CONNECTORS) {
    const escaped = conn.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`\\b${escaped}\\b`, "i").test(lower)) {
      connectorMatches.push(conn);
    }
  }

  const modalPartikelnMatches: string[] = [];
  for (const mp of MODAL_PARTIKELN) {
    if (new RegExp(`\\b${mp}\\b`, "i").test(lower)) {
      modalPartikelnMatches.push(mp);
    }
  }

  const nominalisierungCount = words.filter(
    (w) =>
      w.length >= 6 &&
      /(keit|heit|ung|schaft|tion|ismus|ität)$/i.test(w)
  ).length;

  const passivErsatzMatches = clean.match(PASSIV_ERSATZ_REGEX) ?? [];
  const barAdjectives = words.filter(
    (w) => w.length >= 6 && /(bar|bare|barer|bares|baren|lich|liche|lichen)$/i.test(w)
  ).length;
  const passivErsatzCount = passivErsatzMatches.length + Math.min(barAdjectives, 3);

  const konjunktivCount = (clean.match(KONJUNKTIV_REGEX) ?? []).length;
  const b1OveruseCount = (clean.match(B1_OVERUSE_REGEX) ?? []).length;

  const uniqueLower = new Set(words.map((w) => w.toLowerCase()));
  const lexicalDiversityTtr =
    wordCount > 0 ? Number((uniqueLower.size / wordCount).toFixed(2)) : 0;

  return {
    wordCount,
    sentenceCount,
    avgWordsPerSentence: Number((wordCount / sentenceCount).toFixed(1)),
    avgClauseLength: Number((wordCount / clauseCount).toFixed(1)),
    nvvMatches,
    connectorMatches,
    modalPartikelnMatches,
    nominalisierungCount,
    passivErsatzCount,
    konjunktivCount,
    b1OveruseCount,
    lexicalDiversityTtr,
  };
}

/**
 * Reorders items so consecutive elements avoid sharing the same category whenever possible.
 * Implements research-backed Interleaving practice.
 */
export function interleaveByCategory<T extends { category: string }>(items: T[]): T[] {
  const buckets = new Map<string, T[]>();
  for (const item of items) {
    const arr = buckets.get(item.category) ?? [];
    arr.push(item);
    buckets.set(item.category, arr);
  }

  const result: T[] = [];
  let lastCategory = "";

  while (result.length < items.length) {
    const available = Array.from(buckets.entries())
      .filter(([, arr]) => arr.length > 0)
      .sort((a, b) => b[1].length - a[1].length);

    if (available.length === 0) break;

    const pick =
      available.find(([cat]) => cat !== lastCategory) ?? available[0];
    const nextItem = pick[1].shift()!;
    result.push(nextItem);
    lastCategory = pick[0];
  }

  return result;
}
