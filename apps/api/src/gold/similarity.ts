/** Lower-case words of three or more letters. */
const words = (text: string) => new Set(text.toLowerCase().match(/\p{L}{3,}/gu) ?? []);

/** Jaccard overlap of the word sets (0 to 1) of two texts. */
export function similarity(a: string, b: string): number {
  const x = words(a);
  const y = words(b);
  if (!x.size || !y.size) return 0;
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  return Math.round((both / (x.size + y.size - both)) * 100) / 100;
}

export const DUPLICATE_AT = 0.45;
