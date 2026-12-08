import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import original from "../../brand/moods/moods.json";
import clear from "../../brand/moods-clear/moods.json";

type Entry = { file: string; ms: number };
type Manifest = { order: string[]; loops: Record<string, Entry>; transitions: Record<string, Entry>; stills: Record<string, string> };
const O = original as unknown as Manifest;
const C = clear as unknown as Manifest;
const at = (rel: string) => fileURLToPath(new URL(`../../brand/moods-clear/${rel}`, import.meta.url));

describe("see-through mood files (tools/clear-moods.py)", () => {
  it("cover every loop, transition and still of the supplied set, with the same play lengths", () => {
    expect(C.order).toEqual(O.order);
    expect(Object.keys(C.loops)).toEqual(Object.keys(O.loops));
    expect(Object.keys(C.transitions)).toEqual(Object.keys(O.transitions));
    expect(Object.keys(C.transitions)).toHaveLength(72);
    for (const k of Object.keys(O.loops)) expect(C.loops[k].ms).toBe(O.loops[k].ms);
    for (const k of Object.keys(O.transitions)) expect(C.transitions[k].ms).toBe(O.transitions[k].ms);
  });

  it("point at files that exist: animated WebP for loops and transitions, PNG for stills", () => {
    for (const e of [...Object.values(C.loops), ...Object.values(C.transitions)]) {
      expect(e.file).toMatch(/\.webp$/);
      expect(existsSync(at(e.file)), e.file).toBe(true);
    }
    for (const f of Object.values(C.stills)) expect(existsSync(at(f)), f).toBe(true);
  });
});
