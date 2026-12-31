import { createContext, useContext } from "react";
import type { InlineGlossItem } from "../../shared/types";

export interface WordLookupContextValue {
  lookupWord: (word: string, sentence: string) => void;
  prefetchText: (text: string) => void;
  registerGloss: (text: string, gloss?: InlineGlossItem[]) => void;
}

export const WordLookupContext = createContext<WordLookupContextValue>({
  lookupWord: () => {},
  prefetchText: () => {},
  registerGloss: () => {},
});

export function useWordLookup(): WordLookupContextValue {
  return useContext(WordLookupContext);
}
