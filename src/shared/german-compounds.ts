import { normalizeLookupWord } from "./german-tokenize";
import type { LexiconEntry } from "./types";

export interface CompoundLookupMatch {
  lemma_de: string;
  article_or_pattern: string;
  translation_uk: string;
  chunk_de: string | null;
  chunk_translation_uk: string | null;
  grammar_note_uk: string;
  register: "standard" | "umgangssprache" | "bildungssprache";
  parts: [string, string];
}

const FUGENLAUTE = ["", "s", "es", "n", "en", "e", "er"] as const;

function extractNounArticle(entry: LexiconEntry): {
  article: "der" | "die" | "das";
  gender: "m" | "f" | "n";
  headLabel: string;
} | null {
  const lemma = entry.lemma_de.trim();
  const match = lemma.match(/^(der|die|das)\s+/i);
  if (match) {
    // Avoid treating Plural-only entries as singular head nouns
    if (/\(Pl\)/i.test(entry.article_or_pattern) || /\(Pl\)/i.test(lemma)) {
      return null;
    }
    const article = match[1].toLowerCase() as "der" | "die" | "das";
    const gender = article === "der" ? "m" : article === "die" ? "f" : "n";
    return { article, gender, headLabel: lemma };
  }

  // Fallback for dual adverb/noun entries like morgen -> "прислівник / der Morgen (m)"
  const patternMatch = entry.article_or_pattern.match(
    /(der|die|das)\s+([A-ZÄÖÜ][A-Za-zÄÖÜäöüß]+)\s*\(([mfn])\)/
  );
  if (patternMatch) {
    const article = patternMatch[1].toLowerCase() as "der" | "die" | "das";
    const gender = patternMatch[3] as "m" | "f" | "n";
    return { article, gender, headLabel: `${article} ${patternMatch[2]}` };
  }

  return null;
}

function getFromMap(
  key: string,
  map: Map<string, LexiconEntry> | Record<string, LexiconEntry>
): LexiconEntry | undefined {
  return map instanceof Map ? map.get(key) : map[key];
}

function lookupLeftPart(
  left: string,
  map: Map<string, LexiconEntry> | Record<string, LexiconEntry>
): LexiconEntry | null {
  const exact = getFromMap(left, map);
  if (exact) return exact;
  // Handle elided trailing -e/-en in stems (e.g. Arbeit + s + weg -> Arbeit, Kaffeepause)
  const withE = getFromMap(`${left}e`, map);
  if (withE) return withE;
  const withEn = getFromMap(`${left}en`, map);
  if (withEn) return withEn;
  return null;
}

function capitalizeWord(raw: string): string {
  const cleaned = raw.trim().replace(/^[^A-Za-zÄÖÜäöüß]+|[^A-Za-zÄÖÜäöüß]+$/g, "");
  if (!cleaned) return "";
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

/**
 * Deterministic German compound noun (Kompositum) splitter.
 * Gives instant 0ms translation, accurate right-head grammatical gender,
 * and a concise explanation when a compound noun isn't directly in the lexicon.
 */
export function decomposeGermanCompound(
  rawWord: string,
  map: Map<string, LexiconEntry> | Record<string, LexiconEntry>
): CompoundLookupMatch | null {
  const wordNorm = normalizeLookupWord(rawWord);
  if (!wordNorm || wordNorm.length < 7) return null;
  if (!/^[a-zäöüß]+$/.test(wordNorm)) return null;

  // Prefer the longest valid right head noun (iterating splitIndex upward = right side longest first)
  let best: {
    leftEntry: LexiconEntry;
    headEntry: LexiconEntry;
    article: "der" | "die" | "das";
    gender: "m" | "f" | "n";
    headLabel: string;
    headLen: number;
  } | null = null;

  for (let split = 3; split <= wordNorm.length - 3; split++) {
    const leftRaw = wordNorm.slice(0, split);
    const rightPart = wordNorm.slice(split);

    for (const fuge of FUGENLAUTE) {
      let leftCandidate = leftRaw;
      if (fuge.length > 0) {
        if (!leftRaw.endsWith(fuge)) continue;
        leftCandidate = leftRaw.slice(0, -fuge.length);
      }
      if (leftCandidate.length < 3 || rightPart.length < 3) continue;

      const headEntry = getFromMap(rightPart, map);
      if (!headEntry) continue;
      const articleInfo = extractNounArticle(headEntry);
      if (!articleInfo) continue;

      const leftEntry = lookupLeftPart(leftCandidate, map);
      if (!leftEntry) continue;

      if (!best || rightPart.length > best.headLen) {
        best = {
          leftEntry,
          headEntry,
          article: articleInfo.article,
          gender: articleInfo.gender,
          headLabel: articleInfo.headLabel,
          headLen: rightPart.length,
        };
      }
    }
  }

  if (!best) return null;

  const displayWord = capitalizeWord(rawWord);
  const leftShort = best.leftEntry.translation_uk.split("/")[0].trim();
  const headShort = best.headEntry.translation_uk.split("/")[0].trim();

  return {
    lemma_de: `${best.article} ${displayWord}`,
    article_or_pattern: `${best.article} ${displayWord} (${best.gender})`,
    translation_uk: `${leftShort} + ${headShort}`,
    chunk_de: null,
    chunk_translation_uk: null,
    grammar_note_uk: `Складний іменник (Kompositum): ${best.leftEntry.lemma_de} + ${best.headLabel}. Рід завжди визначає останнє слово (${best.article}).`,
    register:
      best.headEntry.register === "bildungssprache" ||
      best.leftEntry.register === "bildungssprache"
        ? "bildungssprache"
        : "standard",
    parts: [best.leftEntry.lemma_de, best.headLabel],
  };
}
