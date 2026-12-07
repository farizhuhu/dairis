import type { ReactNode } from "react";
import type { AirisPanel, Journey } from "@dairis/contracts";
import airisLogo from "../../brand/logos/Airis_Logo_Colour.png";
import { StatusPill, sentenceCase, titleCase, type Tone } from "../../ui";
import { caseActionLabel, intentLabel } from "./labels";
import { TONE_STYLE, emotionTone, toneOf } from "./tone";
import type { Loadable } from "./useWorkbench";

function Card({ title, right, tone = "neutral", children }: { title: string; right?: ReactNode; tone?: Tone; children?: ReactNode }) {
  const t = TONE_STYLE[tone];
  return (
    <section style={{ margin: "0 18px", background: t.bg, border: `1.5px solid ${t.line}`, borderRadius: 14, padding: "10px 16px", fontSize: 14.5, color: "var(--ink)" }}>
      <h2 style={{ margin: 0, fontSize: 16, lineHeight: "24px", fontWeight: 700, display: "flex", flexWrap: "wrap", columnGap: 8, rowGap: 2, alignItems: "center", justifyContent: "space-between", color: "var(--ink)" }}>
        <span>{titleCase(title)}</span>
        {right !== undefined && right !== null && right !== "" && (typeof right === "string"
          ? <span style={{ fontSize: 13, fontWeight: 600, color: "var(--ink-muted)", textAlign: "right", whiteSpace: "nowrap" }}>{right}</span>
          : <span style={{ flex: "none" }}>{right}</span>)}
      </h2>
      {children && <div style={{ margin: "6px 0 0", whiteSpace: "pre-line" }}>{children}</div>}
    </section>
  );
}

/** "2026-12-02" reads as "2 Dec"; any other date text from the API is shown as given. */
const shortDate = (d: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d);
  return m ? `${Number(m[3])} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m[2]) - 1]}` : d;
};
const pct = (n: number) => `${Math.round(n * 100)}%`;

function CaseAndJourney({ journey }: { journey: Loadable<Journey> }) {
  if (journey.state === "unavailable") return <Card title="Customer Journey" right="Not available yet" />;
  if (journey.state !== "ready" || !journey.data) return <Card title="Customer Journey" right={journey.state === "error" ? "Could not load" : "Loading"} />;
  const j = journey.data;
  const cc = j.caseCheck;
  return (
    <>
      {cc && (
        <Card title={`Case Check · ${cc.verdict}`} tone={toneOf(cc.tone)} right={`Confidence ${pct(cc.confidence)}`}>
          <ul style={{ margin: 0, paddingLeft: 18 }}>{cc.reasons.map((r, i) => <li key={i}>{sentenceCase(r)}</li>)}</ul>
          {cc.linkedTicket && <div style={{ marginTop: 4 }}>Linked ticket: <strong>{cc.linkedTicket}</strong></div>}
        </Card>
      )}
      <Card title="Customer Journey" right={j.headline ?? ""}>
        <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8, whiteSpace: "normal" }}>
          {j.contacts.map((c) => (
            <li key={c.id} style={{ display: "flex", gap: 10 }}>
              <span aria-hidden="true" style={{ flex: "none", width: 8, height: 8, borderRadius: "50%", background: "var(--purple)", marginTop: 7 }} />
              <span><strong>{shortDate(c.date)}</strong> · {c.channel}{c.ticketId ? ` · ${c.ticketId}` : ""}<br /><span style={{ color: "var(--ink-muted)" }}>{c.summary}</span></span>
            </li>
          ))}
          {j.today && (
            <li style={{ display: "flex", gap: 10 }}>
              <span aria-hidden="true" style={{ flex: "none", width: 8, height: 8, borderRadius: "50%", background: "var(--status-ok-strong)", marginTop: 7 }} />
              <span><strong>Today</strong> · WhatsApp{j.today.summary ? <><br /><span style={{ color: "var(--ink-muted)" }}>{j.today.summary}</span></> : null}</span>
            </li>
          )}
        </ol>
      </Card>
    </>
  );
}

