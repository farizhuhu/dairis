import type { ChatSummaryT } from "../../api/types";

/**
 * The turn arrow: a small round icon. Down in a pastel purple circle when the chat waits on the agent, up in a grey circle
 * when it waits on the customer. The API's `waitingOn` picks it; nothing here works out whose turn it is.
 * Only the glyph moves (see workbench.css). `plain` is for the filter buttons: the same drawing, no label, no motion.
 */
export const TURN_LABEL = { agent: "Waiting on you", customer: "Waiting on customer" } as const;

export function TurnArrow({ waitingOn, plain = false, size = 18 }: { waitingOn: ChatSummaryT["waitingOn"]; plain?: boolean; size?: number }) {
  if (!waitingOn) return null;
  const down = waitingOn === "agent";
  const label = TURN_LABEL[waitingOn];
  const a11y = plain ? { "aria-hidden": true as const } : { role: "img" as const, "aria-label": label, title: label };
  return (
    <span data-turn={waitingOn} {...a11y} style={{ flex: "none", display: "inline-flex", width: size, height: size, lineHeight: 0 }}>
      <svg aria-hidden="true" focusable="false" width={size} height={size} viewBox="0 0 18 18">
        <circle cx="9" cy="9" r="9" fill={down ? "#E6E0FA" : "#E3E3E8"} />
        <g className={plain ? "wb-turn-glyph" : `wb-turn-glyph wb-turn-${down ? "down" : "up"}`} fill="none" stroke={down ? "#5D3FD3" : "#58595B"} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          {down ? <path d="M9 4.5v8M5.5 9.2 9 12.7l3.5-3.5" /> : <path d="M9 13.5v-8M5.5 8.8 9 5.3l3.5 3.5" />}
        </g>
      </svg>
    </span>
  );
}
