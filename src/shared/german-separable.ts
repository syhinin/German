import { normalizeLookupWord } from "./german-tokenize";
import type { LexiconEntry } from "./types";

export interface SeparableVerbSpec {
  prefix: string;
  infinitive: string;
  /** Conjugated / irregular / umlaut base stems without prefix */
  stems: string[];
  translation_uk: string;
  article_or_pattern?: string;
  register?: "standard" | "umgangssprache" | "bildungssprache";
  /** Optional contextual chunk rule inside the same sentence */
  chunk?: {
    triggerTokens?: string[];
    chunk_de: string;
    chunk_translation_uk: string;
    extra_note_uk?: string;
  };
}

export interface SeparableVerbMatch {
  infinitive: string;
  prefix: string;
  translation_uk: string;
  article_or_pattern: string;
  chunk_de: string | null;
  chunk_translation_uk: string | null;
  grammar_note_uk: string;
  register: "standard" | "umgangssprache" | "bildungssprache";
  /** Present for split main-clause verb brackets, e.g. ["fangen", "an"] */
  splitParts: [string, string] | null;
  isFused: boolean;
}

const VALID_VERB_SUFFIX_RE = /^(e|st|t|en|n|te|test|ten|tet|est|et|)?$/;

function buildSplitNote(
  infinitive: string,
  prefix: string,
  verbToken: string,
  extra?: string
): string {
  const base = `«${infinitive}» — дієслово з відокремлюваним префіксом «${prefix}-». У головному реченні основа («${verbToken}») стоїть на 2-й позиції, а частка «${prefix}» переноситься в кінець клаузи (дієслівна рамка).`;
  return extra ? `${base} ${extra}` : base;
}

function buildFusedNote(
  infinitive: string,
  prefix: string,
  formKind: "infinitive" | "zu" | "partizip",
  extra?: string
): string {
  let base: string;
  if (formKind === "zu") {
    base = `«${infinitive}» — відокремлюване дієслово: у формі з «zu» частка «zu» ставиться між префіксом «${prefix}-» та основою.`;
  } else if (formKind === "partizip") {
    base = `«${infinitive}» — відокремлюване дієслово: у Partizip II префікс «ge-» ставиться між «${prefix}-» та основою.`;
  } else {
    base = `«${infinitive}» — дієслово з відокремлюваним префіксом «${prefix}-». У головному реченні (без модального дієслова) «${prefix}» відділяється і йде в кінець клаузи.`;
  }
  return extra ? `${base} ${extra}` : base;
}

