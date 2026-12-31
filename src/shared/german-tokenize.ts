export interface GermanToken {
  text: string;
  isWord: boolean;
  sentence: string;
}

const WORD_CHAR_RE = /[A-Za-zÄÖÜäöüßéèêàâÉÈÊÀÂ-]/;
const VALID_WORD_RE = /[A-Za-zÄÖÜäöüßéèêàâÉÈÊÀÂ]/g;

export function normalizeLookupWord(raw: string): string {
  return raw
    .trim()
    .replace(
      /^[^A-Za-zÄÖÜäöüßéèêàâÉÈÊÀÂ]+|[^A-Za-zÄÖÜäöüßéèêàâÉÈÊÀÂ]+$/g,
      ""
    )
    .toLowerCase();
}

function splitSentenceBounds(text: string): Array<{ start: number; end: number; sentence: string }> {
  const bounds: Array<{ start: number; end: number; sentence: string }> = [];
  let start = 0;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const isEnd = ch === "." || ch === "!" || ch === "?" || ch === "\n";
    if (isEnd) {
      // Avoid splitting abbreviations like "z.B." when no whitespace follows
      const next = text[i + 1];
      if (ch === "." && next !== undefined && !/\s/.test(next)) {
        continue;
      }
      const end = i + 1;
      const sentence = text.slice(start, end).trim() || text.trim();
      bounds.push({ start, end, sentence });
      start = end;
    }
  }

  if (start < text.length) {
    const sentence = text.slice(start).trim() || text.trim();
    bounds.push({ start, end: text.length, sentence });
  }

  return bounds;
}

/**
 * Losslessly splits German text into clickable word tokens and literal separators.
 * Guarantees: tokens.map(t => t.text).join("") === text
 */
export function tokenizeGermanText(text: string): GermanToken[] {
  if (!text) return [];

  const bounds = splitSentenceBounds(text);
  const findSentence = (idx: number): string => {
    for (const b of bounds) {
      if (idx >= b.start && idx < b.end) return b.sentence;
    }
    return text.trim();
  };

  const tokens: GermanToken[] = [];
  let i = 0;

  while (i < text.length) {
    if (WORD_CHAR_RE.test(text[i])) {
      const start = i;
      while (i < text.length && WORD_CHAR_RE.test(text[i])) i++;
      const segment = text.slice(start, i);
      const letterMatches = segment.match(VALID_WORD_RE);
      // Only treat segments with >=2 German letters and not pure dashes as tappable words
      const trimmedClean = segment.replace(/^-+|-+$/g, "");
      const isWord = Boolean(letterMatches && letterMatches.length >= 2 && trimmedClean.length >= 2);
      tokens.push({
        text: segment,
        isWord,
        sentence: findSentence(start),
      });
    } else {
      const start = i;
      while (i < text.length && !WORD_CHAR_RE.test(text[i])) i++;
      tokens.push({
        text: text.slice(start, i),
        isWord: false,
        sentence: "",
      });
    }
  }

  return tokens;
}
