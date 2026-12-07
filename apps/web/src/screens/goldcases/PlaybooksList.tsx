import { useEffect, useState } from "react";
import { getGoldTaxonomy, listPlaybooks } from "../../api/client";
import { Link } from "../../router";
import { StatusPill } from "../../ui";
import type { Can } from "./GoldCases";
import { Block, StatusPills } from "./parts";
import { STATUS_OPTIONS, dateLabel } from "./goldView";
import { useLoad } from "./useLoad";

export function PlaybooksList({ can, refreshKey }: { can: Can; refreshKey: number }) {
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [status, setStatus] = useState("");
  useEffect(() => { const t = setTimeout(() => setDebounced(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  const tax = useLoad(getGoldTaxonomy, "taxonomy");
  const list = useLoad(() => listPlaybooks({ q: debounced, categoryId, status }), `${debounced}|${categoryId}|${status}`, refreshKey);
  const items = list.data?.items ?? [];
  const filtered = !!(debounced || categoryId || status);
  return (
    <>
      <section className="gc-card" aria-label="Filters">
        <div className="gc-toolbar">
          <div className="gc-field" style={{ flex: "1 1 260px" }}>
            <label htmlFor="pb-q">Search Playbooks</label>
            <input id="pb-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by ID or title" />
          </div>
          <div className="gc-field" style={{ flex: "0 1 200px" }}>
            <label htmlFor="pb-cat">Category</label>
            <select id="pb-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">All Categories</option>
              {tax.data?.categories.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </div>
          <div className="gc-field" style={{ flex: "0 1 180px" }}>
            <label htmlFor="pb-status">Status</label>
            <select id="pb-status" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All Statuses</option>
              {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>
          {can.review && <Link to="/gold-cases/playbooks/new" style={{ textDecoration: "none" }}><span style={{ display: "inline-flex", alignItems: "center", minHeight: 44, padding: "0 18px", borderRadius: 8, background: "var(--purple)", color: "#fff", fontWeight: 600, fontSize: 15 }}>New Playbook</span></Link>}
        </div>
      </section>
      <section className="gc-card" aria-label="Playbooks" style={{ padding: 0, overflow: "hidden" }}>
        {list.state === "loading" && !list.data && <Block kind="loading" title="Loading Playbooks" />}
        {list.state === "error" && !list.data && <Block kind="error" title="Could Not Load Playbooks" text={list.error} onRetry={list.reload} />}
        {list.data && items.length === 0 && <Block kind="empty" title={filtered ? "No Playbooks Match" : "No Playbooks Yet"} text={filtered ? "Try a different search or clear a filter." : "A playbook is a short checklist built from approved Gold Cases."} />}
        {items.length > 0 && (
          <div style={{ overflowX: "auto" }}>
            <table className="gc-tbl">
              <caption className="sr-only">Playbooks</caption>
              <thead><tr><th scope="col">ID</th><th scope="col">Title</th><th scope="col">Category › Scenario</th><th scope="col">Status</th><th scope="col">Gold Cases</th><th scope="col">Steps</th><th scope="col">Submitted By</th><th scope="col">Approved By</th><th scope="col">Last Approved</th></tr></thead>
              <tbody>
                {items.map((p) => (
                  <tr key={p.id} data-pb={p.id}>
                    <td><Link to={`/gold-cases/playbooks/${p.id}`}>{p.id}</Link></td>
                    <td><Link to={`/gold-cases/playbooks/${p.id}`} style={{ fontWeight: 600 }}>{p.title}</Link></td>
                    <td>{p.categoryLabel} › {p.scenarioLabel}</td>
                    <td><StatusPills status={p.status} revisionPending={p.revisionPending} suspended={p.suspended} />{p.suspended && p.suspendedReason && <span className="caption" style={{ display: "block" }}>{p.suspendedReason}</span>}</td>
                    <td>{p.goldCaseIds.join(", ")}</td>
                    <td>{p.stepCount}{p.stpCandidateCount > 0 && <> <StatusPill tone="info">{`${p.stpCandidateCount} STP`}</StatusPill></>}</td>
                    <td>{p.submittedBy}</td>
                    <td>{p.approvedBy ?? "—"}</td>
                    <td>{dateLabel(p.lastApprovedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