export const SEPARABLE_VERB_SPECS: SeparableVerbSpec[] = [
  // Core A2-B1 verbs
  { prefix: "an", infinitive: "anfangen", stems: ["fang", "fäng", "fing"], translation_uk: "починати(ся)", article_or_pattern: "an|fangen (fängt an, hat angefangen)" },
  {
    prefix: "an",
    infinitive: "ankommen",
    stems: ["komm", "kam"],
    translation_uk: "прибувати / залежати від чогось",
    article_or_pattern: "an|kommen (auf + Akk)",
    chunk: {
      triggerTokens: ["darauf", "drauf", "es"],
      chunk_de: "auf etwas ankommen",
      chunk_translation_uk: "залежати від чогось",
      extra_note_uk: "У значенні «залежати» вживається з «darauf / auf + Akk».",
    },
  },
  { prefix: "ab", infinitive: "abholen", stems: ["hol"], translation_uk: "забирати / зустрічати (когось/щось)", article_or_pattern: "ab|holen (+ Akk)" },
  { prefix: "auf", infinitive: "aufstehen", stems: ["steh", "stand"], translation_uk: "вставати / підводитися", article_or_pattern: "auf|stehen (ist aufgestanden)" },
  { prefix: "ein", infinitive: "einkaufen", stems: ["kauf"], translation_uk: "робити покупки", article_or_pattern: "ein|kaufen" },
  { prefix: "mit", infinitive: "mitkommen", stems: ["komm", "kam"], translation_uk: "йти / їхати разом із кимось", article_or_pattern: "mit|kommen" },
  { prefix: "um", infinitive: "umtauschen", stems: ["tausch"], translation_uk: "обмінювати (товар/страву)", article_or_pattern: "um|tauschen (+ Akk)" },
  { prefix: "vor", infinitive: "vorbereiten", stems: ["bereit"], translation_uk: "готувати(ся) заздалегідь", article_or_pattern: "vor|bereiten (auf + Akk)" },
  { prefix: "vor", infinitive: "vorschlagen", stems: ["schlag", "schläg", "schlug"], translation_uk: "пропонувати", article_or_pattern: "vor|schlagen (schlägt vor)" },
  { prefix: "zurück", infinitive: "zurückrufen", stems: ["ruf", "rief"], translation_uk: "передзвонювати", article_or_pattern: "zurück|rufen (+ Akk)" },
  { prefix: "statt", infinitive: "stattfinden", stems: ["find", "fand"], translation_uk: "відбуватися / проходити", article_or_pattern: "statt|finden (hat stattgefunden)" },
  {
    prefix: "ab",
    infinitive: "abhängen",
    stems: ["häng", "hing"],
    translation_uk: "залежати від чогось",
    article_or_pattern: "ab|hängen von (+ Dat)",
    chunk: {
      triggerTokens: ["davon", "von"],
      chunk_de: "abhängen von (+ Dat)",
      chunk_translation_uk: "залежати від чогось",
    },
  },
  {
    prefix: "ein",
    infinitive: "einwenden",
    stems: ["wend", "wand"],
    translation_uk: "заперечувати / наводити контраргумент",
    article_or_pattern: "ein|wenden",
    register: "bildungssprache",
  },
  { prefix: "auf", infinitive: "aufhören", stems: ["hör"], translation_uk: "переставати / завершувати", article_or_pattern: "auf|hören (mit + Dat)" },
  { prefix: "an", infinitive: "anrufen", stems: ["ruf", "rief"], translation_uk: "телефонувати", article_or_pattern: "an|rufen (+ Akk)" },
  { prefix: "ein", infinitive: "einladen", stems: ["lad", "läd", "lud"], translation_uk: "запрошувати", article_or_pattern: "ein|laden (lädt ein, zu + Dat)" },
  { prefix: "aus", infinitive: "aussehen", stems: ["seh", "sieh", "sah"], translation_uk: "виглядати", article_or_pattern: "aus|sehen (sieht aus)" },
  { prefix: "fern", infinitive: "fernsehen", stems: ["seh", "sieh", "sah"], translation_uk: "дивитися телевізор", article_or_pattern: "fern|sehen (sieht fern)" },
  { prefix: "zu", infinitive: "zuhören", stems: ["hör"], translation_uk: "уважно слухати", article_or_pattern: "zu|hören (+ Dat)" },
  { prefix: "mit", infinitive: "mitmachen", stems: ["mach"], translation_uk: "брати участь / приєднуватися", article_or_pattern: "mit|machen (bei + Dat)" },
  { prefix: "auf", infinitive: "aufmachen", stems: ["mach"], translation_uk: "відчиняти / відкривати", article_or_pattern: "auf|machen (+ Akk)" },
  { prefix: "zu", infinitive: "zumachen", stems: ["mach"], translation_uk: "зачиняти / закривати", article_or_pattern: "zu|machen (+ Akk)" },
  { prefix: "an", infinitive: "anmachen", stems: ["mach"], translation_uk: "вмикати", article_or_pattern: "an|machen (+ Akk)" },
  { prefix: "aus", infinitive: "ausmachen", stems: ["mach"], translation_uk: "вимикати / домовлятися / мати значення", article_or_pattern: "aus|machen" },
  { prefix: "vor", infinitive: "vorstellen", stems: ["stell"], translation_uk: "представляти / уявляти (собі)", article_or_pattern: "vor|stellen (sich Dat)" },
  { prefix: "fest", infinitive: "feststellen", stems: ["stell"], translation_uk: "констатувати / встановлювати", article_or_pattern: "fest|stellen" },
  { prefix: "ein", infinitive: "einstellen", stems: ["stell"], translation_uk: "налаштовувати / наймати / припиняти", article_or_pattern: "ein|stellen" },
  { prefix: "um", infinitive: "umstellen", stems: ["stell"], translation_uk: "переводити / перебудовувати", article_or_pattern: "um|stellen (auf + Akk)" },
  { prefix: "um", infinitive: "umsetzen", stems: ["setz"], translation_uk: "втілювати / реалізовувати", article_or_pattern: "um|setzen (+ Akk)" },
  { prefix: "ein", infinitive: "einsetzen", stems: ["setz"], translation_uk: "застосовувати / заступатися", article_or_pattern: "ein|setzen (für + Akk)" },
  { prefix: "durch", infinitive: "durchsetzen", stems: ["setz"], translation_uk: "просувати / домагатися впровадження", article_or_pattern: "durch|setzen" },
  { prefix: "fort", infinitive: "fortsetzen", stems: ["setz"], translation_uk: "продовжувати", article_or_pattern: "fort|setzen (+ Akk)" },
  {
    prefix: "teil",
    infinitive: "teilnehmen",
    stems: ["nehm", "nimm", "nahm"],
    translation_uk: "брати участь",
    article_or_pattern: "teil|nehmen an (+ Dat)",
    chunk: {
      triggerTokens: ["daran", "an", "am"],
      chunk_de: "teilnehmen an (+ Dat)",
      chunk_translation_uk: "брати участь у чомусь",
    },
  },
  { prefix: "an", infinitive: "annehmen", stems: ["nehm", "nimm", "nahm"], translation_uk: "приймати / припускати", article_or_pattern: "an|nehmen (nimmt an)" },
  { prefix: "ab", infinitive: "abnehmen", stems: ["nehm", "nimm", "nahm"], translation_uk: "зменшуватися / знімати / худнути", article_or_pattern: "ab|nehmen (nimmt ab)" },
  { prefix: "mit", infinitive: "mitnehmen", stems: ["nehm", "nimm", "nahm"], translation_uk: "брати із собою", article_or_pattern: "mit|nehmen (nimmt mit)" },
  { prefix: "auf", infinitive: "aufnehmen", stems: ["nehm", "nimm", "nahm"], translation_uk: "записувати / приймати / починати", article_or_pattern: "auf|nehmen (nimmt auf)" },
  { prefix: "zu", infinitive: "zunehmen", stems: ["nehm", "nimm", "nahm"], translation_uk: "зростати / набирати вагу", article_or_pattern: "zu|nehmen (nimmt zu)" },
  { prefix: "vor", infinitive: "vornehmen", stems: ["nehm", "nimm", "nahm"], translation_uk: "запланувати / здійснити", article_or_pattern: "sich (Dat) etwas vor|nehmen" },
  { prefix: "aus", infinitive: "ausgehen", stems: ["geh", "ging"], translation_uk: "виходити / виходити з (припущення)", article_or_pattern: "aus|gehen (von + Dat)" },
  {
    prefix: "ein",
    infinitive: "eingehen",
    stems: ["geh", "ging"],
    translation_uk: "торкатися / реагувати на щось / надходити",
    article_or_pattern: "ein|gehen auf (+ Akk)",
    chunk: {
      triggerTokens: ["darauf", "auf"],
      chunk_de: "eingehen auf (+ Akk)",
      chunk_translation_uk: "реагувати / детальніше зупинятися на чомусь",
    },
  },
  { prefix: "los", infinitive: "losgehen", stems: ["geh", "ging"], translation_uk: "починатися / вирушати", article_or_pattern: "los|gehen" },
  { prefix: "mit", infinitive: "mitgehen", stems: ["geh", "ging"], translation_uk: "йти разом", article_or_pattern: "mit|gehen" },
  { prefix: "um", infinitive: "umgehen", stems: ["geh", "ging"], translation_uk: "обходитися / поводитися з", article_or_pattern: "um|gehen mit (+ Dat)" },
  { prefix: "weiter", infinitive: "weitergehen", stems: ["geh", "ging"], translation_uk: "продовжуватися / йти далі", article_or_pattern: "weiter|gehen" },
  { prefix: "zurück", infinitive: "zurückgehen", stems: ["geh", "ging"], translation_uk: "повертатися / знижуватися", article_or_pattern: "zurück|gehen" },
  { prefix: "ab", infinitive: "abfahren", stems: ["fahr", "fähr", "fuhr"], translation_uk: "відправлятися / від’їжджати", article_or_pattern: "ab|fahren (fährt ab)" },
  { prefix: "los", infinitive: "losfahren", stems: ["fahr", "fähr", "fuhr"], translation_uk: "вирушати (транспортом)", article_or_pattern: "los|fahren" },
  { prefix: "mit", infinitive: "mitfahren", stems: ["fahr", "fähr", "fuhr"], translation_uk: "їхати разом", article_or_pattern: "mit|fahren" },
  { prefix: "ein", infinitive: "einsteigen", stems: ["steig", "stieg"], translation_uk: "сідати (в транспорт)", article_or_pattern: "ein|steigen (in + Akk)" },
  { prefix: "aus", infinitive: "aussteigen", stems: ["steig", "stieg"], translation_uk: "виходити (з транспорту)", article_or_pattern: "aus|steigen (aus + Dat)" },
  { prefix: "um", infinitive: "umsteigen", stems: ["steig", "stieg"], translation_uk: "робити пересадку", article_or_pattern: "um|steigen (in + Akk)" },
  { prefix: "nach", infinitive: "nachdenken", stems: ["denk", "dach"], translation_uk: "роздумувати / міркувати", article_or_pattern: "nach|denken über (+ Akk)" },
  { prefix: "um", infinitive: "umziehen", stems: ["zieh", "zog"], translation_uk: "переїжджати / переодягатися", article_or_pattern: "um|ziehen" },
  { prefix: "an", infinitive: "anziehen", stems: ["zieh", "zog"], translation_uk: "одягати / приваблювати", article_or_pattern: "an|ziehen" },
  { prefix: "aus", infinitive: "ausziehen", stems: ["zieh", "zog"], translation_uk: "знімати (одяг) / виїжджати", article_or_pattern: "aus|ziehen" },
  { prefix: "ein", infinitive: "einziehen", stems: ["zieh", "zog"], translation_uk: "в’їжджати (в житло)", article_or_pattern: "ein|ziehen" },
  { prefix: "vor", infinitive: "vorziehen", stems: ["zieh", "zog"], translation_uk: "віддавати перевагу", article_or_pattern: "vor|ziehen (+ Akk)" },
  { prefix: "ab", infinitive: "abschließen", stems: ["schließ", "schloss"], translation_uk: "завершувати / замикати / укладати (договір)", article_or_pattern: "ab|schließen (+ Akk)" },
  { prefix: "an", infinitive: "anschließen", stems: ["schließ", "schloss"], translation_uk: "підключати / приєднуватися", article_or_pattern: "an|schließen (an + Akk)" },
  { prefix: "aus", infinitive: "ausschließen", stems: ["schließ", "schloss"], translation_uk: "виключати", article_or_pattern: "aus|schließen (+ Akk)" },
  { prefix: "ab", infinitive: "abbauen", stems: ["bau"], translation_uk: "скорочувати / розбирати", article_or_pattern: "ab|bauen (+ Akk)" },
  { prefix: "auf", infinitive: "aufbauen", stems: ["bau"], translation_uk: "будувати / створювати", article_or_pattern: "auf|bauen (+ Akk)" },
  { prefix: "aus", infinitive: "ausbauen", stems: ["bau"], translation_uk: "розширювати / розбудовувати", article_or_pattern: "aus|bauen (+ Akk)" },
  {
    prefix: "bei",
    infinitive: "beitragen",
    stems: ["trag", "träg", "trug"],
    translation_uk: "сприяти / робити внесок",
    article_or_pattern: "bei|tragen zu (+ Dat)",
    chunk: {
      triggerTokens: ["dazu", "zu", "zum", "zur"],
      chunk_de: "beitragen zu (+ Dat)",
      chunk_translation_uk: "сприяти / робити внесок у щось",
    },
  },
  { prefix: "vor", infinitive: "vortragen", stems: ["trag", "träg", "trug"], translation_uk: "виступати з доповіддю / викладати", article_or_pattern: "vor|tragen" },
  { prefix: "an", infinitive: "ansprechen", stems: ["sprech", "sprich", "sprach"], translation_uk: "підіймати (тему) / звертатися", article_or_pattern: "an|sprechen (spricht an)" },
  { prefix: "ab", infinitive: "absprechen", stems: ["sprech", "sprich", "sprach"], translation_uk: "узгоджувати (попередньо)", article_or_pattern: "ab|sprechen (mit + Dat)" },
  { prefix: "aus", infinitive: "aussprechen", stems: ["sprech", "sprich", "sprach"], translation_uk: "вимовляти / висловлювати", article_or_pattern: "aus|sprechen" },
  {
    prefix: "zu",
    infinitive: "zustimmen",
    stems: ["stimm"],
    translation_uk: "погоджуватися",
    article_or_pattern: "zu|stimmen (+ Dat)",
  },
  { prefix: "ab", infinitive: "abstimmen", stems: ["stimm"], translation_uk: "узгоджувати / голосувати", article_or_pattern: "ab|stimmen" },
  { prefix: "auf", infinitive: "aufräumen", stems: ["räum"], translation_uk: "прибирати", article_or_pattern: "auf|räumen" },
  { prefix: "aus", infinitive: "ausfüllen", stems: ["füll"], translation_uk: "заповнювати (формуляр/анкету)", article_or_pattern: "aus|füllen (+ Akk)" },
  { prefix: "an", infinitive: "anschauen", stems: ["schau"], translation_uk: "дивитися / переглядати", article_or_pattern: "an|schauen (+ Akk)" },
  { prefix: "ab", infinitive: "absagen", stems: ["sag"], translation_uk: "скасовувати / відмовляти", article_or_pattern: "ab|sagen (+ Akk/Dat)" },
  { prefix: "zu", infinitive: "zusagen", stems: ["sag"], translation_uk: "погоджуватися / підтверджувати участь", article_or_pattern: "zu|sagen" },
  { prefix: "auf", infinitive: "aufpassen", stems: ["pass"], translation_uk: "бути уважним / пильнувати", article_or_pattern: "auf|passen (auf + Akk)" },
  { prefix: "auf", infinitive: "aufschreiben", stems: ["schreib", "schrieb"], translation_uk: "записувати", article_or_pattern: "auf|schreiben (+ Akk)" },
  { prefix: "vor", infinitive: "vorlesen", stems: ["les", "lies", "las"], translation_uk: "читати вголос", article_or_pattern: "vor|lesen (liest vor)" },
  { prefix: "auf", infinitive: "aufwachen", stems: ["wach"], translation_uk: "прокидатися", article_or_pattern: "auf|wachen" },
  { prefix: "ein", infinitive: "einschlafen", stems: ["schlaf", "schläf", "schlief"], translation_uk: "засинати", article_or_pattern: "ein|schlafen (schläft ein)" },
  { prefix: "zusammen", infinitive: "zusammenarbeiten", stems: ["arbeit"], translation_uk: "співпрацювати", article_or_pattern: "zusammen|arbeiten (mit + Dat)" },
  { prefix: "zurück", infinitive: "zurückkommen", stems: ["komm", "kam"], translation_uk: "повертатися", article_or_pattern: "zurück|kommen" },
  { prefix: "vorbei", infinitive: "vorbeikommen", stems: ["komm", "kam"], translation_uk: "заходити / забігати", article_or_pattern: "vorbei|kommen" },
  { prefix: "vor", infinitive: "vorkommen", stems: ["komm", "kam"], translation_uk: "траплятися / здаватися", article_or_pattern: "vor|kommen" },
  { prefix: "hin", infinitive: "hinbekommen", stems: ["bekomm", "bekam"], translation_uk: "впоратися / вдатися зробити", article_or_pattern: "hin|bekommen (+ Akk)", register: "umgangssprache" },
  { prefix: "vor", infinitive: "vorhaben", stems: ["hab", "ha", "hat"], translation_uk: "планувати / мати намір", article_or_pattern: "vor|haben (hat vor)" },
  { prefix: "auf", infinitive: "auftreten", stems: ["tret", "tritt", "trat"], translation_uk: "виникати / виступати", article_or_pattern: "auf|treten (tritt auf)" },
  { prefix: "ein", infinitive: "eintreten", stems: ["tret", "tritt", "trat"], translation_uk: "наставати / вступати", article_or_pattern: "ein|treten (tritt ein)" },
  {
    prefix: "hin",
    infinitive: "hinweisen",
    stems: ["weis", "wies"],
    translation_uk: "вказувати / звертати увагу на",
    article_or_pattern: "hin|weisen auf (+ Akk)",
    chunk: {
      triggerTokens: ["darauf", "auf"],
      chunk_de: "hinweisen auf (+ Akk)",
      chunk_translation_uk: "вказувати на щось",
    },
  },
  { prefix: "nach", infinitive: "nachweisen", stems: ["weis", "wies"], translation_uk: "доводити / підтверджувати документально", article_or_pattern: "nach|weisen (+ Akk)" },
  { prefix: "durch", infinitive: "durchführen", stems: ["führ"], translation_uk: "проводити / виконувати", article_or_pattern: "durch|führen (+ Akk)" },
  { prefix: "ein", infinitive: "einführen", stems: ["führ"], translation_uk: "впроваджувати / вводити", article_or_pattern: "ein|führen (+ Akk)" },
  { prefix: "aus", infinitive: "ausführen", stems: ["führ"], translation_uk: "виконувати / детально пояснювати", article_or_pattern: "aus|führen (+ Akk)" },
  { prefix: "aus", infinitive: "ausdrücken", stems: ["drück"], translation_uk: "висловлювати / виражати", article_or_pattern: "aus|drücken" },
  { prefix: "aus", infinitive: "ausbremsen", stems: ["brems"], translation_uk: "гальмувати / сповільнювати", article_or_pattern: "aus|bremsen (+ Akk)" },
  { prefix: "auf", infinitive: "aufheben", stems: ["heb", "hob"], translation_uk: "скасовувати / піднімати / зберігати", article_or_pattern: "auf|heben (+ Akk)" },
  { prefix: "hervor", infinitive: "hervorheben", stems: ["heb", "hob"], translation_uk: "підкреслювати / виділяти", article_or_pattern: "hervor|heben (+ Akk)", register: "bildungssprache" },
  { prefix: "ab", infinitive: "ablehnen", stems: ["lehn"], translation_uk: "відхиляти / відмовлятися", article_or_pattern: "ab|lehnen (+ Akk)" },
  { prefix: "aus", infinitive: "auslösen", stems: ["lös"], translation_uk: "викликати / запускати (реакцію)", article_or_pattern: "aus|lösen (+ Akk)" },
  { prefix: "auf", infinitive: "aufgreifen", stems: ["greif", "griff"], translation_uk: "підхоплювати (ідею/тему)", article_or_pattern: "auf|greifen (+ Akk)" },
  { prefix: "ein", infinitive: "eingreifen", stems: ["greif", "griff"], translation_uk: "втручатися", article_or_pattern: "ein|greifen" },
  { prefix: "zusammen", infinitive: "zusammenfassen", stems: ["fass"], translation_uk: "підсумовувати / узагальнювати", article_or_pattern: "zusammen|fassen (+ Akk)" },
  { prefix: "ein", infinitive: "einschalten", stems: ["schalt"], translation_uk: "вмикати", article_or_pattern: "ein|schalten (+ Akk)" },
  { prefix: "aus", infinitive: "ausschalten", stems: ["schalt"], translation_uk: "вимикати", article_or_pattern: "aus|schalten (+ Akk)" },
  { prefix: "an", infinitive: "anmelden", stems: ["meld"], translation_uk: "реєструвати(ся)", article_or_pattern: "an|melden (sich)" },
  { prefix: "ab", infinitive: "abmelden", stems: ["meld"], translation_uk: "зніматися з реєстрації / відписуватися", article_or_pattern: "ab|melden (sich)" },
  { prefix: "ein", infinitive: "einsparen", stems: ["spar"], translation_uk: "заощаджувати", article_or_pattern: "ein|sparen (+ Akk)" },
  { prefix: "aus", infinitive: "austauschen", stems: ["tausch"], translation_uk: "обмінюватися (думками/ідеями)", article_or_pattern: "aus|tauschen (+ Akk)" },
  { prefix: "auf", infinitive: "aufhalten", stems: ["halt", "hält", "hielt"], translation_uk: "зупиняти / затримувати", article_or_pattern: "auf|halten (hält auf)" },
  { prefix: "ein", infinitive: "einhalten", stems: ["halt", "hält", "hielt"], translation_uk: "дотримуватися (терміну/правила)", article_or_pattern: "ein|halten (+ Akk)" },
  { prefix: "fest", infinitive: "festhalten", stems: ["halt", "hält", "hielt"], translation_uk: "фіксувати / триматися за", article_or_pattern: "fest|halten (an + Dat)" },
  { prefix: "an", infinitive: "anhalten", stems: ["halt", "hält", "hielt"], translation_uk: "зупиняти(ся) / тривати", article_or_pattern: "an|halten" },
  { prefix: "aus", infinitive: "aushalten", stems: ["halt", "hält", "hielt"], translation_uk: "витримувати", article_or_pattern: "aus|halten (+ Akk)" },
  { prefix: "heraus", infinitive: "herausfinden", stems: ["find", "fand"], translation_uk: "з’ясовувати / дізнаватися", article_or_pattern: "heraus|finden (+ Akk)" },
  { prefix: "fest", infinitive: "feststehen", stems: ["steh", "stand"], translation_uk: "бути точно відомим / вирішеним", article_or_pattern: "fest|stehen" },
  { prefix: "bevor", infinitive: "bevorstehen", stems: ["steh", "stand"], translation_uk: "наближатися / чекати попереду", article_or_pattern: "bevor|stehen" },
  { prefix: "auf", infinitive: "auffallen", stems: ["fall", "fäll", "fiel"], translation_uk: "впадати в око / привертати увагу", article_or_pattern: "auf|fallen (+ Dat)" },
  { prefix: "aus", infinitive: "ausfallen", stems: ["fall", "fäll", "fiel"], translation_uk: "скасовуватися / випадати / виявлятися", article_or_pattern: "aus|fallen (fällt aus)" },
  { prefix: "ein", infinitive: "einfallen", stems: ["fall", "fäll", "fiel"], translation_uk: "спасти на думку", article_or_pattern: "ein|fallen (+ Dat)" },
  { prefix: "mit", infinitive: "mitbringen", stems: ["bring", "brach"], translation_uk: "приносити із собою", article_or_pattern: "mit|bringen (+ Akk)" },
  { prefix: "bei", infinitive: "beibringen", stems: ["bring", "brach"], translation_uk: "навчати (когось чомусь)", article_or_pattern: "bei|bringen (+ Dat + Akk)" },
  { prefix: "auf", infinitive: "aufgeben", stems: ["geb", "gib", "gab"], translation_uk: "здаватися / кидати / відправляти", article_or_pattern: "auf|geben (gibt auf)" },
  { prefix: "ab", infinitive: "abgeben", stems: ["geb", "gib", "gab"], translation_uk: "здавати / віддавати", article_or_pattern: "ab|geben (gibt ab)" },
  { prefix: "aus", infinitive: "ausgeben", stems: ["geb", "gib", "gab"], translation_uk: "витрачати (гроші) / видавати", article_or_pattern: "aus|geben (gibt aus)" },
  { prefix: "weiter", infinitive: "weitergeben", stems: ["geb", "gib", "gab"], translation_uk: "передавати далі", article_or_pattern: "weiter|geben (gibt weiter)" },
  { prefix: "zu", infinitive: "zugeben", stems: ["geb", "gib", "gab"], translation_uk: "визнавати", article_or_pattern: "zu|geben (gibt zu)" },
  { prefix: "nach", infinitive: "nachholen", stems: ["hol"], translation_uk: "надолужувати", article_or_pattern: "nach|holen (+ Akk)" },
  {
    prefix: "auseinander",
    infinitive: "auseinandersetzen",
    stems: ["setz"],
    translation_uk: "детально розбиратися / дискутувати з",
    article_or_pattern: "sich auseinander|setzen mit (+ Dat)",
    register: "bildungssprache",
    chunk: {
      triggerTokens: ["mit", "damit"],
      chunk_de: "sich auseinandersetzen mit (+ Dat)",
      chunk_translation_uk: "глибоко розбиратися в чомусь",
    },
  },
  { prefix: "weiter", infinitive: "weiterhelfen", stems: ["helf", "hilf", "half"], translation_uk: "допомагати далі / виручати", article_or_pattern: "weiter|helfen (+ Dat)" },
  { prefix: "klar", infinitive: "klarkommen", stems: ["komm", "kam"], translation_uk: "справлятися / знаходити спільну мову", article_or_pattern: "klar|kommen (mit + Dat)", register: "umgangssprache" },
];

