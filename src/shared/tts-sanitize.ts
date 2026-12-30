/**
 * Removes grammatical annotations (cases, genders, placeholders, ellipses)
 * so German TTS voices speak natural phrases instead of "plus A Ka Ka".
 */
export function sanitizeTextForTts(text: string): string {
  const original = text.trim();
  if (!original) return "";

  let cleaned = original;

  // 1) Remove parenthetical grammatical annotations:
  //    e.g. (+ Akk), (+ Dat), (+ Akk / Dat), (Akk.), (Dativ), (m), (f), (n), (Pl.), (jdn./etw.), (sich)
  cleaned = cleaned.replace(
    /\s*\(\s*(?:\+\s*)?(?:(?:akk(?:usativ)?|dat(?:iv)?|gen(?:itiv)?|nom(?:inativ)?|inf(?:initiv)?|jdn|jdm|etw|sich|m|f|n|pl|sg)\.?)(?:\s*[/,]\s*(?:\+\s*)?(?:(?:akk(?:usativ)?|dat(?:iv)?|gen(?:itiv)?|nom(?:inativ)?|inf(?:initiv)?|jdn|jdm|etw|sich|m|f|n|pl|sg)\.?))*\s*\)/gi,
    ""
  );

  // 2) Remove bracketed grammatical case tags: [Akk], [Dat], [Gen], [Nom]
  cleaned = cleaned.replace(
    /\s*\[\s*(?:\+\s*)?(?:akk(?:usativ)?|dat(?:iv)?|gen(?:itiv)?|nom(?:inativ)?|inf(?:initiv)?)\.?\s*\]/gi,
    ""
  );

  // 3) Remove inline/trailing "+ Akk", "+ Dat", "+ Gen", "+ Nom", "+ Inf."
  cleaned = cleaned.replace(
    /(?:,\s*|\s+)\+\s*(?:akk(?:usativ)?|dat(?:iv)?|gen(?:itiv)?|nom(?:inativ)?|inf(?:initiv)?)\b\.?/gi,
    ""
  );

  // 4) Replace spaced slashes ("auf / über") with a short pause comma
  //    while leaving compact numeric/ratio tokens like "4/3/2" untouched.
  cleaned = cleaned.replace(/\s+\/\s+/g, ", ");

  // 5) Strip ellipsis symbols so TTS does not read out punctuation
  cleaned = cleaned.replace(/\.{3,}|…/g, "");

  // 6) Normalize whitespace and stray punctuation spacing
  cleaned = cleaned
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/\(\s*\)/g, "")
    .replace(/\[\s*\]/g, "")
    .replace(/\s{2,}/g, " ")
    .replace(/^[,\s]+|[,\s]+$/g, "")
    .trim();

  return cleaned || original;
}

/**
 * Formats text specifically for neural TTS synthesis: strips grammatical tags
 * and adds a terminal period to bare phrases so voices finish with a natural cadence
 * instead of clipping short trailing words like "auf" or "ob".
 */
export function formatTextForTtsSpeech(text: string): string {
  const cleaned = sanitizeTextForTts(text);
  if (!cleaned) return "";
  if (/[.!?]$/.test(cleaned)) return cleaned;
  return `${cleaned}.`;
}
