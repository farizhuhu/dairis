import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { GUARD_LOG, SCRATCH } from "./helpers";

/**
 * Wi-Fi off, Mock provider. The whole run above executed with a dead HTTP(S) proxy and a network guard preloaded into the
 * API, simulator, fake Mailpit, web dev server and db reset (tests/support/network-guard.mjs). The browser side is checked
 * in every spec (no request to a host other than this machine). Here: the guard log, and the built web app.
 */
test("No Node process on the stack tried to leave this machine", () => {
  expect(existsSync(GUARD_LOG), "the guard wrote its log").toBe(true);
  const log = readFileSync(GUARD_LOG, "utf8").trim().split("\n");
  const pids = new Set(log.filter((l) => l.includes("guard active")).map((l) => l.match(/pid=(\d+)/)![1]));
  console.log(`network guard active in ${pids.size} processes; ${log.filter((l) => l.includes("BLOCKED")).length} blocked attempts`);
  expect(pids.size, "guard loaded in the API, simulator, Mailpit and web processes").toBeGreaterThanOrEqual(4);
  expect(log.filter((l) => l.includes("BLOCKED")), "outbound attempts").toEqual([]);
});

test("The built web app references no external URLs and ships its fonts", () => {
  const out = join(SCRATCH, "dist-offline");
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  execFileSync("pnpm", ["-s", "--filter", "@dairis/web", "exec", "vite", "build", "--outDir", out, "--emptyOutDir"], { stdio: "pipe", env: { ...process.env, NODE_OPTIONS: "" } });

  const files: string[] = [];
  const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : files.push(p); } };
  walk(out);
  const fonts = files.filter((f) => /\.(woff2?|ttf|otf)$/.test(f));
  expect(fonts.length, "Source Sans Pro files are in the build").toBeGreaterThan(0);

  const urls = new Set<string>();
  for (const f of files.filter((f) => /\.(js|css|html|svg|json|webmanifest)$/.test(f))) {
    for (const m of readFileSync(f, "utf8").matchAll(/(?:https?:)?\/\/[A-Za-z0-9.-]+\.[A-Za-z]{2,}[^\s"'`)<>\\]*|https?:\/\/[^\s"'`)<>\\]+/g)) urls.add(m[0]);
  }
  // Allowed: this machine, XML namespace identifiers (never fetched), and React's error-decoder text in its production build (a string, never fetched)
  const allowed = [/^https?:\/\/(localhost|127\.0\.0\.1)([:/]|$)/, /^https?:\/\/www\.w3\.org\//, /^https?:\/\/react\.dev\/errors/, /^https?:\/\/reactjs\.org\/docs\/error-decoder/];
  const external = [...urls].filter((u) => !allowed.some((a) => a.test(u)));
  console.log(`dist URL-like strings: ${[...urls].join(" | ") || "none"}`);
  expect(external, "external URLs in the built app").toEqual([]);

  const css = files.filter((f) => f.endsWith(".css")).map((f) => readFileSync(f, "utf8")).join("\n");
  expect(css).toContain("@font-face");
  expect(css).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
  expect(readFileSync(join(out, "index.html"), "utf8")).not.toMatch(/<(script|link)[^>]+(src|href)="https?:\/\//);
});
