import { useEffect, useRef, type ReactNode } from "react";
import type { Evaluation, MailboxReadResponse, SurveyItem } from "@dairis/contracts";
import "../shared/shared.css";
import "./survey.css";
import { useSession } from "../../api/session";
import { useEventStream } from "../../api/events";
import { navigate } from "../../router";
import { ScreenHeader } from "../../shell/ScreenHeader";
import { ApiBarConnected } from "../../shell/ApiBarConnected";
import { Button, StatusPill } from "../../ui";
import { PageTitle, Tile, Unavailable } from "../shared/Parts";
import { CARD_STYLE, isCriticalScore, pillTone } from "../shared/tone";
import { whenLabel } from "../shared/load";
import { SURVEY_COPY as C } from "./copy";
import { useSurvey } from "./useSurvey";

export function Survey() {
  const session = useSession();
  useEffect(() => { if (!session) navigate("/"); }, [session]);
  if (!session) return null;
  return <Screen agentId={session.agentId} token={session.token} />;
}

function Screen({ agentId, token }: { agentId: string; token: string }) {
  const s = useSurvey();
  const stream = useEventStream(token, agentId, s.onEvent);
  const { reload } = s;
  useEffect(() => { if (stream === "open") void reload(); }, [stream, reload]);

  const data = s.view.data;
  const aside = useRef<HTMLElement>(null);
  useEffect(() => { aside.current?.scrollTo?.({ top: 0 }); }, [s.selectedId]);
  const mailList = useRef<HTMLDivElement>(null);
  useEffect(() => { if (s.read) mailList.current?.scrollTo?.({ top: 0 }); }, [s.read]);
  const item = data?.items.find((i) => i.id === s.selectedId) ?? null;
  return (
    <div className="sv-root">
      <ScreenHeader />
      <PageTitle title={C.title} />
      {s.view.state === "unavailable" || (s.view.state === "error" && !data) ? (
        <div style={{ padding: 16 }}><Unavailable what="Survey insights" unavailable={s.view.state === "unavailable"} error={s.view.error} /></div>
      ) : !data ? (
        <div style={{ padding: 16, color: "var(--ink-muted)" }}>Loading surveys…</div>
      ) : (
        <>
          <div className="sv-tiles" aria-label="Survey results">
            {data.tiles.map((t) => <Tile key={t.key} label={t.label} value={t.value} note={t.note} />)}
          </div>
          <div className="sv-body">
            <nav aria-label="Survey mailbox" className="sv-col panel sv-mail">
              <div className="sv-mail-head">
                <h2>{C.mailbox}</h2>
                <Button onClick={() => void s.doRead()} disabled={s.reading || data.mailbox.unread === 0} style={{ borderRadius: 999, minHeight: 44, fontWeight: 700 }}>
                  {s.reading ? "Reading…" : data.mailbox.unread > 0 ? C.readMailbox : C.mailboxRead}
                </Button>
              </div>
              <div className="caption" style={{ padding: "6px 14px", borderBottom: "1px solid var(--line)" }}>
                {data.mailbox.unread > 0 ? `${data.mailbox.unread} unread in the survey mailbox` : "No unread replies in the survey mailbox"}
                {data.mailbox.lastReadAt ? ` · Last read ${whenLabel(data.mailbox.lastReadAt)}` : ""}
              </div>
              {s.note && <div role="alert" className="caption" style={{ padding: "6px 14px", color: "var(--status-alert-ink)", background: "var(--status-alert-bg)" }}>{s.note}</div>}
              <div className="sv-mail-list" ref={mailList}>
                {s.read && <ReadSummary read={s.read} />}
                {data.items.map((it) => {
                  const critical = isCriticalScore(it.insight?.score);
                  return (
                    <button key={it.id} type="button" className="sv-row" aria-pressed={it.id === s.selectedId} onClick={() => void s.select(it.id)}>
                      <span style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                        <strong style={{ fontSize: 15 }}>{it.customerName}</strong>
                        <span className="caption">{it.dateLabel}</span>
                      </span>
                      <span style={{ color: "var(--ink-muted)" }}>{it.topic}</span>
                      <span style={{ alignSelf: "flex-start" }}><StatusPill tone={pillTone(it.statusTone, critical)}>{it.statusLabel}</StatusPill></span>
                    </button>
                  );
                })}
              </div>
            </nav>

            <main className="sv-col panel sv-main">
              {item ? <Detail item={item} /> : <span style={{ color: "var(--ink-muted)" }}>No survey selected.</span>}
            </main>

            <aside ref={aside} aria-label="Caira insight" className="sv-col sv-aside">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
                <h2>{C.insightHeading}</h2>
                {item?.reply && <span className="caption">{C.insightCaption}</span>}
              </div>
              {item && <Cards item={item} approving={s.approving} approvedAt={s.approved?.evaluationId === item.evaluation?.id ? s.approved : null} onApprove={(id) => void s.approve(id)} />}
            </aside>
          </div>
        </>
      )}
      <ApiBarConnected stream={stream} />
    </div>
  );
}

