import { createHash } from "node:crypto";
import type { ArticulatorCheck, ArticulatorStyle } from "@dairis/contracts";
import { findAll, hasPhrase, normText, upperFirst, wholeWord, wordCount, type ArticulatorFile, type LevelId, type ScenarioArticulator } from "@dairis/scenarios";

/**
 * Articulator AI rules (docs/articulator.md section 3). Pure functions: no database, no model, no network.
 * Every sentence written about the reader comes from articulator.yaml (file.copy); none uses a pronoun for the customer.
 */

export const STYLE_ORDER: ArticulatorStyle[] = ["simpler", "warmer", "shorter", "bm"];

/** What the rules need to know about the reader. */
export interface ReaderCtx {
  /** "Mei Ling", or "the Customer" when the displayed name is masked. */
  name: string;
  /** True when the name is the masked fallback. */
  masked: boolean;
  level: LevelId;
  /** The chat's emotion, if any. */
  emotion: string | null;
}

export const fill = (tpl: string, vars: Record<string, string>) => tpl.replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m);

export const draftHash = (text: string) => createHash("sha1").update(normText(text)).digest("hex").slice(0, 16);

/** The displayed name without its last initial. A masked name (any bullet) gives the fallback. */
export function readerName(displayed: string, fallback: string): { name: string; masked: boolean } {
  if (displayed.includes("•")) return { name: fallback, masked: true };
  const name = displayed.replace(/\s+\p{Lu}\.?$/u, "").trim();
  return name ? { name, masked: false } : { name: fallback, masked: true };
}

export const levelIndex = (file: ArticulatorFile, id: LevelId) => file.levels.findIndex((l) => l.id === id);

const sentencesOf = (text: string) => text.trim().split(/(?<=[.!?])\s+/).filter(Boolean);
const clean = (s: string) => s.replace(/\s+/g, " ").replace(/\s+([,.;!?])/g, "$1").trim();
const atSentenceStart = (s: string, offset: number) => /(^|[.!?]\s+)$/.test(s.slice(0, offset));

/** "“A”", "“A” and “B”", "“A”, “B” and “C”". */
export function quoteList(items: string[]): string {
  const q = items.map((i) => `“${i}”`);
  return q.length <= 1 ? (q[0] ?? "") : `${q.slice(0, -1).join(", ")} and ${q.at(-1)}`;
}

/** Glossary terms in the draft, as written there, in order of appearance. At the technical level none count. */
export function hardWordsIn(text: string, level: LevelId, file: ArticulatorFile): Array<{ term: string; written: string; plain: string }> {
  if (level === "technical") return [];
  const found = findAll(text, file.glossary.map((g) => g.term));
  return found.map((f) => ({ term: f.term, written: f.written, plain: file.glossary.find((g) => g.term === f.term)!.plain }));
}

/** A draft is long when its average sentence is longer than longSentenceWords. */
export function isLong(text: string, file: ArticulatorFile): boolean {
  const s = sentencesOf(text);
  return s.length > 0 && wordCount(text) / s.length > file.fit.longSentenceWords;
}

const moodAdviceOf = (file: ArticulatorFile, emotion: string | null) => (emotion ? (file.moodAdvice[emotion] ?? null) : null);
const needsSorry = (file: ArticulatorFile, emotion: string | null) => /sorry/i.test(moodAdviceOf(file, emotion) ?? "");
const hasSorry = (text: string, file: ArticulatorFile) => hasPhrase(text, file.sorryWords);
const opensWarmly = (text: string, file: ArticulatorFile) => hasPhrase(sentencesOf(text)[0] ?? text, file.warmWords);

/** The warm opener for the emotion. A masked reader has no name to use, so the name goes. */
export function openerFor(file: ArticulatorFile, r: ReaderCtx): string {
  const tpl = (r.emotion && file.warmOpeners[r.emotion]) || file.warmOpeners.default;
  return fill(r.masked ? tpl.replace(/,?\s*\{name\}/, "") : tpl, { name: r.name });
}

