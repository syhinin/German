const SUBORDINATE_CONJUNCTIONS = new Set([
  "weil",
  "dass",
  "obwohl",
  "obgleich",
  "damit",
  "wenn",
  "als",
  "während",
  "indem",
  "zumal",
  "insofern",
  "sobald",
  "solange",
  "bevor",
  "nachdem",
  "ob",
]);

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function splitSentences(text: string): string[] {
  return text
    .split(/[.!?\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Strips trailing unfinished ellipsis placeholders ("Es dauert länger, weil ...")
 * so incomplete template hints never count as mastered connectors.
 */
function stripUnfinishedClauses(text: string): string {
  return text.replace(/(\.{3,}|…)/g, "").trim();
}

function matchesSingleWordConnector(sentenceLower: string, connectorLower: string): boolean {
  const re = new RegExp(`(^|[^a-zäöüß])${escapeRegExp(connectorLower)}([^a-zäöüß]|$)`, "i");
  const match = re.exec(sentenceLower);
  if (!match) return false;

  if (SUBORDINATE_CONJUNCTIONS.has(connectorLower)) {
    const afterStart = match.index + match[0].length;
    const afterText = sentenceLower.slice(afterStart).trim();
    // Require at least one real German word after a subordinate conjunction
    return /[a-zäöüß]{2,}/i.test(afterText);
  }
  return true;
}

function matchesMultiWordConnector(sentenceLower: string, connectorLower: string): boolean {
  if (sentenceLower.includes(connectorLower)) return true;

  const words = connectorLower
    .split(/\s+/)
    .filter((w) => w.length >= 2 && w !== "sich");
  if (words.length < 2) {
    return matchesSingleWordConnector(sentenceLower, words[0] ?? connectorLower);
  }

  const sentenceWords = sentenceLower
    .replace(/[^a-zäöüß\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);

  // Match verb stem + required preposition/particles (e.g. "warten auf" -> "warte auf")
  const matchedCount = words.filter((token) => {
    if (sentenceWords.includes(token)) return true;
    // Allow German infinitive/conjugated stem matching (e.g. warten -> wart-, geben -> geb/gib)
    if (token.length >= 4) {
      const stem =
        token.endsWith("en")
          ? token.slice(0, -2)
          : token.slice(0, Math.max(3, token.length - 2));
      if (stem.length >= 3 && sentenceWords.some((sw) => sw.startsWith(stem))) {
        return true;
      }
    }
    return false;
  }).length;

  return matchedCount === words.length;
}

/**
 * Deterministically detects which scenario target connectors/structures
 * the learner genuinely used in their message (never trusting LLM hallucinations).
 */
export function detectUsedConnectors(
  userText: string,
  targetConnectors: string[]
): string[] {
  if (!userText.trim() || targetConnectors.length === 0) return [];
  const cleanedText = stripUnfinishedClauses(userText);
  if (!cleanedText) return [];

  const sentences = splitSentences(cleanedText).map((s) => s.toLowerCase());
  const used: string[] = [];

  for (const connector of targetConnectors) {
    const norm = connector.trim().toLowerCase();
    if (!norm) continue;
    const isMulti = norm.includes(" ");
    const found = sentences.some((sentence) =>
      isMulti
        ? matchesMultiWordConnector(sentence, norm)
        : matchesSingleWordConnector(sentence, norm)
    );
    if (found) {
      used.push(connector);
    }
  }

  return used;
}