const BY_PREFIX = new Map<string, SeparableVerbSpec[]>();
const BY_INFINITIVE = new Map<string, SeparableVerbSpec>();

for (const spec of SEPARABLE_VERB_SPECS) {
  BY_INFINITIVE.set(spec.infinitive, spec);
  const list = BY_PREFIX.get(spec.prefix) ?? [];
  list.push(spec);
  BY_PREFIX.set(spec.prefix, list);
}

function matchesVerbStem(wordNorm: string, spec: SeparableVerbSpec): boolean {
  for (const stem of spec.stems) {
    if (wordNorm.startsWith(stem)) {
      const rest = wordNorm.slice(stem.length);
      if (VALID_VERB_SUFFIX_RE.test(rest)) {
        return true;
      }
    }
  }
  return false;
}

function resolveChunk(
  spec: SeparableVerbSpec,
  clauseNorms: Set<string>
): { chunk_de: string | null; chunk_translation_uk: string | null; extra?: string } {
  if (!spec.chunk) {
    return { chunk_de: null, chunk_translation_uk: null };
  }
  if (
    !spec.chunk.triggerTokens ||
    spec.chunk.triggerTokens.some((tok) => clauseNorms.has(tok))
  ) {
    return {
      chunk_de: spec.chunk.chunk_de,
      chunk_translation_uk: spec.chunk.chunk_translation_uk,
      extra: spec.chunk.extra_note_uk,
    };
  }
  return { chunk_de: null, chunk_translation_uk: null };
}

