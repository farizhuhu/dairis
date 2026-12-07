/** Formatters for the WhatsApp Cost tab. Every figure comes from the API; these only change how it reads. */
const num = (n: number, d: number) => n.toLocaleString("en-MY", { minimumFractionDigits: d, maximumFractionDigits: d });

/** RM 1,234.56. Whole-ringgit values keep two places so columns line up. */
export const formatRm = (rm: number, digits = 2): string => `${rm < 0 ? "−" : ""}RM ${num(Math.abs(rm), digits)}`;

/** Per-message amounts read in sen: 0.0564 reads "5.64 sen". */
export const formatSen = (rm: number): string => `${num(rm * 100, 2)} sen`;

/** 2.4 reads "2.4 months"; 1 reads "1 month"; null (no payback yet) reads "Not Yet". */
export function formatPayback(months: number | null): string {
  if (months === null || !Number.isFinite(months)) return "Not Yet";
  const r = Math.round(months * 10) / 10;
  return `${num(r, Number.isInteger(r) ? 0 : 1)} ${r === 1 ? "month" : "months"}`;
}

export const formatCount = (n: number): string => n.toLocaleString("en-MY");
export const formatPercent = (share: number): string => `${num(share * 100, 1)}%`;
export const formatTokens = (n: number): string => (n >= 1_000_000 ? `${num(n / 1_000_000, 2)} M` : n >= 1_000 ? `${num(n / 1_000, 1)} k` : String(n));

/** Width of a bar as a percentage of the scale, held to 0 to 100. */
export const barPercent = (value: number, scale: number): number => (scale <= 0 ? 0 : Math.min(100, Math.max(0, (value / scale) * 100)));
