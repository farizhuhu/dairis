import { useState } from "react";
import type { z } from "zod";
import type { GoldWriteResponse, ReviewDecision, Withdraw } from "@dairis/contracts";
import type { ApiResult } from "../../api/client";
import { Button } from "../../ui";
import { Field } from "./parts";

type Fn<B> = (body: B) => Promise<ApiResult<GoldWriteResponse>>;

/**
 * Review controls. Approve and Return With Reason show only to the assigned reviewer; Withdraw only to reviewers on an approved item.
 * These checks only hide buttons. The API enforces who may decide and answers 403 with the reason, which is shown as given.
 */
export function ReviewActions({ pending, approved, assignedToMe, canReview, decide, withdraw, done }: {
  pending: boolean; approved: boolean; assignedToMe: boolean; canReview: boolean; decide: Fn<ReviewDecision>; withdraw: Fn<z.infer<typeof Withdraw>>; done: (message: string) => void;
}) {
  const [note, setNote] = useState("");
  const [wOpen, setWOpen] = useState(false);
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (go: () => Promise<ApiResult<GoldWriteResponse>>, message: string) => {
    setBusy(true); setError(null);
    const r = await go();
    setBusy(false);
    if (r.ok) { setNote(""); setWhy(""); setWOpen(false); done(message); } else setError(r.error);
  };

  const showDecide = pending && canReview && assignedToMe;
  const showWithdraw = approved && canReview;
  if (!showDecide && !showWithdraw) {
    return pending && canReview ? <p style={{ margin: 0, fontSize: 14 }} role="note">Only the assigned reviewer can decide this version.</p> : null;
  }
  return (
    <div className="gc-card" role="group" aria-label="Review Actions" style={{ background: "var(--purple-100)", borderColor: "var(--purple-200)" }}>
      {showDecide && (
        <>
          <Field label="Note or Reason" htmlFor="rv-note" hint="Optional when approving · Required when returning (at least 10 characters)">
            <textarea id="rv-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={600} />
          </Field>
          <div className="gc-row">
            <Button disabled={busy} onClick={() => void run(() => decide(note.trim() ? { decision: "approve", note: note.trim() } : { decision: "approve" }), "Approved")}>Approve</Button>
            <Button variant="secondary" disabled={busy || note.trim().length < 10} onClick={() => void run(() => decide({ decision: "return", reason: note.trim() }), "Returned")}>Return With Reason</Button>
          </div>
        </>
      )}
      {showWithdraw && (
        <>
          {!wOpen ? <div className="gc-row"><Button variant="secondary" onClick={() => setWOpen(true)}>Withdraw</Button><span className="caption">Withdrawing removes it from Agent Assist at once</span></div> : (
            <>
              <Field label="Reason for Withdrawing" htmlFor="rv-why" hint="At least 10 characters. It is kept in the history.">
                <textarea id="rv-why" rows={2} value={why} onChange={(e) => setWhy(e.target.value)} maxLength={600} />
              </Field>
              <div className="gc-row">
                <Button disabled={busy || why.trim().length < 10} onClick={() => void run(() => withdraw({ reason: why.trim() }), "Withdrawn")}>Confirm Withdraw</Button>
                <Button variant="ghost" onClick={() => setWOpen(false)}>Cancel</Button>
              </div>
            </>
          )}
        </>
      )}
      {error && <span role="alert" className="gc-err">{error}</span>}
    </div>
  );
}
