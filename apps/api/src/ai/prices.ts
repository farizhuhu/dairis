/** Simulated price table: RM per 1,000 tokens. Illustrative figures for the demo, not vendor prices. */
export const PRICES_RM_PER_1K: Record<string, { in: number; out: number }> = {
  "mock-airis-1": { in: 0.0008, out: 0.0032 },
  "mock-airis-ref-1": { in: 0.012, out: 0.048 },
};

/**
 * Real models: USD per million tokens. Claude prices are from the Claude API model table (checked 2026-11-03);
 * the OpenAI prices are list prices recalled from memory and are an assumption to re-check before the demo.
 * Any other real model name (set through ANTHROPIC_MODEL and the like) is priced at FALLBACK_USD_PER_M so spend never reads as zero.
 */
export const PRICES_USD_PER_M: Record<string, { in: number; out: number }> = {
  "claude-haiku-5-5": { in: 0.1, out: 0.5 },
  "claude-sonnet-5-5": { in: 2, out: 10 },
  "claude-opus-5-5": { in: 4, out: 20 },
  "gpt-4o-mini": { in: 0.15, out: 0.6 },
  "gpt-4o": { in: 2.5, out: 10 },
};
export const FALLBACK_USD_PER_M = { in: 2, out: 10 };
/** An assumption, not a quote: USD_TO_MYR in .env overrides it. */
export const DEFAULT_USD_TO_MYR = 4.4;

/** A real adapter calls this for its model name, so a model chosen in .env that is not in the table is still metered (at the fallback price). */
export function ensurePriced(model: string) {
  PRICES_USD_PER_M[model] ??= FALLBACK_USD_PER_M;
}

let usdToMyr = DEFAULT_USD_TO_MYR;
export function setUsdToMyr(rate: unknown) {
  const n = Number(rate);
  usdToMyr = Number.isFinite(n) && n > 0 ? n : DEFAULT_USD_TO_MYR;
}

/** RM per 1,000 tokens for any model, simulated or real. Undefined only for an unknown simulated name. */
export function priceRmPer1K(model: string): { in: number; out: number } | undefined {
  const sim = PRICES_RM_PER_1K[model];
  if (sim) return sim;
  const usd = PRICES_USD_PER_M[model];
  return usd ? { in: (usd.in / 1000) * usdToMyr, out: (usd.out / 1000) * usdToMyr } : undefined;
}

export function costRm(model: string, tokensIn: number, tokensOut: number): number {
  const p = priceRmPer1K(model);
  if (!p) throw new Error(`No price for model "${model}"`);
  return Math.round(((tokensIn / 1000) * p.in + (tokensOut / 1000) * p.out) * 1e6) / 1e6;
}
