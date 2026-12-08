import { z } from "zod";
import { normText, type ArticulatorFile } from "./articulator.js";

/**
 * Articulate: rewrite a reply on demand (docs/articulate-button.md section 2). The schema of articulate.yaml and the pure lookup helpers
 * the offline rules and the validation share. No database, no model, no network.
 */

export const ARTICULATE_LANGUAGES = ["en", "bm", "zh"] as const;
export const ARTICULATE_TONES = ["empathetic", "supportive", "assertive"] as const;
export const ARTICULATE_LEVELS = ["very_simple", "everyday", "technical"] as const;
export type ArticulateLang = (typeof ARTICULATE_LANGUAGES)[number];
export type ArticulateToneId = (typeof ARTICULATE_TONES)[number];
export type ArticulateLevelId = (typeof ARTICULATE_LEVELS)[number];

const Text = z.string().min(1);
const PerLang = z.object({ en: Text, bm: Text, zh: Text });
export type PerLang = z.infer<typeof PerLang>;
const ToneLines = z.object({ open: z.string(), close: z.string() });
const Words = z.array(Text);

const ids = <T extends readonly string[]>(list: Array<{ id: string }>, want: T, what: string, ctx: z.RefinementCtx) => {
  const got = list.map((x) => x.id);
  if (got.length !== want.length || want.some((w) => !got.includes(w))) ctx.addIssue({ code: "custom", message: `${what} must be exactly ${want.join(", ")}` });
};

export const ArticulateFile = z
  .object({
    languages: z.array(z.object({ id: z.enum(ARTICULATE_LANGUAGES), label: Text, model: Text, names: Words, markers: z.array(Text) })),
    tones: z.array(
      z.object({
        id: z.enum(ARTICULATE_TONES),
        label: Text,
        hint: Text,
        guide: Text,
        en: ToneLines,
        bm: ToneLines,
        zh: ToneLines,
        hedges: z.object({ en: Words, bm: Words, zh: Words }).optional(),
      }),
    ),
    levels: z.array(z.object({ id: z.enum(ARTICULATE_LEVELS), label: Text, hint: Text, guide: Text })),
    toneForMood: z.record(z.enum(ARTICULATE_TONES)).refine((o) => !!o.default, "toneForMood needs a default"),
    levelForReader: z.object({ very_simple: z.enum(ARTICULATE_LEVELS), everyday: z.enum(ARTICULATE_LEVELS), technical: z.enum(ARTICULATE_LEVELS) }),
    glossary: z.record(z.object({ bm: Text, zh: Text })),
    sorryWords: z.object({ en: Words, bm: Words, zh: Words }),
    greetings: z.object({ en: Words, bm: Words, zh: Words }),
    alsoStrip: z.object({ en: Words.optional(), bm: Words.optional(), zh: Words.optional() }).default({}),
    lines: z.array(z.object({ id: Text, technical: PerLang, everyday: PerLang.optional(), very_simple: PerLang.optional() })),
    sentences: z.array(PerLang).min(1),
    copy: z.object({ title: Text, label: Text, hint: Text, offline: Text }),
  })
  .superRefine((f, ctx) => {
    ids(f.languages, ARTICULATE_LANGUAGES, "languages", ctx);
    ids(f.tones, ARTICULATE_TONES, "tones", ctx);
    ids(f.levels, ARTICULATE_LEVELS, "levels", ctx);
    if (!f.tones.find((t) => t.id === "assertive")?.hedges) ctx.addIssue({ code: "custom", message: "the assertive tone needs hedges" });
    const seen = new Set<string>();
    for (const s of f.sentences) {
      for (const lang of ARTICULATE_LANGUAGES) {
        const n = `${lang}:${normText(s[lang])}`;
        if (seen.has(n)) ctx.addIssue({ code: "custom", message: `sentence "${s[lang]}" is in the phrase book twice` });
        seen.add(n);
        if (splitSentences(s[lang]).length !== 1) ctx.addIssue({ code: "custom", message: `"${s[lang]}" is more than one sentence` });
      }
    }
  });
export type ArticulateFile = z.infer<typeof ArticulateFile>;

const HAN = /\p{Script=Han}/u;
export const hasHan = (text: string) => HAN.test(text);

