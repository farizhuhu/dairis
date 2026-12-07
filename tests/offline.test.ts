import { spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Wi-Fi off on the Mock provider. The Playwright suite runs the whole stack under this guard; here the guard itself is
 * proven, and the web source is checked for external URLs (the built bundle is checked in tests/e2e/05-offline.spec.ts).
 */
const root = resolve(__dirname, "..");
const guard = join(root, "tests/support/network-guard.mjs");

function runUnderGuard(script: string) {
  const dir = mkdtempSync(join(tmpdir(), "guard-"));
  const log = join(dir, "guard.log");
  const r = spawnSync(process.execPath, ["--import", guard, "--input-type=module", "-e", script], {
    env: { ...process.env, NETWORK_GUARD_LOG: log, HTTP_PROXY: "", HTTPS_PROXY: "", http_proxy: "", https_proxy: "" },
    encoding: "utf8",
    timeout: 20_000,
  });
  const lines = existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : [];
  rmSync(dir, { recursive: true, force: true });
  return { ...r, lines };
}

describe("network guard", () => {
  it("refuses a connection to another machine and a DNS lookup for a public name", () => {
    const r = runUnderGuard(`
      import net from "node:net";
      const out = [];
      try { await fetch("https://example.com/"); out.push("fetch-ok"); } catch (e) { out.push("fetch:" + (e.cause?.message ?? e.message)); }
      await new Promise((res) => {
        try { const s = net.connect(443, "93.184.216.34"); s.on("error", (e) => { out.push("tcp:" + e.message); res(); }); s.on("connect", () => { out.push("tcp-ok"); s.destroy(); res(); }); }
        catch (e) { out.push("tcp:" + e.message); res(); }
      });
      console.log(JSON.stringify(out));
    `);
    expect(r.status).toBe(0);
    const out = JSON.parse(r.stdout.trim().split("\n").pop()!) as string[];
    expect(out.join(" ")).not.toMatch(/-ok/);
    expect(out.join(" ")).toContain("network guard");
    expect(r.lines.filter((l) => l.includes("BLOCKED")).length).toBeGreaterThanOrEqual(2);
  });

  it("allows loopback, including a fetch to a local server", async () => {
    const r = runUnderGuard(`
      import http from "node:http";
      const srv = http.createServer((q, s) => s.end("hello")).listen(0, "127.0.0.1");
      await new Promise((r) => srv.once("listening", r));
      const res = await fetch("http://127.0.0.1:" + srv.address().port + "/");
      console.log("body:" + (await res.text()));
      srv.close();
    `);
    expect(r.stderr).toBe("");
    expect(r.stdout).toContain("body:hello");
    expect(r.lines.filter((l) => l.includes("BLOCKED"))).toEqual([]);
  });
});

describe("web source", () => {
  it("references no external URLs (fonts and logos are local files)", () => {
    const files: string[] = [];
    const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) { if (f !== "node_modules" && f !== "dist") walk(p); } else if (/\.(tsx?|css|html)$/.test(f) && !/\.test\./.test(f)) files.push(p); } };
    walk(join(root, "apps/web/src"));
    files.push(join(root, "apps/web/index.html"));
    const hits: string[] = [];
    for (const f of files) {
      for (const m of readFileSync(f, "utf8").matchAll(/https?:\/\/[^\s"'`)<>\\]+/g)) {
        if (/^https?:\/\/(localhost|127\.0\.0\.1)([:/]|$)/.test(m[0]) || /^https?:\/\/www\.w3\.org\//.test(m[0])) continue;
        hits.push(`${f.replace(root + "/", "")}: ${m[0]}`);
      }
    }
    expect(hits).toEqual([]);
  });
});
