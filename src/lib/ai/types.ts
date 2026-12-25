import type { z } from "zod";

export type Tier = "routine" | "complex";
export type ContentPart = { type: "text"; text: string } | { type: "image"; mediaType: string; data: string };

export interface StructuredRequest<T> {
  purpose: string;
  tier: Tier;
  system: string;
  content: ContentPart[];
  schema: z.ZodType<T>;
  maxTokens?: number;
}

export interface ProviderResult<T> {
  data: T;
  model: string;
  inputTokens: number;
  outputTokens: number;
}

export interface ProviderAdapter {
  id: string;
  supportsVision: boolean;
  structured<T>(req: StructuredRequest<T>, cfg: { apiKey: string; model?: string | null; baseUrl?: string | null }): Promise<ProviderResult<T>>;
}

export class ProviderError extends Error {
  constructor(message: string, public kind: "auth" | "credit" | "no_model" | "rate_limit" | "unavailable" | "refused" | "invalid_output" | "other") {
    super(message);
  }
}