function extractClauseTokens(clause: string): Array<{ raw: string; norm: string }> {
  const rawTokens = clause.match(/[A-Za-zÄÖÜäöüß]+/g) ?? [];
  return rawTokens
    .map((raw) => ({ raw, norm: normalizeLookupWord(raw) }))
    .filter((t) => t.norm.length > 0);
}

function splitIntoClauses(sentence: string): string[] {
  return sentence
    .split(/[,;—–:!?.\n]+/)
    .map((c) => c.trim())
    .filter(Boolean);
}

function checkFusedSeparableForm(
  rawWord: string,
  wordNorm: string,
  clauseNorms: Set<string>
): SeparableVerbMatch | null {
  const isLowercase = /^[a-zäöüß]/.test(rawWord.trim());
  // 1) Exact infinitive match (e.g. "anfangen", "aufhalten", "einwenden")
  const exact = BY_INFINITIVE.get(wordNorm);
  if (exact && isLowercase) {
    const ch = resolveChunk(exact, clauseNorms);
    return {
      infinitive: exact.infinitive,
      prefix: exact.prefix,
      translation_uk: exact.translation_uk,
      article_or_pattern: exact.article_or_pattern ?? `${exact.prefix}|${exact.infinitive.slice(exact.prefix.length)}`,
      chunk_de: ch.chunk_de,
      chunk_translation_uk: ch.chunk_translation_uk,
      grammar_note_uk: buildFusedNote(exact.infinitive, exact.prefix, "infinitive", ch.extra),
      register: exact.register ?? "standard",
      splitParts: null,
      isFused: true,
    };
  }

  // 2) "prefix + zu + base" (e.g. "anzufangen", "auszubremsen")
  // 3) "prefix + ge + stem + en/t" (e.g. "angefangen", "eingekauft", "abgeholt")
  // 4) Subordinate clause conjugated fused form (e.g. "anfängt", "ankommt", "umsetzt")
  for (const spec of SEPARABLE_VERB_SPECS) {
    if (!wordNorm.startsWith(spec.prefix)) continue;
    const afterPrefix = wordNorm.slice(spec.prefix.length);
    if (afterPrefix.length < 3) continue;

    const baseInf = spec.infinitive.slice(spec.prefix.length);
    if (afterPrefix === `zu${baseInf}`) {
      const ch = resolveChunk(spec, clauseNorms);
      return {
        infinitive: spec.infinitive,
        prefix: spec.prefix,
        translation_uk: spec.translation_uk,
        article_or_pattern: spec.article_or_pattern ?? `${spec.prefix}|${baseInf}`,
        chunk_de: ch.chunk_de,
        chunk_translation_uk: ch.chunk_translation_uk,
        grammar_note_uk: buildFusedNote(spec.infinitive, spec.prefix, "zu", ch.extra),
        register: spec.register ?? "standard",
        splitParts: null,
        isFused: true,
      };
    }

    if (afterPrefix.startsWith("ge")) {
      const afterGe = afterPrefix.slice(2);
      if (
        afterGe === baseInf ||
        spec.stems.some((st) => afterGe.startsWith(st) && /^(en|t|et|n)$/.test(afterGe.slice(st.length)))
      ) {
        const ch = resolveChunk(spec, clauseNorms);
        return {
          infinitive: spec.infinitive,
          prefix: spec.prefix,
          translation_uk: spec.translation_uk,
          article_or_pattern: spec.article_or_pattern ?? `${spec.prefix}|${baseInf}`,
          chunk_de: ch.chunk_de,
          chunk_translation_uk: ch.chunk_translation_uk,
          grammar_note_uk: buildFusedNote(spec.infinitive, spec.prefix, "partizip", ch.extra),
          register: spec.register ?? "standard",
          splitParts: null,
          isFused: true,
        };
      }
    }

    if (isLowercase && matchesVerbStem(afterPrefix, spec)) {
      const ch = resolveChunk(spec, clauseNorms);
      return {
        infinitive: spec.infinitive,
        prefix: spec.prefix,
        translation_uk: spec.translation_uk,
        article_or_pattern: spec.article_or_pattern ?? `${spec.prefix}|${baseInf}`,
        chunk_de: ch.chunk_de,
        chunk_translation_uk: ch.chunk_translation_uk,
        grammar_note_uk: buildFusedNote(spec.infinitive, spec.prefix, "infinitive", ch.extra),
        register: spec.register ?? "standard",
        splitParts: null,
        isFused: true,
      };
    }
  }

  return null;
}

