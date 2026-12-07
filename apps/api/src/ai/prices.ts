/** Simulated price table: RM per 1,000 tokens. Illustrative figures for the demo, not vendor prices. */
export const PRICES_RM_PER_1K: Record<string, { in: number; out: number }> = {
  "mock-airis-1": { in: 0.0008, out: 0.0032 },
  "mock-airis-ref-1": { in: 0.012, out: 0.048 },
};

export function costRm(model: string, tokensIn: number, tokensOut: number): number {
  const p = PRICES_RM_PER_1K[model];
  if (!p) throw new Error(`No price for model "${model}"`);
  return Math.round(((tokensIn / 1000) * p.in + (tokensOut / 1000) * p.out) * 1e6) / 1e6;
}
