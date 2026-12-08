import type { ArticulateOptions } from "@dairis/contracts";
import {
  ARTICULATE_LANGUAGES,
  anonTemplate,
  findText,
  hasHan,
  joinSentences,
  splitSentences,
  stripWrap,
  upperFirst,
  wholeWord,
  wrapTemplates,
  type ArticulateFile,
  type ArticulateLang,
  type ArticulateLevelId,
  type ArticulateToneId,
  type ArticulatorFile,
  type LevelId,
} from "@dairis/scenarios";
import { fill, plainText, splitLong } from "./rules.js";

/**
 * Articulate (docs/articulate-button.md sections 3 and 5). Pure functions: no database, no model, no network.
 * Every word comes from articulate.yaml and articulator.yaml. No text uses a pronoun for the customer.
 */

/** What the rules need to know about the reader. A chat with no reader gets the fallback name, masked. */
export interface ArticulateReader {
  name: string;
  masked: boolean;
  level: LevelId;
  emotion: string | null;
  /** The reader's language name, such as "English" (the handover "Language:" line). */
  language: string;
}

export interface Files {
  file: ArticulateFile;
  articulator: ArticulatorFile;
}

const LATIN_BOUND_BEFORE = "(?<![A-Za-z0-9])";
const LATIN_BOUND_AFTER = "(?![A-Za-z0-9])";
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A term as a pattern. English uses whole words; in Bahasa Malaysia and Mandarin a Latin term may sit right beside other letters. */
function termRe(term: string, lang: ArticulateLang, flags = "giu"): RegExp {
  if (lang === "en") return wholeWord(term, flags);
  if (hasHan(term)) return new RegExp(escapeRe(term), flags);
  return new RegExp(`${LATIN_BOUND_BEFORE}${escapeRe(term.trim()).replace(/\s+/g, "\\s+")}${LATIN_BOUND_AFTER}`, flags);
}
const hasTerm = (text: string, term: string, lang: ArticulateLang) => termRe(term, lang, "iu").test(text);

/** Han characters give Mandarin; two or more Bahasa Malaysia markers give Bahasa Malaysia; otherwise English. */
export function detectLanguage(text: string, file: ArticulateFile): ArticulateLang {
  if (hasHan(text)) return "zh";
  const bm = file.languages.find((l) => l.id === "bm")?.markers ?? [];
  return bm.filter((m) => hasTerm(text, m, "en")).length >= 2 ? "bm" : "en";
}

/** "Bahasa Malaysia" gives bm, "Mandarin" gives zh. Null when no language has that name. */
export function languageIdOf(file: ArticulateFile, name: string): ArticulateLang | null {
  const n = name.trim().toLowerCase();
  return file.languages.find((l) => l.names.some((x) => x.toLowerCase() === n))?.id ?? null;
}

/** Airis's first choices: the reader's language, the tone for the mood, the level for the reader. */
export function defaultsFor(file: ArticulateFile, r: ArticulateReader): ArticulateOptions {
  return {
    language: languageIdOf(file, r.language) ?? "en",
    tone: (r.emotion && file.toneForMood[r.emotion]) || file.toneForMood.default,
    level: file.levelForReader[r.level],
  };
}

const lang = (file: ArticulateFile, id: ArticulateLang) => file.languages.find((l) => l.id === id)!;
const tone = (file: ArticulateFile, id: ArticulateToneId) => file.tones.find((t) => t.id === id)!;
const level = (file: ArticulateFile, id: ArticulateLevelId) => file.levels.find((l) => l.id === id)!;

/** "Mandarin · Empathetic · Non-Technical". */
export const labelFor = (file: ArticulateFile, o: ArticulateOptions) => fill(file.copy.label, { language: lang(file, o.language).label, tone: tone(file, o.tone).label, level: level(file, o.level).label });

/** "Rewrite this reply for Mei Ling." */
export const titleFor = (file: ArticulateFile, r: ArticulateReader) => fill(file.copy.title, { name: r.name });

/** "Empathetic: says sorry first and shows Mei Ling you understand. Non-Technical: plain words only, short sentences." */
export function hintFor(file: ArticulateFile, o: ArticulateOptions, r: ArticulateReader): string {
  const t = tone(file, o.tone);
  const l = level(file, o.level);
  return upperFirst(fill(file.copy.hint, { tone: t.label, toneHint: fill(t.hint, { name: r.name }), level: l.label, levelHint: l.hint }));
}

/** The choices the panel offers, with their labels, in order. */
export const choicesOf = (file: ArticulateFile) => ({
  language: file.languages.map((l) => ({ id: l.id, label: l.label })),
  tone: file.tones.map((t) => ({ id: t.id, label: t.label })),
  level: file.levels.map((l) => ({ id: l.id, label: l.label })),
});

/** The plain words for a glossary term in a language. */
export function plainOf(f: Files, term: string, to: ArticulateLang): string | null {
  const g = f.articulator.glossary.find((x) => x.term === term);
  if (!g) return null;
  return to === "en" ? g.plain : (f.file.glossary[term]?.[to] ?? null);
}

/** The glossary terms in a text, as written there, in order of first appearance. */
export function termsIn(f: Files, text: string, lang: ArticulateLang): Array<{ term: string; written: string; index: number }> {
  const out: Array<{ term: string; written: string; index: number }> = [];
  for (const g of f.articulator.glossary) {
    const m = termRe(g.term, lang, "iu").exec(text);
    if (m) out.push({ term: g.term, written: m[0], index: m.index });
  }
  return out.sort((a, b) => a.index - b.index);
}