export function AirisColumn({ chatSelected, panel, journey }: { chatSelected: boolean; panel: Loadable<AirisPanel>; journey: Loadable<Journey> }) {
  const p = panel.data;
  const abuseCritical = !!p?.abuse && (p.abuse.warnings >= 2 || p.closed?.reason === "abuse_policy");
  return (
    <aside aria-label="Airis" className="wb-col" style={{ background: "#E9E9EE", borderLeft: "1px solid var(--line)", display: "flex", flexDirection: "column", gap: 10, paddingBottom: 12 }}>
      <div style={{ background: "#fff", padding: "12px 18px", display: "flex", gap: 14, alignItems: "center", borderBottom: "1px solid var(--line)" }}>
        <img src={airisLogo} alt="Airis" style={{ height: 34, width: "auto" }} />
        <span style={{ fontSize: 14, color: "var(--ink-muted)" }}>{chatSelected ? "Reading this chat and checking every message" : "Waiting for a chat"}</span>
      </div>
      {chatSelected && panel.state === "loading" && <Card title="Airis Panel" right="Loading" />}
      {chatSelected && panel.state === "unavailable" && <Card title="Airis Panel" right="Not available yet">Airis checks for this chat appear here once the live logic is switched on.</Card>}
      {chatSelected && panel.state === "error" && !p && <Card title="Airis Panel" right="Could not load" />}
      {p && (
        <>
          {p.ticketDraft && <Card title="Ticket · Airis Draft" tone="ok" right={p.closed ? "Saved" : "Draft"}>{p.ticketDraft}</Card>}
          {p.abuse && (
            <Card title={`Abuse Intervention · ${p.abuse.title}`} tone={abuseCritical ? "critical" : p.abuse.warnings >= 1 ? "alert" : "watch"}
              right={<StatusPill tone={abuseCritical ? "critical" : p.abuse.warnings >= 1 ? "alert" : "watch"} blink={abuseCritical}>{p.abuse.status}</StatusPill>}>
              {p.abuse.detail}{p.abuse.incidentId ? `\nIncident: ${p.abuse.incidentId}` : ""}
            </Card>
          )}
          {p.support && (
            <Card title="Agent Support Check" tone="critical" right={<StatusPill tone="critical" blink>Supervisor alerted</StatusPill>}>{p.support}</Card>
          )}
          {p.closed && (
            <Card title="Chat Closed" tone="neutral" right={p.closed.label}>
              {[p.closed.caseAction && `Case: ${caseActionLabel(p.closed.caseAction)}`, p.closed.ticketId && `Ticket: ${p.closed.ticketId}`, p.closed.linkedTicket && `Linked to: ${p.closed.linkedTicket}`, p.closed.incidentId && `Incident: ${p.closed.incidentId}`].filter(Boolean).join("\n")}
            </Card>
          )}
          {p.surveyOnClose && <Card title="Caira Survey" tone={toneOf(p.surveyOnClose.tone)} right={p.surveyOnClose.status}>{p.surveyOnClose.explanation}</Card>}
        </>
      )}
      {chatSelected && <CaseAndJourney journey={journey} />}
      {p && (
        <>
          {p.handover && (
            <Card title="Handover Summary">{`Path: ${p.handover.path}\nSummary: ${p.handover.summary}\nIntent: ${intentLabel(p.handover.intent)}\nLanguage: ${p.handover.language}`}</Card>
          )}
          <Card title="Identity Verification" tone={!p.verification.required ? "neutral" : p.verification.verified ? "ok" : "watch"} right={`${p.verification.passed} of ${p.verification.of}`}>
            {!p.verification.required ? "No identity check needed for this request." : p.verification.verified ? "Verified by Airis. The agent sees the result, never the answers." : "Waiting for the customer to pass three approved questions."}
          </Card>
          {p.task && <Card title="Tasks" tone={p.verification.verified || p.closed ? "ok" : "watch"}>{`${p.task.title}\n${p.task.detail}`}</Card>}
          {p.suggestedReply && <Card title="Advice for You" tone="watch">{`Suggested Reply\n${p.suggestedReply}`}</Card>}
          {p.scenario && <Card title="Scenario Identified" tone="ok" right={pct(p.scenario.confidence)}>{`${p.scenario.name}\nAiris names a scenario once confidence reaches 85%.`}</Card>}
          <Card title="Emotion Trend" right={p.emotion ? <StatusPill tone={emotionTone(p.emotion)}>{p.emotion}</StatusPill> : "Not read yet"} />
        </>
      )}
    </aside>
  );
}
