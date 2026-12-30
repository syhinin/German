import { PHASE_META, type Phase } from "../../shared/types";
import { normalizeLookupWord } from "../../shared/german-tokenize";
import { sha256Hex } from "../middleware/auth";

export const MAX_LOOKUP_CACHE_ROWS = 5000;

export async function buildLookupCacheKey(
  word: string,
  sentence: string
): Promise<string> {
  const normWord = normalizeLookupWord(word);
  const normSentence = sentence.trim().replace(/\s+/g, " ").toLowerCase();
  return sha256Hex(`de-uk|${normWord}|${normSentence}`);
}

export function buildDictionaryLookupPrompt(
  word: string,
  sentence: string,
  phase: Phase
): string {
  return `You are a concise German-to-Ukrainian dictionary assistant for a learner at ${PHASE_META[phase].badge}.

TARGET WORD: "${word}"
SENTENCE CONTEXT: "${sentence}"

TASK:
1. Give the exact Ukrainian translation of "${word}" AS USED IN THIS SENTENCE (never a wrong generic dictionary meaning!).
2. Give "lemma_de": base German form with definite article if noun (e.g. "der Vorschlag", "die Entscheidung") or infinitive/preposition pattern if verb (e.g. "warten auf", "treffen").
3. Give "article_or_pattern": short grammar hint (e.g. "die Entscheidung (f)", "warten auf + Akk", or "" if simple).
4. If the target word is part of a useful multi-word collocation/chunk/NVV/idiom INSIDE this sentence (e.g. "treffen" inside "eine Entscheidung treffen"), set "chunk_de" to that natural reusable phrase (base form, 2-5 words) and "chunk_translation_uk" to its Ukrainian meaning. Otherwise set both to null.
5. Set "register": "standard", "umgangssprache", or "bildungssprache".

Respond strictly with valid JSON only:
{
  "lemma_de": "die Entscheidung",
  "article_or_pattern": "die Entscheidung (f)",
  "translation_uk": "рішення",
  "chunk_de": "eine Entscheidung treffen",
  "chunk_translation_uk": "ухвалити рішення",
  "register": "standard"
}`;
}
