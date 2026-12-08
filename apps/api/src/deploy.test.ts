import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { buildApp, type App, type BuildOptions } from "./app.js";
import { freshDb } from "./testing.js";

/** The hosted demo (Dockerfile, docker-compose.deploy.yml): one port for the web app and the API, behind an optional password. */
const basic = (user: string, pass: string) => `Basic ${Buffer.from(`${user}:${pass}`).toString("base64")}`;
// Requests through the tunnel reach the container from Docker's network, not loopback.
const remote = { remoteAddress: "172.18.0.1" };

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

describe("demo password gate", () => {
  it("is off when no password is set", async () => {
    const a = await make({});
    expect((await a.inject({ url: "/v1/meta", ...remote })).statusCode).toBe(200);
  });

  it("asks remote visitors for basic auth and leaves /health open for the container check", async () => {
    const a = await make({ demoPassword: "s3cret" });
    const denied = await a.inject({ url: "/v1/meta", ...remote });
    expect(denied.statusCode).toBe(401);
    expect(denied.headers["www-authenticate"]).toContain("Basic");
    expect((await a.inject({ url: "/v1/meta", headers: { authorization: basic("demo", "wrong") }, ...remote })).statusCode).toBe(401);
    expect((await a.inject({ url: "/v1/meta", headers: { authorization: basic("demo", "s3cret") }, ...remote })).statusCode).toBe(200);
    expect((await a.inject({ url: "/health", ...remote })).statusCode).toBe(200);
  });

  it("lets the simulator in the same container call the API without the password", async () => {
    const a = await make({ demoPassword: "s3cret" });
    expect((await a.inject({ url: "/v1/meta", remoteAddress: "127.0.0.1" })).statusCode).toBe(200);
  });

  it("keeps the demo sign-in working behind the gate", async () => {
    const a = await make({ demoPassword: "s3cret" });
    const res = await a.inject({ method: "POST", url: "/v1/auth/demo", payload: { mode: "simulator" }, headers: { authorization: basic("demo", "s3cret") }, ...remote });
    expect(res.statusCode).toBe(200);
    expect(res.headers["set-cookie"]).toContain("airis_session=");
  });
});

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
