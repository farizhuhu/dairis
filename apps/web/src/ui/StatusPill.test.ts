import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { StatusPill } from "./StatusPill";

const html = (...children: (string | number)[]) => renderToStaticMarkup(createElement(StatusPill, { tone: "watch", children: children.length === 1 ? children[0] : children }));

describe("StatusPill", () => {
  it("renders text labels in Title Case", () => {
    expect(html("Supervisor alerted")).toContain(">Supervisor Alerted<");
    expect(html("Waiting for customer")).toContain(">Waiting for Customer<");
  });
  it("keeps camel-case words and codes", () => {
    expect(html("WhatsApp")).toContain(">WhatsApp<");
    expect(html("DEMO-104240")).toContain(">DEMO-104240<");
    expect(html("EV-2041")).toContain(">EV-2041<");
    expect(html("sent by email")).toContain(">Sent by Email<");
  });
  it("cases joined text children and keeps the seconds unit", () => {
    expect(html("Hides in ", 3, " s")).toContain(">Hides in 3 s<");
  });
});
