import { z } from "zod";

/** Articulator AI: Writing for the Customer (docs/articulator.md section 2). Pure helpers and the schema of articulator.yaml. */

export const ARTICULATOR_STYLES = ["simpler", "warmer", "shorter", "bm"] as const;
export const LEVEL_IDS = ["very_simple", "everyday", "technical"] as const;
export type LevelId = (typeof LEVEL_IDS)[number];
export type ArticulatorStyle = (typeof ARTICULATOR_STYLES)[number];

const Words = z.array(z.string().min(1)).min(1);

export const ArticulatorFile = z.object({
  /** Low to high. */
  levels: z.array(z.object({ id: z.enum(LEVEL_IDS), label: z.string().min(1), advice: z.string().min(1) })).length(3),
  /** By the average word count of the customer's messages. The last band has no upTo. */
  lengthBands: z.array(z.object({ upTo: z.number().positive().optional(), label: z.string().min(1), advice: z.string().min(1) })).min(2),
  moodAdvice: z.record(z.string().min(1)),
  glossary: z.array(z.object({ term: z.string().min(1), plain: z.string().min(1) })).min(10),
  confusionPhrases: Words,
  understoodPhrases: Words,
  /** Words that make a draft read as already sorry or already warm. */
  sorryWords: Words,
  warmWords: Words,
  /** By emotion, with {name}; "default" covers every other emotion. */
  warmOpeners: z.record(z.string().includes("{name}")).refine((o) => !!o.default, "warmOpeners needs a default"),
  fillers: Words,
  fit: z.object({ hardAt: z.number().int().min(1), longSentenceWords: z.number().int().min(5) }),
  /** Every sentence the API writes about a reader. No pronoun for the customer: the reader name goes in {name}. */
  copy: z.object({
    readerFallback: z.string().min(1),
    adjustedTag: z.string().min(1),
    fitLabels: z.object({ easy: z.string(), bit_technical: z.string(), hard: z.string() }),
    notes: z.object({ hardWords: z.string(), mood: z.string(), long: z.string(), easy: z.string(), lowered: z.string() }),
    hint: z.object({ term: z.string(), noTerm: z.string() }),
    explain: z.object({ withTerm: z.string(), noTerm: z.string() }),
  }),
});
export type ArticulatorFile = z.infer<typeof ArticulatorFile>;

/** The scenario's own `articulator:` block (optional in every chat-*.yaml). */
export const ScenarioArticulator = z
  .object({
    reader: z.object({ words: z.enum(LEVEL_IDS).optional(), language: z.string().min(1).optional() }).optional(),
    demoDraft: z.string().min(1).optional(),
    versions: z.object({ simpler: z.string().min(1).optional(), warmer: z.string().min(1).optional(), shorter: z.string().min(1).optional(), bm: z.string().min(1).optional() }).optional(),
    confusion: z.object({ terms: z.array(z.string().min(1)).min(1), reply: z.string().min(1), explain: z.string().min(1) }).optional(),
  })
  .superRefine((a, ctx) => {
    if ((a.versions || a.confusion) && !a.demoDraft) ctx.addIssue({ code: "custom", message: "versions and confusion need a demoDraft" });
    if (!a.demoDraft) return;
    const draft = normText(a.demoDraft);
    const seen = new Map<string, string>();
    for (const [style, text] of Object.entries(a.versions ?? {})) {
      if (!text) continue;
      const n = normText(text);
      if (n === draft) ctx.addIssue({ code: "custom", message: `versions.${style} equals the demoDraft` });
      if (seen.has(n)) ctx.addIssue({ code: "custom", message: `versions.${style} equals versions.${seen.get(n)}` });
      seen.set(n, style);
    }
    for (const term of a.confusion?.terms ?? []) if (!findAll(a.demoDraft, [term]).length) ctx.addIssue({ code: "custom", message: `confusion term "${term}" is not in the demoDraft` });
  });
export type ScenarioArticulator = z.infer<typeof ScenarioArticulator>;

/** Spaces collapsed, quote marks and apostrophes straightened, lower case: how two texts are compared. */
export const normText = (s: string) => s.replace(/[‘’‛]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim().toLowerCase();

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const BOUND_BEFORE = "(?<![\\p{L}\\p{N}])";
const BOUND_AFTER = "(?![\\p{L}\\p{N}])";

/** A whole-word, case-insensitive pattern for a term or phrase. Apostrophes match either kind; spaces match any run of spaces. */
export function wholeWord(term: string, flags = "giu"): RegExp {
  const body = escapeRe(term.trim()).replace(/[’']/g, "['’]").replace(/\s+/g, "\\s+");
  return new RegExp(`${BOUND_BEFORE}${body}${BOUND_AFTER}`, flags);
}

/** Each term found in the text as written there, once per term, in order of first appearance. Matching is on whole words. */
export function findAll(text: string, terms: readonly string[]): Array<{ term: string; written: string; index: number }> {
  const out: Array<{ term: string; written: string; index: number }> = [];
  for (const term of terms) {
    const m = wholeWord(term).exec(text);
    if (m) out.push({ term, written: m[0], index: m.index });
  }
  return out.sort((a, b) => a.index - b.index);
}

/** True when any phrase appears in the text as whole words (case-blind). */
export const hasPhrase = (text: string, phrases: readonly string[]) => phrases.some((p) => wholeWord(p).test(text));

/** The words in a text, for averaging. */
export const wordCount = (text: string) => (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length;

export const upperFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Problems in the per-scenario blocks against articulator.yaml (the rules the schema alone cannot see). */
export function articulatorIssues(chats: Array<{ id: string; articulator?: ScenarioArticulator }>, file: ArticulatorFile): string[] {
  const out: string[] = [];
  for (const c of chats) {
    const conf = c.articulator?.confusion;
    if (conf && !hasPhrase(conf.reply, file.confusionPhrases)) out.push(`${c.id}: articulator.confusion.reply does not match a confusion phrase`);
  }
  return out;
}
