import { schema } from "@dairis/db";
import type { IdentifierFindings } from "@dairis/contracts";
import { writeAudit } from "../audit/index.js";
import type { AppContext } from "../context.js";

type Finding = IdentifierFindings["findings"][number];

const NRIC = /\b\d{6}-\d{2}-\d{4}\b|\b\d{12}\b/g;
const PHONE = /\+\s?60[\d\s-]{7,}\d|\b60\d{9,10}\b/g;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
const POSTCODE = /\b\d{5}\b/g;

/** First and last character only, e.g. "N···a". */
export const maskMatch = (m: string) => (m.length <= 2 ? `${m[0]}···` : `${m[0]}···${m[m.length - 1]}`);

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Every customer's full name and first name, as whole-word, case-insensitive patterns. */
function nameMatchers(ctx: AppContext): RegExp[] {
  const names = new Set<string>();
  for (const c of ctx.db.select({ n: schema.customers.nameFull }).from(schema.customers).all()) {
    const full = c.n.trim().replace(/\s+/g, " ");
    if (full.length >= 2) names.add(full);
    const first = full.split(" ")[0];
    if (first.length >= 2) names.add(first);
  }
  return [...names].map((n) => new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(n).replace(/ /g, "\\s+")}(?![\\p{L}\\p{N}])`, "giu"));
}

/**
 * Looks for customer identifiers in reusable text: NRIC, +60 phone, email, five-digit postcode and any customer's full or first name.
 * `fields` is [field name, text]. A hit lists the field, the kind and the match masked to its first and last characters.
 */
export function scanIdentifiers(ctx: AppContext, fields: Array<[string, string | null | undefined]>): Finding[] {
  const names = nameMatchers(ctx);
  const out: Finding[] = [];
  const seen = new Set<string>();
  const add = (field: string, kind: Finding["kind"], m: string) => {
    const key = `${field}|${kind}|${m.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ field, kind, match: maskMatch(m.trim()) });
  };
  for (const [field, text] of fields) {
    if (!text) continue;
    for (const [re, kind] of [[NRIC, "nric"], [PHONE, "phone"], [EMAIL, "email"], [POSTCODE, "postcode"]] as const) {
      for (const m of text.matchAll(re)) add(field, kind, m[0]);
    }
    for (const re of names) for (const m of text.matchAll(re)) add(field, "customer_name", m[0]);
  }
  return out;
}

/** The 422 body for findings. Writes gold_case.identifiers_blocked with the fields and kinds only, never the matched text. */
export function blockedBody(ctx: AppContext, actor: string, findings: Finding[], scope: "gold_case" | "playbook"): IdentifierFindings {
  writeAudit(ctx.db, { actor, action: "gold_case.identifiers_blocked", target: null, payload: { scope, fields: [...new Set(findings.map((f) => f.field))], kinds: [...new Set(findings.map((f) => f.kind))] } });
  return { error: "Remove customer identifiers before submitting", findings };
}
