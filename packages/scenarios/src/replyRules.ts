/**
 * Reply consolidation rules (docs/reply-consolidation.md section 2). Pure functions over text, phrase lists and settings.
 * No model, no database, no clock. The API wraps them in apps/api/src/replies/rules.ts; the scenario loader uses the same
 * functions to refuse Airis and flow-builder texts that the rules would hold or merge (FR7).
 */

export interface ReplyLists {
  greetingPhrases: string[];
  /** Small words allowed between greeting phrases ("Hi and thanks so much again"). */
  greetingFillerWords: string[];
  waitingNotePhrases: string[];
}

export type ExceptionKindName = "link" | "document" | "payment" | "legal" | "topic_change";
export interface ExceptionRule {
  kind: ExceptionKindName;
  enabled: boolean;
  patterns: string[];
}

export const MAX_GREETING_WORDS = 12;

const EMOJI = /[\p{Extended_Pictographic}\p{Emoji_Modifier}‍️]/gu;

/** Lower-cased words without punctuation and emoji. Apostrophes and hyphens inside a word stay ("you're", "sama-sama"). */
export function wordsOf(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[‘’`]/g, "'")
    .replace(EMOJI, " ")
    .replace(/[^\p{L}\p{N}'\- ]+/gu, " ")
    .split(/\s+/)
    .map((w) => w.replace(/^[-']+|[-']+$/g, ""))
    .filter(Boolean);
}

/** The words of a customer's name to ignore: "Mei Ling T." gives ["mei", "ling"] (an initial is not a name). */
export function nameWords(name: string | null | undefined): string[] {
  return (name ?? "")
    .split(/\s+/)
    .filter((w) => w && !w.endsWith("."))
    .flatMap((w) => wordsOf(w));
}

type Kind = "greeting" | "waiting";
interface Phrase {
  words: string[];
  kind: Kind;
}

const phrasesOf = (lists: ReplyLists, kinds: Kind[]): Phrase[] =>
  [
    ...(kinds.includes("greeting") ? lists.greetingPhrases.map((p) => ({ words: wordsOf(p), kind: "greeting" as const })) : []),
    ...(kinds.includes("waiting") ? lists.waitingNotePhrases.map((p) => ({ words: wordsOf(p), kind: "waiting" as const })) : []),
  ]
    .filter((p) => p.words.length)
    .sort((a, b) => b.words.length - a.words.length);

/** Reads the words left to right as phrases (longest first) and filler words. ok is false when any other word is left. */
function consume(ws: string[], phrases: Phrase[], filler: Set<string>) {
  let greeting = 0;
  let waiting = 0;
  for (let i = 0; i < ws.length; ) {
    const hit = phrases.find((p) => p.words.every((w, k) => ws[i + k] === w));
    if (hit) {
      if (hit.kind === "greeting") greeting++;
      else waiting++;
      i += hit.words.length;
    } else if (filler.has(ws[i])) i++;
    else return { ok: false, greeting, waiting };
  }
  return { ok: true, greeting, waiting };
}

const withoutNames = (text: string, names: string[]) => {
  const drop = new Set(names.flatMap((n) => wordsOf(n)));
  return wordsOf(text).filter((w) => !drop.has(w));
};

/**
 * FR2. After removing punctuation, emoji and the customer's name, the reply holds only greeting and thanks phrases
 * (and filler words), and has at most 12 words.
 */
export function isGreetingOnly(text: string, names: string[], lists: ReplyLists): boolean {
  const ws = withoutNames(text, names);
  if (!ws.length || ws.length > MAX_GREETING_WORDS) return false;
  const r = consume(ws, phrasesOf(lists, ["greeting"]), new Set(lists.greetingFillerWords.map((w) => w.toLowerCase())));
  return r.ok && r.greeting > 0;
}

/** FR4. A waiting note ("let me check", "one moment") with nothing else beyond a greeting. */
export function isWaitingNote(text: string, names: string[], lists: ReplyLists): boolean {
  const ws = withoutNames(text, names);
  if (!ws.length) return false;
  const r = consume(ws, phrasesOf(lists, ["greeting", "waiting"]), new Set(lists.greetingFillerWords.map((w) => w.toLowerCase())));
  return r.ok && r.waiting > 0;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** One pattern matches case-insensitively; a word edge is required where the pattern starts or ends with a letter or digit. */
export function matchesPattern(text: string, pattern: string): boolean {
  const p = pattern.trim();
  if (!p) return false;
  const start = /^[\p{L}\p{N}]/u.test(p) ? "(?<![\\p{L}\\p{N}])" : "";
  const end = /[\p{L}\p{N}]$/u.test(p) ? "(?![\\p{L}\\p{N}])" : "";
  return new RegExp(`${start}${escapeRe(p)}${end}`, "iu").test(text);
}

/** FR6. The first enabled text exception the reply matches (link, document, payment, legal). topic_change is decided from the classification, not the text. */
export function detectException(text: string, rules: ExceptionRule[]): Exclude<ExceptionKindName, "topic_change"> | null {
  for (const r of rules) {
    if (!r.enabled || r.kind === "topic_change") continue;
    if (r.patterns.some((p) => matchesPattern(text, p))) return r.kind;
  }
  return null;
}

/** FR6 topic change: the classification of the held reply and the new one are both known and differ. */
export const topicChanged = (before: string | null | undefined, after: string | null | undefined) => !!before && !!after && before !== after;

export interface HoldPart {
  text: string;
  at: string;
  kind: "reply" | "waiting_note";
}

/** What the customer receives: parts joined by a blank line; a waiting note is dropped once a later part exists. */
export function mergeParts(parts: HoldPart[]): string {
  return parts
    .filter((p, i) => !(p.kind === "waiting_note" && i < parts.length - 1))
    .map((p) => p.text)
    .join("\n\n");
}

export interface HoldTiming {
  holdSeconds: number;
  waitingNoteMaxHoldSeconds: number;
}
export const HOLD_CAP_SECONDS = 60;

/**
 * When a hold is due. Capped at the first part + 60 s. A hold with only waiting notes is due at its first part + the waiting-note maximum;
 * any other hold is due at the newest part's time + the hold timer.
 */
export function holdDue(parts: HoldPart[], t: HoldTiming): { dueAt: string; capAt: string; reason: "hold" | "waiting_note" } {
  const first = Date.parse(parts[0].at);
  const last = Date.parse(parts[parts.length - 1].at);
  const cap = first + HOLD_CAP_SECONDS * 1000;
  const onlyNotes = parts.every((p) => p.kind === "waiting_note");
  const due = onlyNotes ? first + t.waitingNoteMaxHoldSeconds * 1000 : last + t.holdSeconds * 1000;
  return { dueAt: new Date(Math.min(due, cap)).toISOString(), capAt: new Date(cap).toISOString(), reason: onlyNotes ? "waiting_note" : "hold" };
}

const STOP = new Set(["the", "and", "you", "your", "for", "that", "this", "with", "have", "are", "can", "will", "please", "could", "would", "what", "which", "when", "where", "does", "any", "from", "there", "same", "about"]);
const contentWords = (s: string) => wordsOf(s).filter((w) => w.length > 2 && !STOP.has(w));

/** FR5. Whether a draft asks a bundled question: its text appears, or most of the question's content words do. */
export function asksQuestion(draft: string, question: string): boolean {
  const d = wordsOf(draft).join(" ");
  const q = wordsOf(question).join(" ");
  if (q && d.includes(q)) return true;
  const qw = contentWords(question);
  if (qw.length < 2) return false;
  const dw = new Set(contentWords(draft));
  return qw.filter((w) => dw.has(w)).length / qw.length >= 0.6;
}

/** FR5. The questions the draft leaves out, only when it asks at least one of them. Empty when it asks none or all. */
export function missingQuestions(draft: string, questions: string[]): string[] {
  const asked = questions.filter((q) => asksQuestion(draft, q));
  return asked.length && asked.length < questions.length ? questions.filter((q) => !asked.includes(q)) : [];
}

/** Two outbound texts a hold would join: neither is an exception. Used by the scenario validation of back-to-back Airis messages. */
export const wouldMerge = (a: string, b: string, rules: ExceptionRule[]) => !detectException(a, rules) && !detectException(b, rules);

export const tokensEst = (text: string) => Math.ceil(text.length / 4);
