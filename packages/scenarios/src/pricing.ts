/** Simulated price table: RM per 1,000 tokens. Illustrative figures for the demo, not vendor prices. Shared by the API meter and the seed. */
export const SIMULATED_PRICES_RM_PER_1K: Record<string, { in: number; out: number }> = {
  "mock-airis-1": { in: 0.0008, out: 0.0032 },
  "mock-airis-ref-1": { in: 0.012, out: 0.048 },
};

/** Cached input tokens cost this fraction of the input rate (LM6). */
export const CACHED_INPUT_FRACTION = 0.1;

/** tokensIn includes the cached tokens. Rounded to 6 places. */
export function priceTokens(rate: { in: number; out: number }, tokensIn: number, tokensOut: number, tokensCached = 0): number {
  const cached = Math.min(Math.max(tokensCached, 0), tokensIn);
  return Math.round((((tokensIn - cached) / 1000) * rate.in + ((cached / 1000) * rate.in * CACHED_INPUT_FRACTION) + (tokensOut / 1000) * rate.out) * 1e6) / 1e6;
}