/**
 * Detects German separable verbs inside a sentence context:
 * - Split main-clause brackets (e.g. "womit fangen wir an?" -> tapping EITHER "fangen" OR "an" returns "anfangen")
 * - Fused forms (infinitive, Partizip II "angefangen", zu-infinitive "anzufangen", Nebensatz conjugated forms)
 *
 * Strictly avoids preposition false positives by only matching a split prefix when it is the
 * CLAUSE-FINAL token and a matching verb stem appears earlier in the SAME clause.
 */
export function detectSeparableVerbInSentence(
  word: string,
  sentence: string
): SeparableVerbMatch | null {
  const targetNorm = normalizeLookupWord(word);
  if (!targetNorm || targetNorm.length < 2) return null;

  const clauses = splitIntoClauses(sentence);
  const matchingClauses = clauses.filter((clause) =>
    extractClauseTokens(clause).some((t) => t.norm === targetNorm)
  );
  const clausesToInspect = matchingClauses.length > 0 ? matchingClauses : [sentence];

  // 1) Split main-clause detection (strictly clause-final particle)
  for (const clause of clausesToInspect) {
    const tokens = extractClauseTokens(clause);
    if (tokens.length < 2) continue;

    const last = tokens[tokens.length - 1];
    const candidates = BY_PREFIX.get(last.norm);
    if (!candidates) continue;

    const clauseNorms = new Set(tokens.map((t) => t.norm));

    // Scan earlier tokens for a conjugated matching stem (prefer nearest to front / verb position)
    for (let i = 0; i < tokens.length - 1; i++) {
      const tok = tokens[i];
      if (tok.norm.length < 3) continue;

      for (const spec of candidates) {
        if (matchesVerbStem(tok.norm, spec)) {
          // Only trigger if the user tapped EITHER the verb OR the trailing particle
          if (targetNorm === tok.norm || targetNorm === last.norm) {
            const ch = resolveChunk(spec, clauseNorms);
            const baseInf = spec.infinitive.slice(spec.prefix.length);
            return {
              infinitive: spec.infinitive,
              prefix: spec.prefix,
              translation_uk: spec.translation_uk,
              article_or_pattern: spec.article_or_pattern ?? `${spec.prefix}|${baseInf}`,
              chunk_de: ch.chunk_de,
              chunk_translation_uk: ch.chunk_translation_uk,
              grammar_note_uk: buildSplitNote(spec.infinitive, spec.prefix, tok.raw, ch.extra),
              register: spec.register ?? "standard",
              splitParts: [tok.raw, last.raw],
              isFused: false,
            };
          }
        }
      }
    }
  }

  // 2) Fused forms ("anfangen", "angefangen", "anzufangen", "anfängt")
  const allClauseNorms = new Set(
    clausesToInspect.flatMap((c) => extractClauseTokens(c).map((t) => t.norm))
  );
  return checkFusedSeparableForm(word, targetNorm, allClauseNorms);
}

const MORPH_SUFFIXES = ["en", "es", "er", "em", "e", "n", "s", "t", "st"];

/**
 * Shared lexicon lookup with exact match first and conservative German suffix fallback.
 */
export function lookupInLexiconMap(
  wordNorm: string,
  map: Map<string, LexiconEntry> | Record<string, LexiconEntry>
): LexiconEntry | null {
  if (!wordNorm) return null;
  const get = (k: string): LexiconEntry | undefined =>
    map instanceof Map ? map.get(k) : map[k];

  const exact = get(wordNorm);
  if (exact) return exact;

  if (wordNorm.length >= 5) {
    for (const suf of MORPH_SUFFIXES) {
      if (wordNorm.endsWith(suf) && wordNorm.length - suf.length >= 3) {
        const stem = wordNorm.slice(0, -suf.length);
        const hit = get(stem) ?? get(`${stem}en`) ?? get(`${stem}e`);
        if (hit) return hit;
      }
    }
  }

  return null;
}
