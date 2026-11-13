/** Model ids and per-million-token prices (USD) used for cost reporting. */
export const MODELS = {
  fast: "claude-sonnet-5-5",
  deep: "claude-opus-5-5",
} as const;

export type ModelTier = keyof typeof MODELS;

export const PRICING: Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number }> = {
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.4, cacheWrite: 5 },
};

export const MAX_STEPS = 8;
export const MAX_OUTPUT_TOKENS = 16_000;
/** Anthropic thinking and effort for each answer (Deep think: the larger model at high effort). */
export const THINKING = { type: "adaptive", display: "summarized" } as const;
export const effortFor = (deep: boolean): "high" | "medium" => (deep ? "high" : "medium");
/** Anthropic's server-side web tools, as the assistant runs them. */
export const WEB_TOOLS = { webSearch: { maxUses: 5 }, webFetch: { maxUses: 3, citations: { enabled: true } } } as const;
export const MAX_FILES_PER_MESSAGE = 5;
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const RATE_LIMIT = { windowMs: 10 * 60_000, max: 20 };

export interface UsageCounts {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

/** Rough USD cost for one request from token counts. `inputTokens` is the uncached remainder. */
export function estimateCost(model: string, u: UsageCounts): number {
  const p = PRICING[model] ?? PRICING["claude-sonnet-5-5"];
  return (u.inputTokens * p.input + u.outputTokens * p.output + u.cacheReadTokens * p.cacheRead + u.cacheWriteTokens * p.cacheWrite) / 1_000_000;
}

/** ASSISTANT_MODEL sets the default; Deep think always uses Opus. */
export function resolveModel(deep: boolean, env: string | undefined = process.env.ASSISTANT_MODEL): string {
  return deep ? MODELS.deep : env || MODELS.fast;
}
