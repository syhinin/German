import { createContext, useContext } from "react";

export interface WordLookupContextValue {
  lookupWord: (word: string, sentence: string) => void;
  prefetchText: (text: string) => void;
}

export const WordLookupContext = createContext<WordLookupContextValue>({
  lookupWord: () => {},
  prefetchText: () => {},
});

export function useWordLookup(): WordLookupContextValue {
  return useContext(WordLookupContext);
}