/** The level rule (section 5, step 4). Non-Technical: plain words and short sentences. Everyday: each term once with plain words in brackets. */
export function applyLevel(f: Files, text: string, lv: ArticulateLevelId, to: ArticulateLang): string {
  if (lv === "technical") return text;
  if (lv === "very_simple") {
    if (to === "en") return splitLong(plainText(text, f.articulator)).replace(/\s+/g, " ").trim();
    let out = text;
    // Longest first, so "optical attenuation" goes before anything shorter inside it.
    for (const g of [...f.articulator.glossary].sort((a, b) => b.term.length - a.term.length)) {
      const plain = plainOf(f, g.term, to);
      if (plain) out = out.replace(termRe(g.term, to), plain);
    }
    return (to === "zh" ? out : splitLong(out)).replace(/[ \t]+/g, " ").trim();
  }
  let out = text;
  for (const t of termsIn(f, text, to)) {
    const plain = plainOf(f, t.term, to);
    if (!plain) continue;
    const already = new RegExp(`${escapeRe(t.written)}\\s*[(（]`, "u").test(out);
    if (already) continue;
    out = out.replace(termRe(t.term, to, "iu"), (m) => (to === "zh" ? `${m}（${plain}）` : `${m} (${plain})`));
  }
  return out;
}

/** Assertive removes the hedges of the language (whole words), then puts a capital back at the start of each sentence. */
export function removeHedges(file: ArticulateFile, text: string, to: ArticulateLang): string {
  const hedges = tone(file, "assertive").hedges?.[to] ?? [];
  let out = text;
  for (const h of [...hedges].sort((a, b) => b.length - a.length)) {
    out = to === "zh" ? out.replaceAll(h, "").replace(/^[，,]\s*/, "") : out.replace(new RegExp(`${termRe(h, to).source}[,，]?\\s*`, "giu"), "");
  }
  if (to === "zh") return out.trim();
  return out
    .replace(/\s+([,.;!?])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .replace(/(^|[.!?]\s+)(\p{Ll})/gu, (_m, pre: string, c: string) => `${pre}${c.toUpperCase()}`)
    .trim();
}

const sorryIn = (file: ArticulateFile, text: string) => ARTICULATE_LANGUAGES.some((l) => file.sorryWords[l].some((w) => (l === "zh" ? text.includes(w) : wholeWord(w, "iu").test(text))));

/** A tone line with the reader's name, or without it (and its comma) for a masked reader. */
const named = (tpl: string, r: ArticulateReader) => (tpl.trim() ? (r.masked ? anonTemplate(tpl) : fill(tpl, { name: r.name })) : "");

/** The tone (section 5, step 5): hedges out for Assertive, then the opening and closing lines. Empathetic adds no second sorry. */
export function applyTone(file: ArticulateFile, text: string, t: ArticulateToneId, to: ArticulateLang, r: ArticulateReader): string {
  const body = t === "assertive" ? removeHedges(file, text, to) : text;
  const lines = tone(file, t)[to];
  const open = t === "empathetic" && sorryIn(file, body) ? "" : named(lines.open, r);
  const close = named(lines.close, r);
  const closing = close && !body.endsWith(close) ? close : "";
  // A greeting stays first ("Hi, thanks for waiting."): the opening line goes after it.
  const [first, ...rest] = splitSentences(body);
  const greets = !!open && !!first && file.greetings[to].some((g) => (to === "zh" ? first.startsWith(g) : new RegExp(`^${wholeWord(g).source}`, "iu").test(first)));
  const parts = greets ? [first, open, ...rest, closing] : [open, body, closing];
  return joinSentences(parts, to).replace(/\s{2,}/g, " ").trim();
}

/**
 * The offline rewrite (section 5). text is null when the chosen language is not the draft's and the phrase book does not hold the text.
 */
export function offlineRewrite(f: Files, draft: string, o: ArticulateOptions, r: ArticulateReader): { text: string | null; from: ArticulateLang } {
  const from = detectLanguage(draft, f.file);
  const core = stripWrap(draft, wrapTemplates(f.file, f.articulator));
  const found = findText(f.file, core);
  let base: string | null;
  if (found?.kind === "line") base = (found.line[o.level] ?? found.line.technical)[o.language];
  else if (found?.kind === "sentences") base = applyLevel(f, joinSentences(found.entries.map((e) => e[o.language]), o.language), o.level, o.language);
  else if (o.language === from) base = applyLevel(f, core, o.level, o.language);
  else base = null;
  if (base === null) return { text: null, from };
  return { text: applyTone(f.file, base, o.tone, o.language, r), from };
}

/** The glossary terms of the draft with their plain words in the chosen language: what the model is given. */
export function glossaryFor(f: Files, draft: string, to: ArticulateLang): Array<{ term: string; plain: string }> {
  const from = detectLanguage(draft, f.file);
  return termsIn(f, draft, from).flatMap((t) => {
    const plain = plainOf(f, t.term, to);
    return plain ? [{ term: t.written, plain }] : [];
  });
}

export const languageModelName = (file: ArticulateFile, id: ArticulateLang) => lang(file, id).model;
export const toneGuide = (file: ArticulateFile, id: ArticulateToneId) => tone(file, id).guide;
export const levelGuide = (file: ArticulateFile, id: ArticulateLevelId) => level(file, id).guide;