/** Sentences of a text: after . ! ? and a space, or after a Mandarin full stop, question or exclamation mark. */
export function splitSentences(text: string): string[] {
  return text
    .trim()
    .split(/(?<=[.!?])\s+|(?<=[。！？])\s*/u)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** How sentences are joined in a language: Mandarin with no space. */
export const joinSentences = (parts: string[], lang: ArticulateLang) => parts.filter((p) => p.trim()).join(lang === "zh" ? "" : " ");

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A template with its {name} (and the comma beside it) removed: what a masked reader gets. */
export function anonTemplate(tpl: string): string {
  const out = tpl.replace(/^\{name\}[,，]\s*/, "").replace(/[,，]?\s*\{name\}/, "").trim();
  return out.charAt(0).toUpperCase() + out.slice(1);
}

/** A pattern for a template with any name in place of {name}. Apostrophes match either kind; spaces any run of spaces. */
export function templatePattern(tpl: string): string {
  return escapeRe(tpl.trim())
    .replace(/[’']/g, "['’]")
    .replace(/\s+/g, "\\s+")
    .replace(/\\\{name\\\}/g, "[^.,，:：。!?！？]{1,40}?");
}

/** Every opener and closing line Articulate removes before a lookup: the tone lines, articulator.yaml's warm openers and alsoStrip. */
export function wrapTemplates(file: ArticulateFile, articulator: ArticulatorFile): { opens: string[]; closes: string[] } {
  const opens = new Set<string>();
  const closes = new Set<string>();
  for (const t of file.tones) {
    for (const lang of ARTICULATE_LANGUAGES) {
      const { open, close } = t[lang];
      if (open.trim()) { opens.add(open); if (open.includes("{name}")) opens.add(anonTemplate(open)); }
      if (close.trim()) closes.add(close);
    }
  }
  for (const o of Object.values(articulator.warmOpeners)) { opens.add(o); opens.add(anonTemplate(o)); }
  for (const lang of ARTICULATE_LANGUAGES) for (const o of file.alsoStrip[lang] ?? []) { opens.add(o); opens.add(anonTemplate(o)); }
  // Longest first, so a longer opener is never cut short by a shorter one.
  const byLength = (a: string, b: string) => b.length - a.length;
  return { opens: [...opens].sort(byLength), closes: [...closes].sort(byLength) };
}

/** The text with any known opener at the start of a sentence and closing line at its end removed (repeatedly), so a rewrite can be rewritten. */
export function stripWrap(text: string, templates: { opens: string[]; closes: string[] }): string {
  let out = text.trim();
  for (let changed = true; changed; ) {
    changed = false;
    for (const tpl of templates.opens) {
      // At the start, or at the start of any later sentence (a tone line put after a greeting).
      const re = new RegExp(`(^|[.!?。！？]\\s*)${templatePattern(tpl)}\\s*`, "iu");
      const next = out.replace(re, (_m, pre: string) => pre);
      if (next !== out && next.trim()) { out = next.trim(); changed = true; }
    }
    for (const tpl of templates.closes) {
      const re = new RegExp(`\\s*${templatePattern(tpl)}$`, "iu");
      const next = out.replace(re, "");
      if (next !== out && next.trim()) { out = next.trim(); changed = true; }
    }
  }
  return out;
}

export type Found =
  | { kind: "line"; line: ArticulateFile["lines"][number] }
  | { kind: "sentences"; entries: PerLang[] };

/** A whole line (any level, any language), else every sentence in the phrase book (any language), else null. */
export function findText(file: ArticulateFile, text: string): Found | null {
  const n = normText(text);
  if (!n) return null;
  for (const line of file.lines) {
    for (const level of ARTICULATE_LEVELS) {
      const v = line[level];
      if (v && ARTICULATE_LANGUAGES.some((l) => normText(v[l]) === n)) return { kind: "line", line };
    }
  }
  const entries: PerLang[] = [];
  for (const s of splitSentences(text)) {
    const sn = normText(s);
    const hit = file.sentences.find((e) => ARTICULATE_LANGUAGES.some((l) => normText(e[l]) === sn));
    if (!hit) return null;
    entries.push(hit);
  }
  return entries.length ? { kind: "sentences", entries } : null;
}

/** Every scripted English agent text in the Simulator scenarios: drafts, suggestions, sent lines, block rewrites, versions and explain texts. */
export function scriptedAgentTexts(chats: Array<{ id: string; articulator?: { demoDraft?: string; versions?: Record<string, string | undefined>; confusion?: { explain: string } }; steps: Array<{ step: number; agentDraft?: string; messages?: Array<{ from: string; text: string }>; airis?: Record<string, unknown>; nextStep?: { demoDraft: string; verified: { insert: string } } }> }>): Array<{ where: string; text: string }> {
  const out: Array<{ where: string; text: string }> = [];
  for (const c of chats) {
    const add = (where: string, text: unknown) => { if (typeof text === "string" && text.trim()) out.push({ where: `${c.id} ${where}`, text }); };
    add("articulator.demoDraft", c.articulator?.demoDraft);
    for (const k of ["simpler", "warmer", "shorter"]) add(`articulator.versions.${k}`, c.articulator?.versions?.[k]);
    add("articulator.confusion.explain", c.articulator?.confusion?.explain);
    for (const st of c.steps) {
      add(`step ${st.step} agentDraft`, st.agentDraft);
      add(`step ${st.step} airis.sug`, st.airis?.sug);
      const block = st.airis?.block;
      if (Array.isArray(block)) block.forEach((b, i) => add(`step ${st.step} airis.block[${i}]`, b));
      for (const m of st.messages ?? []) if (m.from === "agent") add(`step ${st.step} message`, m.text);
      add(`step ${st.step} nextStep.demoDraft`, st.nextStep?.demoDraft);
      add(`step ${st.step} nextStep.verified.insert`, st.nextStep?.verified.insert);
    }
  }
  return out;
}

/** Problems articulate.yaml has against the other files: the glossary, and every scripted and knowledge-base text the offline demo must translate. */
export function articulateIssues(file: ArticulateFile, articulator: ArticulatorFile, texts: Array<{ where: string; text: string }>): string[] {
  const out: string[] = [];
  for (const g of articulator.glossary) if (!file.glossary[g.term]) out.push(`glossary term "${g.term}" has no bm and zh plain words`);
  for (const term of Object.keys(file.glossary)) if (!articulator.glossary.some((g) => g.term === term)) out.push(`glossary term "${term}" is not in articulator.yaml`);
  const templates = wrapTemplates(file, articulator);
  for (const { where, text } of texts) if (!findText(file, stripWrap(text, templates))) out.push(`${where} is not in the phrase book: "${text}"`);
  return out;
}
