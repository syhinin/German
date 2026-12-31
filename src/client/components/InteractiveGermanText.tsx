import { useEffect, useMemo } from "react";
import { tokenizeGermanText } from "../../shared/german-tokenize";
import type { InlineGlossItem } from "../../shared/types";
import { useWordLookup } from "../lib/word-lookup-context";

interface InteractiveGermanTextProps {
  text: string;
  gloss?: InlineGlossItem[];
  disabled?: boolean;
  className?: string;
}

/**
 * Renders German text cleanly while making individual words tappable
 * for instant Ukrainian translation and 1-tap Sleep-Sandwich card saving.
 */
export function InteractiveGermanText({
  text,
  gloss,
  disabled = false,
  className = "",
}: InteractiveGermanTextProps) {
  const { lookupWord, prefetchText, registerGloss } = useWordLookup();

  useEffect(() => {
    if (disabled || text.trim().length === 0) return;
    if (gloss && gloss.length > 0) {
      registerGloss(text, gloss);
    } else {
      prefetchText(text);
    }
  }, [text, gloss, disabled, prefetchText, registerGloss]);

  const tokens = useMemo(
    () => (disabled ? [] : tokenizeGermanText(text)),
    [text, disabled]
  );

  if (disabled) {
    return <span className={className}>{text}</span>;
  }

  return (
    <span className={className}>
      {tokens.map((tok, idx) =>
        tok.isWord ? (
          <button
            key={idx}
            type="button"
            data-lookup-word={tok.text}
            onClick={(e) => {
              e.stopPropagation();
              lookupWord(tok.text, tok.sentence);
            }}
            className="inline cursor-pointer rounded px-[1px] text-left font-inherit underline decoration-dotted decoration-transparent underline-offset-2 transition-colors hover:decoration-current focus-visible:outline-none focus-visible:ring-1"
            style={{
              background: "transparent",
              color: "inherit",
            }}
          >
            {tok.text}
          </button>
        ) : (
          <span key={idx}>{tok.text}</span>
        )
      )}
    </span>
  );
}