function ReadSummary({ read }: { read: MailboxReadResponse }) {
  return (
    <div className="sv-read" role="status" aria-label={C.mailboxReadResult}>
      <strong style={{ fontSize: 14 }}>{C.mailboxReadResult}</strong>
      <span>Unread before {read.mailbox.unreadBefore} · After {read.mailbox.unreadAfter}{read.unmatched ? ` · Not matched ${read.unmatched}` : ""}</span>
      {read.replies.length === 0 && <span>No new replies were waiting.</span>}
      {read.replies.map((r) => (
        <span key={r.mailMessageId}><strong style={{ fontWeight: 600 }}>{r.customerName} · {r.ticketId} · Score {r.score}:</strong> {r.text}</span>
      ))}
      {read.insights.map((i) => (
        <span key={i.surveyId}>Insight created for {i.surveyId}: {i.sentiment} · {i.themes.join(" · ")}</span>
      ))}
      {read.evaluationsStarted.map((e) => (
        <span key={e.evaluationId}>Evaluation {e.evaluationId} started: {e.finding}{e.approvalRequired ? " · Approval required" : ""}</span>
      ))}
      {read.evaluationsStarted.length === 0 && read.replies.length > 0 && <span>No evaluation started.</span>}
    </div>
  );
}

function Detail({ item }: { item: SurveyItem }) {
  const held = item.status === "held";
  return (
    <>
      <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
        <h2 style={{ fontSize: 19 }}>{item.customerName} · {item.ticketId}</h2>
        <span style={{ fontSize: 14, color: "var(--ink-muted)" }}>{item.topic} · Survey {item.id}</span>
      </div>
      <div style={{ border: "1px solid var(--line)", borderRadius: 12, padding: "12px 14px", background: "var(--grey-100)", display: "flex", flexDirection: "column", gap: 6 }}>
        <span style={{ fontSize: 13, fontWeight: 700, color: "var(--ink-muted)" }}>{item.sentLabel ? `Survey email · ${item.sentLabel}` : "Survey email · not sent"}</span>
        <span style={{ whiteSpace: "pre-line" }}>
          {item.email ? `Subject: ${item.email.subject}\n\n${item.email.body}` : held ? (item.heldReason ?? C.captions.notSent) : C.captions.notSent}
        </span>
      </div>
      {item.reply ? (
        <div style={{ border: "1.5px solid var(--purple)", borderRadius: 12, padding: "12px 14px", background: "#fff", display: "flex", flexDirection: "column", gap: 6 }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: "var(--status-info-ink)" }}>Customer reply · {item.reply.receivedLabel}</span>
          <span style={{ whiteSpace: "pre-line", fontSize: 16 }}>{item.reply.text}</span>
        </div>
      ) : (
        <div style={{ border: "1.5px dashed var(--line)", borderRadius: 12, padding: 14, color: "var(--ink-muted)" }}>
          {held ? C.captions.nothingToRead : (item.waitingNote ?? C.captions.noReplyYet)}
        </div>
      )}
    </>
  );
}

type CardProps = { title: string; body: string; right?: string; rightNode?: ReactNode; tone?: keyof typeof CARD_STYLE; extra?: ReactNode };

