import type { z } from "zod";
import type { DetectedType, SearchType } from "@dairis/contracts";

type Detected = z.infer<typeof DetectedType>;
export type FoundType = Exclude<Detected, "unknown">;

/** Pure rules for Find an Account (docs/multi-inquiry.md section 4). No database, no logging: the query never leaves these functions. */

const digitsOf = (s: string) => s.replace(/\D/g, "");

/** What a typed query looks like. Order matters: the first rule that fits wins. */
export function detectType(query: string): Detected {
  const q = query.trim();
  if (q.includes("@")) return "email";
  if (/^demo-\d+$/i.test(q)) return "ticket";
  if (/^km-\d{8}$/i.test(q)) return "account_no";
  if (/^\d{6}-\d{2}-\d{4}$/.test(q)) return "nric";
  if (/^[a-z]\d{8}$/i.test(q)) return "passport";
  const compact = q.replace(/[\s-]/g, "");
  if (/^\+\d{9,12}$/.test(compact) || /^(0|60)\d{7,11}$/.test(compact)) {
    const n = digitsOf(compact).length;
    if (n >= 9 && n <= 12) return "phone";
  }
  if (/^\d{12}$/.test(compact)) return "nric";
  return "unknown";
}

/** The comparable form of a value: phones by national number, NRICs without dashes, the rest case-blind. */
export function normalise(type: FoundType, value: string): string {
  const v = value.trim();
  switch (type) {
    case "phone": {
      const d = digitsOf(v);
      return d.startsWith("60") ? d.slice(2) : d.startsWith("0") ? d.slice(1) : d;
    }
    case "nric":
      return digitsOf(v);
    case "ticket":
      return v.toUpperCase();
    default:
      return v.toLowerCase().replace(/\s+/g, "");
  }
}

/** The type a search uses (an explicit chip, or what Airis detected) and what Airis detected. */
export const resolveType = (type: SearchType, query: string): { used: FoundType | "unknown"; detected: Detected } => {
  const detected = detectType(query);
  return { used: type === "any" ? detected : type, detected };
};

/** An identifier a customer wrote in a message. text is exactly what they wrote; key is the comparable form. */
export interface Mention {
  type: FoundType;
  text: string;
  key: string;
}

const PATTERNS: Array<{ type: FoundType; re: RegExp; ok?: (m: string) => boolean }> = [
  { type: "account_no", re: /\bKM-\d{8}\b/gi },
  { type: "email", re: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g },
  { type: "ticket", re: /\bDEMO-\d+\b/gi },
  { type: "nric", re: /(?<![\d-])(?:\d{6}-\d{2}-\d{4}|\d{12})(?![\d-])/g },
  { type: "passport", re: /\b[A-Za-z]\d{8}\b/g },
  {
    type: "phone",
    re: /(?<![\w+-])\+?\d[\d -]{7,15}\d(?![\w-])/g,
    ok: (m) => {
      const compact = m.replace(/[\s-]/g, "");
      const n = digitsOf(compact).length;
      return n >= 9 && n <= 12 && (compact.startsWith("+") || compact.startsWith("0") || compact.startsWith("60"));
    },
  },
];

/** Every identifier a message names, in the order of the rules above. Each is blanked once found, so a phone is not also read as an NRIC. */
export function mentionsIn(text: string): Mention[] {
  let work = text;
  const out: Mention[] = [];
  for (const p of PATTERNS) {
    work = work.replace(p.re, (m) => {
      if (p.ok && !p.ok(m)) return m;
      out.push({ type: p.type, text: m.trim(), key: normalise(p.type, m) });
      return " ".repeat(m.length);
    });
  }
  return out;
}

export const maskAccountNo = (no: string | null | undefined) => (no ? `${no.slice(0, 3)}${"•".repeat(Math.max(0, no.length - 7))}${no.slice(-4)}` : "");

/** The topic whose keywords appear most often in the text; the first listed wins a tie. Null when none appears. */
export function suggestTopic(text: string | null | undefined, topics: Array<{ name: string; keywords: string[] }>): string | null {
  if (!text) return null;
  const words = new Set(text.toLowerCase().match(/[a-z0-9']+/g) ?? []);
  let best: { name: string; hits: number } | null = null;
  for (const t of topics) {
    const hits = t.keywords.filter((k) => words.has(k.toLowerCase())).length;
    if (hits > (best?.hits ?? 0)) best = { name: t.name, hits };
  }
  return best?.name ?? null;
}
