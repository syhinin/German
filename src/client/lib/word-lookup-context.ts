import { createContext, useContext } from "react";

export interface WordLookupContextValue {
  lookupWord: (word: string, sentence: string) => void;
}

export const WordLookupContext = createContext<WordLookupContextValue>({
  lookupWord: () => {},
});

export function useWordLookup(): WordLookupContextValue {
  return useContext(WordLookupContext);
}
