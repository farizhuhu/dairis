import type { ReactNode } from "react";
import type { AgentBrief, AirisPanel } from "@dairis/contracts";
import { ArrowIcon, BookIcon, CheckCircleIcon, DocIcon, LayersIcon, SwapIcon, TargetIcon } from "./assistIcons";
import { intentLabel } from "../workbench/labels";
import { StatusPill, type Tone } from "../../ui";

const ticketTone = (status: string): Tone => { const k = status.toLowerCase(); return k === "resolved" ? "ok" : k === "disputed" ? "alert" : k === "open" ? "watch" : "neutral"; };

const Row = ({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) => (
  <div className="ab-line">{icon}<span><strong>{label}</strong> · {children}</span></div>
);

/**
 * The Agent Brief at the top of the Airis column: Now, So Far, Next, the recommended article and playbook, and the Handover Summary.
 * Every word comes from AirisPanel.brief and AirisPanel.handover; this component only lays them out.
 */
export function AgentBriefCard({ brief, handover, updated, timelineOpen, onToggleTimeline, onOpenArticle, onOpenPlaybook, children }: {
  brief: AgentBrief | null | undefined; handover: AirisPanel["handover"]; updated: boolean; timelineOpen: boolean;
  onToggleTimeline: () => void; onOpenArticle: (id: string) => void; onOpenPlaybook: (id: string) => void; children?: ReactNode;
}) {
  const pb = brief?.playbook ?? null;
  const art = brief?.article ?? null;
  return (
    <section aria-label="Agent Brief" className="ab-card">
      <div className="ab-head"><DocIcon color="#1C1748" size={22} /><h2>Agent Brief</h2></div>
      <div className="ab-body">
        {brief && (
          <>
            <Row icon={<TargetIcon />} label="Now">{brief.now}</Row>
            <Row icon={<CheckCircleIcon />} label="So Far">{brief.soFar.length ? brief.soFar.join(" · ") : "Nothing yet"}</Row>
            <Row icon={<ArrowIcon />} label="Next">{brief.next?.text ?? "Nothing waiting"}</Row>
            {(art || pb) && <hr style={{ border: 0, borderTop: "1px solid var(--line)", margin: "2px 0" }} />}
            {art && (
              <div className="ab-box" data-row="article">
                <BookIcon />
                <div><strong>Recommended Knowledge Article</strong><span>{art.title}</span></div>
                <button type="button" className="ab-pill ab-pill-outline" onClick={() => onOpenArticle(art.id)}>Open Article</button>
              </div>
            )}
            {pb && (
              <div className="ab-box" data-row="playbook">
                <LayersIcon />
                <div>
                  <strong>Recommended Playbook{updated && <span className="ab-updated" role="status">Updated</span>}</strong>
                  <span>{pb.title}</span>
                  <span className="caption">{pb.goldCaseCount} Approved Gold {pb.goldCaseCount === 1 ? "Case" : "Cases"}</span>
                </div>
                <button type="button" className="ab-pill ab-pill-solid" onClick={() => onOpenPlaybook(pb.playbookId)}>Open Playbook</button>
              </div>
            )}
          </>
        )}
        {handover && (
          <>
            <hr style={{ border: 0, borderTop: "1px solid var(--line)", margin: "2px 0" }} />
            <div className="ab-line" aria-label="Handover Summary" role="group">
              <SwapIcon />
              <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                <strong>Handover Summary</strong>
                <span>Path: {handover.path}</span>
                <span>Summary: {handover.summary}</span>
                <span>Intent: {intentLabel(handover.intent)}</span>
                <span>Language: {handover.language}</span>
                {handover.openTickets.length > 0 && (
                  <span data-row="open-tickets" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                    <span>Open Tickets:</span>
                    {handover.openTickets.map((t) => (
                      <span key={t.id} style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}><strong>{t.id}</strong> · {t.title} <StatusPill tone={ticketTone(t.status)}>{t.status}</StatusPill></span>
                    ))}
                  </span>
                )}
                {handover.lastConversation && <span data-row="last-conversation">Last Conversation: {handover.lastConversation}</span>}
              </div>
            </div>
            <button type="button" className="ab-link" aria-expanded={timelineOpen} onClick={onToggleTimeline}>{timelineOpen ? "Hide Full Timeline" : "View Full Timeline"}</button>
          </>
        )}
        {children}
      </div>
    </section>
  );
}
