const SMALL = new Set(["a", "an", "the", "and", "but", "or", "nor", "for", "as", "at", "by", "in", "of", "on", "per", "to", "up", "via", "with"]);
const ACRONYMS = new Set(["API", "NRIC", "ROI", "AI", "QA", "SSE", "ID", "SMS", "CSAT", "NPS", "URL", "UI", "FAQ", "RM", "OTP", "SIM"]);

function caseWord(w: string, first: boolean): string {
  const m = /^([^A-Za-z0-9]*)(.*?)([^A-Za-z0-9]*)$/.exec(w)!;
  const [, pre, core, post] = m;
  if (!core) return w;
  const up = core.toUpperCase();
  if (ACRONYMS.has(up)) return pre + up + post;
  // Camel case ("WhatsApp", "eKYC") and codes ("DEMO-104240", "EV-2041") already carry their own casing.
  if (/[A-Z]/.test(core.slice(1))) return w;
  const lower = core.toLowerCase();
  if (!first && SMALL.has(lower)) return pre + lower + post;
  const cap = (part: string) => part.charAt(0).toUpperCase() + part.slice(1);
  // First and last parts of a hyphenated word are capitalised; a small word in the middle stays lower-case.
  const parts = lower.split("-");
  const last = parts.length - 1;
  return pre + parts.map((part, i) => (i > 0 && i < last && SMALL.has(part) ? part : cap(part))).join("-") + post;
}

/** Title Case for headings, buttons, tabs and table headers. */
export function titleCase(text: string): string {
  let first = true;
  let afterColon = false;
  return text.split(/(\s+)/).map((tok) => {
    if (/^\s*$/.test(tok)) return tok;
    const out = caseWord(tok, first || afterColon);
    first = false;
    afterColon = tok.endsWith(":");
    return out;
  }).join("");
}

/** Sentence case for captions and paragraphs: capital at the start and after each " · ". Acronyms stay upper-case. */
export function sentenceCase(text: string): string {
  return text.split(" · ").map((seg) => {
    const s = seg.trim();
    if (!s) return s;
    const words = s.split(/(\s+)/).map((w, i) => {
      const core = w.replace(/[^A-Za-z]/g, "");
      if (ACRONYMS.has(core.toUpperCase()) && core.length > 0) return w.replace(core, core.toUpperCase());
      return i === 0 ? w : w;
    });
    const joined = words.join("");
    return joined.charAt(0).toUpperCase() + joined.slice(1);
  }).join(" · ");
}
