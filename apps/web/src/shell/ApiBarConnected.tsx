import { ApiBar } from "../ui";
import { useLastCall, useLastEvent } from "../api/lastCall";
import type { StreamState } from "../api/events";

const STREAM: Record<StreamState, string> = { connecting: "Connecting", open: "Live", retrying: "Reconnecting" };

/** The API bar at the foot of every screen: last call and response, plus the live-event state when a stream is open. */
export function ApiBarConnected({ stream }: { stream?: StreamState }) {
  const last = useLastCall();
  const ev = useLastEvent();
  return (
    <div style={{ display: "flex", alignItems: "stretch", background: "var(--grey-100)", borderTop: "1px solid var(--line)" }}>
      <div style={{ flex: 1, minWidth: 0, display: "flex" }}>
        <div style={{ flex: 1, minWidth: 0 }}><ApiBar last={last} /></div>
      </div>
      {stream && (
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8, padding: "0 16px", fontSize: 13, color: "var(--ink-muted)", whiteSpace: "nowrap", borderTop: "1px solid var(--line)" }}>
          <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: "50%", background: stream === "open" ? "var(--status-ok-strong)" : "var(--status-watch-strong)" }} />
          Events · {STREAM[stream]}{ev ? ` · Last: ${ev}` : ""}
        </span>
      )}
    </div>
  );
}
