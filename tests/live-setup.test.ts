import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { hashPassword as apiHash, verifyPassword } from "../apps/api/src/auth/livePassword.js";

/** pnpm live:setup (scripts/live-setup.mjs), run with stdin instead of a terminal. Throwaway password; nothing real is written. */
const script = resolve(__dirname, "../scripts/live-setup.mjs");
const PASSWORD = "throwaway-setup-pass-7";

let dir = "";
afterEach(() => dir && rmSync(dir, { recursive: true, force: true }));

function run(input: string, existing?: string) {
  dir = mkdtempSync(join(tmpdir(), "live-setup-"));
  const file = join(dir, ".env");
  if (existing !== undefined) writeFileSync(file, existing);
  const r = spawnSync(process.execPath, [script, "--env", file], { input, encoding: "utf8", timeout: 20_000 });
  let text = "";
  try {
    text = readFileSync(file, "utf8");
  } catch {
    // not written
  }
  return { ...r, file, text, value: (key: string) => text.split("\n").find((l) => l.startsWith(`${key}=`))?.slice(key.length + 1) };
}

describe("live:setup", () => {
  it("writes the three keys, and the hash it writes verifies for the password only", () => {
    const r = run(`demo-owner\n${PASSWORD}\n${PASSWORD}\n`);
    expect(r.status).toBe(0);
    expect(r.value("LIVE_PRODUCTION_ENABLED")).toBe("true");
    expect(r.value("LIVE_USERNAME")).toBe("demo-owner");
    const hash = r.value("LIVE_PASSWORD_HASH")!;
    expect(hash).toMatch(/^scrypt\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
    expect(verifyPassword(PASSWORD, hash)).toBe(true);
    expect(verifyPassword("not-the-password", hash)).toBe(false);
    // The API's own hashing writes the same format.
    expect(apiHash(PASSWORD)).toMatch(/^scrypt\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
  });

  it("never prints or stores the password, and keeps the file private", () => {
    const r = run(`demo-owner\n${PASSWORD}\n${PASSWORD}\n`);
    expect(r.stdout + r.stderr).not.toContain(PASSWORD);
    expect(r.text).not.toContain(PASSWORD);
    expect(statSync(r.file).mode & 0o077).toBe(0);
  });

  it("keeps every other line, replaces the live keys in place and adds missing ones", () => {
    const before = ["# my settings", "API_PORT=4000", "ANTHROPIC_API_KEY=sk-test-placeholder", "LIVE_PRODUCTION_ENABLED=false", "LIVE_USERNAME=", "", "SIM_PORT=4100", ""].join("\n");
    const r = run(`demo-owner\n${PASSWORD}\n${PASSWORD}\n`, before);
    expect(r.status).toBe(0);
    const lines = r.text.split("\n");
    for (const keep of ["# my settings", "API_PORT=4000", "ANTHROPIC_API_KEY=sk-test-placeholder", "", "SIM_PORT=4100"]) expect(lines).toContain(keep);
    expect(lines.filter((l) => l.startsWith("LIVE_PRODUCTION_ENABLED="))).toEqual(["LIVE_PRODUCTION_ENABLED=true"]);
    expect(lines.filter((l) => l.startsWith("LIVE_USERNAME="))).toEqual(["LIVE_USERNAME=demo-owner"]);
    expect(lines.filter((l) => l.startsWith("LIVE_PASSWORD_HASH="))).toHaveLength(1);
    // The replaced lines stay where they were.
    expect(lines.indexOf("LIVE_PRODUCTION_ENABLED=true")).toBe(lines.indexOf("ANTHROPIC_API_KEY=sk-test-placeholder") + 1);
  });

  it("running again replaces the hash and leaves one line per key", () => {
    const first = run(`demo-owner\n${PASSWORD}\n${PASSWORD}\n`);
    const second = run(`demo-owner\nanother-throwaway-8\nanother-throwaway-8\n`, first.text);
    expect(second.text.split("\n").filter((l) => l.startsWith("LIVE_PASSWORD_HASH="))).toHaveLength(1);
    expect(verifyPassword("another-throwaway-8", second.value("LIVE_PASSWORD_HASH"))).toBe(true);
    expect(verifyPassword(PASSWORD, second.value("LIVE_PASSWORD_HASH"))).toBe(false);
  });

  it("saves nothing when the passwords differ, are too short or the username is empty", () => {
    for (const input of [`demo-owner\n${PASSWORD}\ndifferent-one-1\n`, `demo-owner\nshort\nshort\n`, `\n${PASSWORD}\n${PASSWORD}\n`]) {
      const r = run(input, "API_PORT=4000\n");
      expect(r.status).toBe(1);
      expect(r.text).toBe("API_PORT=4000\n");
      expect(r.stdout + r.stderr).not.toContain(PASSWORD);
    }
  });
});
