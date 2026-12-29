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

export const ContentPackImportSchema = z.object({
  title: z.string().min(2).max(120).optional().default("Gemini Pro Content Pack"),
  phase: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional().default(0),
  scenarios: z.array(ScenarioImportSchema).max(20).optional().default([]),
  cards: z.array(CardImportSchema).max(60).optional().default([]),
});

export type ContentPackImport = z.infer<typeof ContentPackImportSchema>;

export function stripJsonFences(raw: string): string {
  let cleaned = raw.trim();
  // Remove optional <thought>...</thought> blocks if present
  cleaned = cleaned.replace(/<thought>[\s\S]*?<\/thought>/gi, "").trim();
  // Remove markdown ```json ... ``` or ``` ... ``` fences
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
  if (validated.scenarios.length === 0 && validated.cards.length === 0) {
    throw new Error("Пакет має містити щонайменше 1 сценарій або 1 картку FSRS.");
  }
  return validated;
}
