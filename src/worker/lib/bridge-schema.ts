import { z } from "zod";

export const ScenarioImportSchema = z.object({
  day_of_week: z.number().int().min(1).max(7).optional().default(1),
  kind: z
    .enum(["dialogue", "roleplay", "debate", "monologue", "review"])
    .optional()
    .default("dialogue"),
  title: z.string().min(3).max(120),
  topic_tag: z.string().min(2).max(60).optional().default("Alltag & Arbeit"),
  ai_role: z.string().min(2).max(120),
  situation_uk: z.string().min(10).max(800),
  situation_de: z.string().min(10).max(800),
  system_prompt: z.string().min(10).max(1500),
  target_connectors: z.array(z.string().min(1).max(50)).max(6).optional().default([]),
  hints: z.array(z.string().min(2).max(200)).max(6).optional().default([]),
});

export const CardImportSchema = z.object({
  phrase_de: z.string().min(2).max(160),
  article_or_pattern: z.string().max(120).optional().default(""),
  translation_uk: z.string().min(1).max(200),
  context_sentence: z.string().min(3).max(320),
  register: z
    .enum(["standard", "umgangssprache", "bildungssprache"])
    .optional()
    .default("standard"),
});

export const ListeningClipImportSchema = z.object({
  accent: z
    .string()
    .optional()
    .transform(() => "de-DE" as const),
  title: z.string().min(3).max(120),
  topic_tag: z.string().min(2).max(60).optional().default("Alltag & Arbeit"),
  transcript_clean: z.string().min(20).max(2500),
  transcript_reduced: z.string().min(10).max(2500).optional(),
  reductions: z
    .array(
      z.object({
        spoken: z.string().min(1).max(80),
        standard: z.string().min(1).max(80),
        noteUk: z.string().min(1).max(240),
      })
    )
    .max(8)
    .optional()
    .default([]),
  questions: z
    .array(
      z.object({
        questionUk: z.string().min(3).max(240),
        options: z.array(z.string().min(1).max(160)).min(2).max(4),
        correctIndex: z.number().int().min(0).max(3),
        explanationUk: z.string().max(240).optional().default(""),
      })
    )
    .max(5)
    .optional()
    .default([]),
});

export const InterleavingImportSchema = z.object({
  category: z
    .enum([
      "connector",
      "kasus",
      "satzklammer",
      "passiv_ersatz",
      "nominalisierung",
      "konjunktiv",
    ])
    .optional()
    .default("connector"),
  prompt_uk: z.string().min(4).max(260),
  source_sentence_de: z.string().min(4).max(320),
  target_structure: z.string().min(2).max(120),
  answer_de: z.string().min(2).max(320),
  accepted_variants: z.array(z.string().min(1).max(320)).max(6).optional().default([]),
  contrast_note_uk: z.string().min(4).max(260),
});

export const ContentPackImportSchema = z.object({
  title: z.string().min(2).max(120).optional().default("Gemini Pro Content Pack"),
  phase: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional().default(0),
  scenarios: z.array(ScenarioImportSchema).max(20).optional().default([]),
  cards: z.array(CardImportSchema).max(60).optional().default([]),
  listening_clips: z.array(ListeningClipImportSchema).max(12).optional().default([]),
  interleaving_items: z.array(InterleavingImportSchema).max(30).optional().default([]),
});

export type ContentPackImport = z.infer<typeof ContentPackImportSchema>;

export function stripJsonFences(raw: string): string {
  let cleaned = raw.trim();
  cleaned = cleaned.replace(/<thought>[\s\S]*?<\/thought>/gi, "").trim();
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    cleaned = fenceMatch[1].trim();
  }
  return cleaned;
}

export function parseContentPackJson(raw: string): ContentPackImport {
  const cleaned = stripJsonFences(raw);
  const parsed: unknown = JSON.parse(cleaned);
  const validated = ContentPackImportSchema.parse(parsed);
  if (
    validated.scenarios.length === 0 &&
    validated.cards.length === 0 &&
    validated.listening_clips.length === 0 &&
    validated.interleaving_items.length === 0
  ) {
    throw new Error(
      "Пакет має містити щонайменше 1 сценарій, картку FSRS, аудіоуривок або інтерлівінг-завдання."
    );
  }
  return validated;
}
