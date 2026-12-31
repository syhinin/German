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
  phase: Phase,
  separableHint?: { infinitive: string; prefix: string }
): string {
  const sepLine = separableHint
    ? `\nNOTE: This word is part of the separable verb "${separableHint.infinitive}" (prefix "${separableHint.prefix}-" moves to the end of the clause). Use "${separableHint.infinitive}" as lemma_de and explain briefly in grammar_note_uk.`
    : "";

  return `You are a concise German-to-Ukrainian dictionary assistant for a learner at ${PHASE_META[phase].badge}.

TARGET WORD: "${word}"
SENTENCE CONTEXT: "${sentence}"${sepLine}

TASK:
1. Give the exact Ukrainian translation of "${word}" AS USED IN THIS SENTENCE (never a wrong generic dictionary meaning!). If it is part of a separable verb (e.g. "fangen ... an" -> "anfangen"), translate the FULL verb.
2. Give "lemma_de": base German form with definite article if noun (e.g. "der Vorschlag", "die Entscheidung") or infinitive/preposition pattern if verb (e.g. "warten auf", "anfangen").
3. Give "article_or_pattern": short grammar hint (e.g. "die Entscheidung (f)", "warten auf + Akk", "an|fangen", or "" if simple).
4. If the target word is part of a useful multi-word collocation/chunk/NVV/idiom INSIDE this sentence (e.g. "treffen" inside "eine Entscheidung treffen"), set "chunk_de" to that natural reusable phrase (base form, 2-5 words) and "chunk_translation_uk" to its Ukrainian meaning. Otherwise set both to null.
5. "grammar_note_uk": Add ONE short Ukrainian sentence explaining grammar ONLY when pedagogically meaningful (separable verb bracket, verb+preposition case, Nebensatz verb-final, Konjunktiv I/II, Passiv-Ersatz, Modalpartikel, Genitiv/Dativ preposition). For simple concrete nouns, basic adjectives, or adverbs, MUST be null!
6. Set "register": "standard", "umgangssprache", or "bildungssprache".

Respond strictly with valid JSON only:
{
  "lemma_de": "die Entscheidung",
  "article_or_pattern": "die Entscheidung (f)",
  "translation_uk": "рішення",
  "chunk_de": "eine Entscheidung treffen",
  "chunk_translation_uk": "ухвалити рішення",
  "grammar_note_uk": null,
  "register": "standard"
}`;
}

export function buildBatchDictionaryPrompt(
  items: Array<{ word: string; sentence: string }>,
  phase: Phase
): string {
  const numbered = items
    .map(
      (it, idx) =>
        `${idx + 1}. WORD="${it.word}" | SENTENCE="${it.sentence.slice(0, 260)}"`
    )
    .join("\n");

  return `You are a concise German-to-Ukrainian dictionary assistant for a learner at ${PHASE_META[phase].badge}.
Translate each target word AS USED IN ITS SENTENCE CONTEXT.

WORDS:
${numbered}

RULES:
- For separable verbs (e.g. "anfangen ... an"), return the full infinitive in "lemma_de" and explain the verb bracket briefly in "grammar_note_uk".
- "chunk_de" / "chunk_translation_uk": set ONLY if the word belongs to a reusable collocation/NVV/idiom in that sentence; otherwise null.
- "grammar_note_uk": 1 short Ukrainian sentence ONLY when grammar adds real value (separable verb, case governance, Nebensatz, Konjunktiv, Passiv-Ersatz, Modalpartikel, Genitiv/Dativ prep). For simple words MUST be null!
- Keep "word" EXACTLY as given above.

Respond strictly with valid JSON only:
{
  "items": [
    {
      "word": "example",
      "lemma_de": "das Beispiel",
      "article_or_pattern": "das Beispiel (n)",
      "translation_uk": "приклад",
      "chunk_de": null,
      "chunk_translation_uk": null,
      "grammar_note_uk": null,
      "register": "standard"
    }
  ]
}`;
}