function InsightCard({ title, body, right, rightNode, tone = "neutral", extra }: CardProps) {
  const st = CARD_STYLE[tone];
  return (
    <section className="sv-card" style={{ background: st.bg, border: `${st.width}px solid ${st.line}` }}>
      <h3><span>{title}</span>{rightNode ?? (right ? <span className="sv-rt">{right}</span> : null)}</h3>
      <p>{body}</p>
      {extra}
    </section>
  );
}

function Cards({ item, approving, approvedAt, onApprove }: { item: SurveyItem; approving: boolean; approvedAt: { approvedAt: string; approver: string } | null; onApprove: (evaluationId: string) => void }) {
  const K = C.cards;
  if (item.status === "held") return <InsightCard title={K.held} body={item.heldReason ?? C.captions.heldBody} right={C.captions.heldRight} tone="watch" />;
  if (!item.insight) return <InsightCard title={K.waiting} body={C.captions.waitingBody} right={C.captions.waitingRight} />;
  const ins = item.insight;
  const critical = isCriticalScore(ins.score);
  const scoreTone = pillTone(ins.tone, critical);
  const ev = item.evaluation;
  return (
    <>
      <InsightCard title={K.score} tone={scoreTone} body={`Score: ${ins.score} of 5\nSentiment: ${ins.sentiment}`}
        rightNode={critical ? <StatusPill tone={scoreTone}>{C.captions.lowestScore}</StatusPill> : undefined} right={C.captions.scoreRight} />
      {ev ? <EvaluationCards ev={ev} approving={approving} approvedAt={approvedAt} onApprove={onApprove} /> : (
        <InsightCard title={K.evaluationNot} body={item.evaluationNote ?? ""} right="Not triggered" />
      )}
      <InsightCard title={K.themes} body={ins.themes.join(" · ")} right={C.captions.themesRight} />
      <InsightCard title={K.effort} body={ins.effort.text} right={C.captions.effortRight} />
      <InsightCard title={K.link} body={item.caseLink.explanation ?? ""} right={item.caseLink.ticketId} />
      <InsightCard title={K.action} body={item.action ?? ""} tone={ins.tone === "negative" ? "watch" : "neutral"} />
    </>
  );
}

function EvaluationCards({ ev, approving, approvedAt, onApprove }: { ev: Evaluation; approving: boolean; approvedAt: { approvedAt: string; approver: string } | null; onApprove: (id: string) => void }) {
  const K = C.cards;
  const a = ev.approval;
  // A high-risk recommendation blocked until approved is the one very critical item: bold tone, and it blinks.
  const recTone = pillTone(a.tone, a.blocked);
  const approvedLine = a.status === "approved" ? `Approved ${whenLabel(approvedAt?.approvedAt ?? a.approvedAt)}${a.auditId ? " · Audit logged" : ""}` : null;
  return (
    <>
      <InsightCard title={`${K.evaluation} · ${ev.finding}`} body={ev.rationale} right={ev.id} tone="watch" />
      <InsightCard title={K.evidence} body={ev.evidenceLines.join("\n")} right={C.captions.evidenceRight} />
      <InsightCard title={K.confidence} body={ev.confidenceLines.join("\n")} right={ev.routeLabel} />
      <InsightCard title={K.recommendation} body={ev.recommendation ?? ""} tone={recTone}
        rightNode={<StatusPill tone={recTone} blink={a.blocked}>{a.label}</StatusPill>}
        extra={
          <>
            {a.blocked && <p style={{ fontWeight: 600, color: "var(--status-alert-ink)" }}>Blocked · Do not act on this recommendation until it is approved.</p>}
            {approvedLine && <p className="caption" style={{ fontWeight: 600 }}>{approvedLine}</p>}
            {a.canApprove && (
              <Button onClick={() => onApprove(ev.id)} disabled={approving} style={{ borderRadius: 999, fontWeight: 700, marginTop: 8 }}>
                {approving ? "Approving…" : C.approve}
              </Button>
            )}
          </>
        } />
      <InsightCard title={K.audit} body={ev.auditLines.join("\n")} right={C.captions.auditRight} />
    </>
  );
}