/** Every glossary term replaced by its plain words. A matching article before the term ("the ONT", "your PPPoE") is absorbed. */
export function plainText(text: string, file: ArticulatorFile): string {
  let out = text;
  for (const g of [...file.glossary].sort((a, b) => b.term.length - a.term.length)) {
    // A plain phrase that opens with an article takes the place of the article before the term ("the OLT" and "your OLT" both become "our fibre exchange").
    const takesArticle = /^(the|your|our)\s/i.test(g.plain);
    const core = wholeWord(g.term).source;
    const re = takesArticle ? new RegExp(`(?:(?<![\\p{L}\\p{N}])(?:the|your|our|an?)\\s+)?${core}`, "giu") : wholeWord(g.term);
    const before = out;
    out = before.replace(re, (_m, ...rest) => {
      const offset = rest.find((x): x is number => typeof x === "number") ?? 0;
      return atSentenceStart(before, offset) ? upperFirst(g.plain) : g.plain;
    });
  }
  return out;
}

/** Sentences over 20 words are split at ", so " or "; ". */
export function splitLong(text: string): string {
  return sentencesOf(text)
    .map((s) => (wordCount(s) > 20 ? s.replace(/,\s+so\s+/gi, ". So ").replace(/;\s+/g, ". ").replace(/\.\s+([a-z])/g, (_m, c: string) => `. ${c.toUpperCase()}`) : s))
    .join(" ");
}

/** The rule-based simpler version: plain words, shorter sentences, and (when asked) the sorry the mood calls for. */
export function simplerText(text: string, file: ArticulatorFile, r: ReaderCtx, withOpener = true): string {
  const body = clean(splitLong(plainText(text, file)));
  return withOpener && needsSorry(file, r.emotion) && !hasSorry(text, file) ? `${openerFor(file, r)} ${body}` : body;
}

function shorterText(text: string, file: ArticulatorFile): string {
  const s = sentencesOf(text);
  if (s.length > 2) return s.slice(0, 2).join(" ");
  let out = text;
  for (const f of file.fillers) {
    const before = out;
    out = before.replace(wholeWord(f), (_m, ...rest) => {
      const offset = rest.find((x): x is number => typeof x === "number") ?? 0;
      return atSentenceStart(before, offset) ? "\u0001" : "";
    });
    out = out.replace(/\u0001\s*(\p{L})/gu, (_m, c: string) => c.toUpperCase());
  }
  return clean(out.replace(/\u0001/g, ""));
}

const differs = (a: string, b: string) => normText(a) !== normText(b);

/** The versions the rules give for a draft, with no model call. The canned versions of the scenario win for its demo draft. bm is canned only. */
export function ruleVersions(text: string, file: ArticulatorFile, r: ReaderCtx, art?: ScenarioArticulator): Array<{ style: ArticulatorStyle; text: string }> {
  const out: Array<{ style: ArticulatorStyle; text: string }> = [];
  if (art?.demoDraft && art.versions && !differs(text, art.demoDraft)) {
    for (const style of STYLE_ORDER) {
      const t = art.versions[style];
      if (t && differs(t, text)) out.push({ style, text: t });
    }
    return out;
  }
  const simpler = simplerText(text, file, r);
  if (differs(simpler, text)) out.push({ style: "simpler", text: simpler });
  if (!opensWarmly(text, file)) {
    const warmer = `${openerFor(file, r)} ${text.trim()}`;
    if (differs(warmer, text)) out.push({ style: "warmer", text: warmer });
  }
  const shorter = shorterText(text, file);
  if (shorter && differs(shorter, text)) out.push({ style: "shorter", text: shorter });
  return out;
}

/** simpler for hard words, else shorter for a long draft, else warmer when the mood calls for a sorry the draft lacks. Only a style that has a version. */
export function recommend(text: string, hard: number, file: ArticulatorFile, r: ReaderCtx, versions: Array<{ style: ArticulatorStyle }>): ArticulatorStyle | null {
  const has = (s: ArticulatorStyle) => versions.some((v) => v.style === s);
  const long = isLong(text, file);
  const want: ArticulatorStyle[] = hard > 0 ? ["simpler"] : long ? ["shorter", "simpler"] : needsSorry(file, r.emotion) && !hasSorry(text, file) ? ["warmer"] : [];
  return want.find(has) ?? null;
}

/** The note under the fit pill: sentence case, no pronoun for the customer. */
export function noteFor(file: ArticulatorFile, r: ReaderCtx, hardWritten: string[], long: boolean, fit: ArticulatorCheck["fit"]): string {
  const c = file.copy.notes;
  if (hardWritten.length) {
    const parts = [fill(c.hardWords, { terms: quoteList(hardWritten), name: r.name })];
    const advice = moodAdviceOf(file, r.emotion);
    if (advice && r.emotion && /sorry|reassure/i.test(advice)) {
      const words = file.levels.find((l) => l.id === r.level)!.label.toLowerCase();
      parts.push(fill(c.mood, { name: r.name, words, mood: r.emotion.toLowerCase(), advice: advice.charAt(0).toLowerCase() + advice.slice(1) }));
    }
    return parts.map(upperFirst).join(" ");
  }
  if (fit !== "easy" && long) return upperFirst(c.long);
  return upperFirst(fill(c.easy, { name: r.name }));
}

