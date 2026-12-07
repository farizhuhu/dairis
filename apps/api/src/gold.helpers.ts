import type { LightMyRequestResponse } from "fastify";
import { eq } from "drizzle-orm";
import { schema } from "@dairis/db";
import type { App } from "./app.js";
import { useWorkbenchApp } from "./workbench.helpers.js";

/** A signed-in demo person with small request helpers (Bearer token). */
export interface Signed {
  id: string;
  token: string;
  get: (url: string) => Promise<LightMyRequestResponse>;
  post: (url: string, payload?: unknown) => Promise<LightMyRequestResponse>;
}

export async function signIn(app: App, id: string): Promise<Signed> {
  const r = await app.inject({ method: "POST", url: "/v1/auth/demo", payload: { mode: "simulator", agentId: id } });
  const token = (r.json() as { token: string }).token;
  const headers = { authorization: `Bearer ${token}` };
  return {
    id,
    token,
    get: (url) => app.inject({ method: "GET", url, headers }),
    post: (url, payload) => app.inject({ method: "POST", url, headers, payload: (payload ?? {}) as object }),
  };
}

/** The workbench harness plus the three demo people, signed in. */
export function useGoldApp() {
  const wb = useWorkbenchApp();
  const people = async () => ({ chiew: await signIn(wb.app, "chiew"), aisyah: await signIn(wb.app, "aisyah"), daniel: await signIn(wb.app, "daniel") });
  // The harness exposes app and events as getters (a new app per test), so they must stay getters here.
  const { app: _app, events: _events, ...rest } = wb;
  return {
    ...rest,
    get app() {
      return wb.app;
    },
    get events() {
      return wb.events;
    },
    people,
    auditRows: (target: string) => wb.app.ctx.db.select().from(schema.auditEvents).where(eq(schema.auditEvents.target, target)).all(),
  };
}

export const goldBody = (o: Record<string, unknown> = {}) => ({
  sourceType: "resolved_case",
  sourceRef: "DEMO-102841",
  categoryId: "broadband",
  scenarioId: "intermittent-connection",
  title: "Router Restart First: Then Check the Line Lights",
  recommendedHandling: "Ask the customer to restart the router.\nCheck the line lights with the customer.",
  appliesWhen: "A customer reports the connection dropping.",
  exampleContent: null,
  exampleFileName: null,
  highlights: [] as string[],
  reviewerNotes: null,
  teamScope: ["Kirana Care EN"],
  identifiersRemoved: true,
  ...o,
});

/** GoldCaseContent for a revision (no source fields). */
export const revisionBody = (o: Record<string, unknown> = {}) => {
  const { sourceType: _t, sourceRef: _r, ...rest } = goldBody(o);
  return rest;
};

export const pbBody = (o: Record<string, unknown> = {}) => ({
  categoryId: "broadband",
  scenarioId: "intermittent-connection",
  title: "Intermittent Connection Check",
  goldCaseIds: ["GC-1003", "GC-1004"],
  appliesWhen: "The connection drops on all devices.",
  verify: [{ id: "v1", text: "Identity verified", signal: { kind: "identity_verified" } }],
  steps: [
    { id: "s1", text: "Run a line test from the Fibre tools", kind: "step", branches: [], signal: { kind: "agent_said", any: ["line test"] }, stpCandidate: false, stpNote: null },
    {
      id: "s2",
      text: "Act on the line test result",
      kind: "decision",
      branches: [
        { when: "The line test passes", then: "Reset the line remotely", goldCaseIds: ["GC-1003"] },
        { when: "The line test shows a fault", then: "Book a technician", goldCaseIds: ["GC-1004"] },
      ],
      signal: { kind: "agent_confirms" },
      stpCandidate: false,
      stpNote: null,
    },
  ],
  escalateWhen: "Escalate to Network Operations if the test cannot run.",
  closeWhen: "Close as Resolved once the customer confirms.",
  teamScope: ["Kirana Care EN"],
  ...o,
});
