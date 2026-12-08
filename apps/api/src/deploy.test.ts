import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { buildApp, type App, type BuildOptions } from "./app.js";
import { freshDb } from "./testing.js";

/** The hosted demo (Dockerfile, docker-compose.deploy.yml): one port serves the web app and the API. */
const dist = mkdtempSync(join(tmpdir(), "dairis-web-"));
writeFileSync(join(dist, "index.html"), "<!doctype html><title>Airis</title>");
writeFileSync(join(dist, "app.js"), "console.log('airis')");
afterAll(() => rmSync(dist, { recursive: true, force: true }));

let app: App | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});
const make = async (opts: Partial<BuildOptions>) => {
  const { db, sqlite } = freshDb();
  app = await buildApp({ db, sqlite, env: { AI_PROVIDER: "mock", CHAT_REMINDERS: "off", SMTP_HOST: "" }, ...opts });
  return app;
};

describe("serving the built web app", () => {
  it("serves files, falls back to index.html for app routes, and keeps /v1 404s as JSON", async () => {
    const a = await make({ webDistDir: dist });
    const home = await a.inject("/");
    expect(home.statusCode).toBe(200);
    expect(home.body).toContain("<title>Airis</title>");
    expect((await a.inject("/app.js")).body).toContain("airis");
    const deep = await a.inject("/chats/abc");
    expect(deep.statusCode).toBe(200);
    expect(deep.headers["content-type"]).toContain("text/html");
    const missingApi = await a.inject("/v1/nope");
    expect(missingApi.statusCode).toBe(404);
    expect(missingApi.json()).toEqual({ error: "Not found" });
    expect((await a.inject("/v1/meta")).json()).toMatchObject({ dataMode: "simulated" });
  });

  it("keeps unknown routes as JSON 404s when no web app is served", async () => {
    const a = await make({});
    expect((await a.inject("/chats/abc")).statusCode).toBe(404);
  });

  it("refuses to start with a web folder that has no index.html", async () => {
    const { db, sqlite } = freshDb();
    await expect(buildApp({ db, sqlite, env: { AI_PROVIDER: "mock" }, webDistDir: join(tmpdir(), "dairis-missing") })).rejects.toThrow("index.html");
    sqlite.close();
  });
});