export const fitLabel = (file: ArticulatorFile, r: ReaderCtx, fit: ArticulatorCheck["fit"]) => fill(file.copy.fitLabels[fit], { name: r.name });

/** The whole rule-based check of a draft. `versions` may be replaced by the real provider's. */
/**
 * explained: the draft is Airis's own Explain Simply text, which names the term it explains on purpose. It reads as easy, so Airis
 * never flags the words it just chose.
 */
export function ruleCheck(text: string, file: ArticulatorFile, r: ReaderCtx, art?: ScenarioArticulator, explained = false): { check: ArticulatorCheck; canned: boolean } {
  const hard = explained ? [] : hardWordsIn(text, r.level, file);
  const long = !explained && isLong(text, file);
  const fit: ArticulatorCheck["fit"] = hard.length >= file.fit.hardAt ? "hard" : hard.length === 1 || long ? "bit_technical" : "easy";
  const versions = fit === "easy" ? [] : ruleVersions(text, file, r, art);
  const canned = !!art?.demoDraft && !differs(text, art.demoDraft) && !!art.versions;
  return {
    canned,
    check: {
      fit,
      label: fitLabel(file, r, fit),
      hardWords: hard.map((h) => h.written),
      note: noteFor(file, r, hard.map((h) => h.written), long, fit),
      draftHash: draftHash(text),
      versions,
      recommended: fit === "easy" ? null : recommend(text, hard.length, file, r, versions),
    },
  };
}

/** Re-applies the versions and the recommendation to a check (the real provider's versions replace the rules'). */
export function withVersions(check: ArticulatorCheck, text: string, file: ArticulatorFile, r: ReaderCtx, versions: ArticulatorCheck["versions"]): ArticulatorCheck {
  if (check.fit === "easy") return check;
  const kept = STYLE_ORDER.flatMap((style) => versions.filter((v) => v.style === style && v.text.trim() && differs(v.text, text)).slice(0, 1));
  return { ...check, versions: kept, recommended: recommend(text, check.hardWords.length, file, r, kept) };
}

/** What a customer reply says about the agent message before it. Confusion wins over understood. */
export function verdictOf(text: string, file: ArticulatorFile): "understood" | "not_understood" | null {
  if (hasPhrase(text, file.confusionPhrases)) return "not_understood";
  if (hasPhrase(text, file.understoodPhrases)) return "understood";
  return null;
}

/** The hint under a confused customer message, and the text Explain Simply puts in the reply box. */
export function hintFor(agentText: string, customerText: string, file: ArticulatorFile, r: ReaderCtx, art?: ScenarioArticulator): { term: string | null; text: string; explain: string } {
  const inAgent = findAll(agentText, file.glossary.map((g) => g.term));
  const named = inAgent.find((f) => wholeWord(f.term).test(customerText)) ?? inAgent[0];
  const c = file.copy;
  if (!named) return { term: null, text: fill(c.hint.noTerm, { name: r.name }), explain: `${c.explain.noTerm} ${simplerText(agentText, file, r, false)}`.trim() };
  const canned = art?.confusion && art.confusion.terms.some((t) => normText(t) === normText(named.term));
  const plain = file.glossary.find((g) => g.term === named.term)!.plain;
  return {
    term: named.written,
    text: fill(c.hint.term, { name: r.name, term: named.written }),
    explain: canned ? art!.confusion!.explain : `${fill(c.explain.withTerm, { Term: upperFirst(named.written), plain })} ${simplerText(agentText, file, r, false)}`.trim(),
  };
}

/** One step down, never below the lowest level. */
export function lowerLevel(file: ArticulatorFile, level: LevelId): LevelId {
  return file.levels[Math.max(0, levelIndex(file, level) - 1)].id;
}

/** The first sentence of a quote, for the note ("Sorry, what is an ONT?"). */
export const firstSentence = (s: string) => /^.*?[.!?](?=\s|$)/s.exec(s.trim())?.[0] ?? s.trim();
