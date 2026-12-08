import { useState, type CSSProperties } from "react";
import airisWhite from "../brand/logos/Airis_Logo_White.png";
import daythreeWhite from "../brand/logos/Daythree_Logo_White.png";
import daisyLogo from "../brand/logos/Daisy_Logo_Colour_Stroke_Matched.png";
import { signInDemo, signInLive } from "../api/client";
import { setSession } from "../api/session";
import { navigate } from "../router";
import { SettingsMenu } from "../shell/SettingsMenu";
import { Banner } from "../ui";
import { CAPABILITIES, SHOWCASE } from "./loginShowcase";

const sparkle = <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#5D3FD3" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flex: "none", marginTop: 2 }}><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" /><path d="M19 15v4M17 17h4" /></svg>;
const note = (stroke: string) => ({ width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke, strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true as const, style: { flex: "none", marginTop: 1 } as CSSProperties });

type Notice = { kind: "credentials" | "denied" | "unreachable" | "wait" | "problem"; text: string } | null;
const LEAD = { credentials: "Check your sign-in details.", denied: "Live Production is disabled.", wait: "Too many attempts.", problem: "Sign-in did not complete.", unreachable: "Sign-in did not complete." } as const;

export function Login() {
  const [channel, setChannel] = useState(0);
  const [mode, setMode] = useState<"simulator" | "production">("simulator");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const cur = SHOWCASE[channel];

  const enterSimulator = async () => {
    setBusy(true);
    setNotice(null);
    const r = await signInDemo({ mode: "simulator" });
    setBusy(false);
    if (r.ok) { setSession(r.data); navigate("/workbench"); return; }
    setNotice({ kind: "unreachable", text: r.status === 0 ? "The Airis API is not reachable. Start it and try again." : r.error });
  };

  /** Live sign-in: the API checks the username and password (POST /v1/auth/live). Nothing is stored here but the session it returns. */
  const tryLive = async () => {
    if (!username.trim() || !password) { setNotice({ kind: "credentials", text: "Enter the username and the password." }); return; }
    setBusy(true);
    setNotice(null);
    const r = await signInLive({ username: username.trim(), password });
    setBusy(false);
    if (r.ok) { setPassword(""); setSession(r.data); navigate("/workbench"); return; }
    if (r.status === 0) { setNotice({ kind: "unreachable", text: r.error }); return; }
    if (r.status === 403 && /not enabled/i.test(r.error)) { setNotice({ kind: "denied", text: "Live Production stays switched off until it is approved. Choose Simulator to explore Daisy with fictional data." }); return; }
    setNotice({ kind: r.status === 401 ? "credentials" : r.status === 429 ? "wait" : "problem", text: r.error });
  };

  return (
    <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}>
      <div style={{ flex: 1, display: "flex", flexWrap: "wrap-reverse", fontSize: 16, lineHeight: "24px" }}>
        <section aria-label="Airis inside Daisy" style={{ flex: "1 1 560px", minWidth: 0, boxSizing: "border-box", background: "#5D3FD3", color: "#fff", padding: "16px 56px 12px", display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
            <img src={airisWhite} alt="Airis" style={{ height: 40, width: "auto" }} />
            <span style={{ fontSize: 15, lineHeight: "20px", fontWeight: 600, border: "1px solid rgba(255,255,255,0.55)", borderRadius: 999, padding: "4px 12px" }}>Built Into Daisy</span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 10, maxWidth: 600 }}>
            <h2 style={{ margin: 0, fontSize: 34, lineHeight: "42px", fontWeight: 700, color: "#fff", textWrap: "balance" }}>AI Beside Every Agent, in Every Conversation</h2>
            <p style={{ margin: 0, fontSize: 17, lineHeight: "26px", color: "#F2F0FB" }}>Airis reads each WhatsApp chat, email and live chat as it happens, prepares the agent before the first reply and checks every message before it leaves.</p>
          </div>
          <div role="group" aria-label="Channel" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {SHOWCASE.map((s, i) => {
              const on = i === channel;
              return (
                <button key={s.label} type="button" aria-pressed={on} onClick={() => setChannel(i)}
                  style={{ minHeight: 44, padding: "0 18px", borderRadius: 8, border: `1px solid ${on ? "#fff" : "rgba(255,255,255,0.55)"}`, background: on ? "#fff" : "transparent", color: on ? "#5D3FD3" : "#fff", fontSize: 15, fontWeight: 600 }}>
                  {s.label}
                </button>
              );
            })}
          </div>
          <div style={{ background: "#fff", color: "#58595B", borderRadius: 12, padding: 20, minHeight: 384, boxSizing: "border-box", display: "flex", flexDirection: "column", gap: 14, maxWidth: 640, boxShadow: "0 12px 32px rgba(32,20,90,0.28)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
              <span style={{ fontSize: 15, lineHeight: "20px", fontWeight: 600 }}>{cur.who}</span>
              <span style={{ fontSize: 12, lineHeight: "16px", color: "#6B6C6E" }}>{cur.stage}</span>
            </div>
            <div style={{ background: "#F7F7F7", borderRadius: "10px 10px 10px 2px", padding: "10px 14px", fontSize: 15, lineHeight: "22px", maxWidth: 520 }}>{cur.msg}</div>
            <div style={{ border: "1px solid #DFD9F6", borderRadius: 10, background: "#F2F0FB", overflow: "hidden" }}>
              {cur.rows.map((row) => (
                <div key={row.k} style={{ display: "flex", gap: 12, alignItems: "flex-start", padding: "9px 14px", borderTop: "1px solid #DFD9F6" }}>
                  {sparkle}
                  <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                    <span style={{ fontSize: 13, lineHeight: "18px", fontWeight: 600, color: "#5D3FD3" }}>{row.k}</span>
                    <span style={{ fontSize: 14, lineHeight: "20px" }}>{row.v}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 10, maxWidth: 640 }}>
            <span style={{ fontSize: 13, lineHeight: "18px", fontWeight: 600, color: "#F2F0FB" }}>What Airis Does Across the Conversation</span>
            <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexWrap: "wrap", gap: 8 }}>
              {CAPABILITIES.map((c) => <li key={c} style={{ fontSize: 13, lineHeight: "18px", background: "rgba(255,255,255,0.12)", border: "1px solid rgba(255,255,255,0.35)", borderRadius: 999, padding: "5px 12px" }}>{c}</li>)}
            </ul>
          </div>
          <div style={{ marginTop: "auto", paddingTop: 8, display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 16, flexWrap: "wrap" }}>
            <img src={daythreeWhite} alt="Daythree" style={{ height: 63, width: "auto" }} />
            <span style={{ fontSize: 12, lineHeight: "16px", color: "#F2F0FB" }}>Preview uses illustrative data.</span>
          </div>
        </section>

        <main style={{ flex: "1 1 460px", minWidth: 0, position: "relative", boxSizing: "border-box", background: "#fff", padding: "48px 32px", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
          <div style={{ position: "absolute", top: 16, right: 16 }}><SettingsMenu /></div>
          <div style={{ width: "100%", maxWidth: 400, display: "flex", flexDirection: "column", gap: 28, margin: "auto 0" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 14, alignItems: "flex-start" }}>
              <img src={daisyLogo} alt="Daisy" style={{ height: 39, width: "auto" }} />
              <Banner />
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <h1 style={{ margin: 0 }}>Sign In to Daisy</h1>
              <p style={{ margin: 0 }}>Choose the live system for real work, or the simulator to explore Daisy with fictional data.</p>
            </div>

            <div role="group" aria-label="Environment" style={{ display: "flex", gap: 6, padding: 4, background: "#F7F7F7", border: "1px solid #DADADB", borderRadius: 10 }}>
              {([["production", "Live Production"], ["simulator", "Simulator"]] as const).map(([id, label]) => {
                const on = mode === id;
                return (
                  <button key={id} type="button" aria-pressed={on} onClick={() => { setMode(id); setNotice(null); }}
                    style={{ flex: "1 1 0", minHeight: 44, border: 0, borderRadius: 7, background: on ? "#5D3FD3" : "transparent", color: on ? "#fff" : "#58595B", fontSize: 15, fontWeight: 600 }}>
                    {label}
                  </button>
                );
              })}
            </div>

            {mode === "simulator" ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: "14px 16px", background: "#F2F0FB", border: "1px solid #DFD9F6", borderRadius: 10, fontSize: 15, lineHeight: "22px" }}>
                  <strong style={{ fontWeight: 600, color: "#5D3FD3" }}>Simulated Data Only</strong>
                  <span>The Daisy agent workbench, fed by the chat simulator: set yourself Available and WhatsApp chats from fictional Malaysian customers arrive. Nothing here connects to the live system or to any customer record.</span>
                </div>
                <button type="button" disabled={busy} onClick={enterSimulator}
                  style={{ height: 48, border: 0, borderRadius: 8, background: "#5D3FD3", color: "#fff", fontSize: 16, lineHeight: "20px", fontWeight: 600, display: "flex", alignItems: "center", justifyContent: "center", gap: 10, opacity: busy ? 0.7 : 1 }}>
                  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M7 5l12 7-12 7z" /></svg>
                  Enter the Simulator
                </button>
                <p style={{ margin: 0, fontSize: 14, lineHeight: "20px", textAlign: "center" }}>No sign-in is needed for the simulator.</p>
                {notice?.kind === "unreachable" && <div role="alert" style={noticeBox}>{notice.text}</div>}
              </div>
            ) : (
              <form onSubmit={(e) => { e.preventDefault(); void tryLive(); }} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <label htmlFor="username" style={{ fontSize: 15, lineHeight: "20px", fontWeight: 600 }}>Username</label>
                  <input id="username" type="text" autoComplete="username" value={username} onChange={(e) => { setUsername(e.target.value); setNotice(null); }}
                    style={{ height: 48, boxSizing: "border-box", padding: "0 14px", fontSize: 16, color: "#58595B", background: "#fff", border: "1px solid #878789", borderRadius: 8, fontFamily: "inherit" }} />
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <label htmlFor="password" style={{ fontSize: 15, lineHeight: "20px", fontWeight: 600 }}>Password</label>
                  <input id="password" type="password" autoComplete="current-password" value={password} onChange={(e) => { setPassword(e.target.value); setNotice(null); }}
                    style={{ height: 48, boxSizing: "border-box", padding: "0 14px", fontSize: 16, color: "#58595B", background: "#fff", border: "1px solid #878789", borderRadius: 8, fontFamily: "inherit" }} />
                </div>
                {notice && (
                  <div role="alert" style={{ ...noticeBox, display: "flex", gap: 10, alignItems: "flex-start" }}>
                    <svg {...note("#58595B")}><circle cx="12" cy="12" r="9" /><path d="M12 8v5M12 16.5v.01" /></svg>
                    <span>
                      <strong style={{ fontWeight: 600 }}>{LEAD[notice.kind]}</strong>{" "}
                      {notice.text}
                    </span>
                  </div>
                )}
                <button type="submit" disabled={busy}
                  style={{ height: 48, border: 0, borderRadius: 8, background: "#5D3FD3", color: "#fff", fontSize: 16, lineHeight: "20px", fontWeight: 600, display: "flex", alignItems: "center", justifyContent: "center", gap: 10, opacity: busy ? 0.7 : 1 }}>
                  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
                  Sign In
                </button>
              </form>
            )}

            <ul style={{ listStyle: "none", margin: 0, padding: "20px 0 0", borderTop: "1px solid #DADADB", display: "flex", flexDirection: "column", gap: 10, fontSize: 14, lineHeight: "20px" }}>
              <li style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                <svg {...note("#5D3FD3")}><path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6z" /><path d="M9 12l2 2 4-4" /></svg>
                <span>Daisy never stores your password. Your organisation controls sign-in and multi-factor authentication.</span>
              </li>
              <li style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                <svg {...note("#5D3FD3")}><path d="M8 4h8l4 4v12H4V4z" /><path d="M8 12h8M8 16h5" /></svg>
                <span>Every sign-in is recorded in the audit log.</span>
              </li>
            </ul>
            <p style={{ margin: 0, fontSize: 12, lineHeight: "16px", color: "#6B6C6E" }}>© 2026 Daythree Digital Berhad · Privacy · Terms · Support</p>
          </div>
        </main>
      </div>
    </div>
  );
}

const noticeBox: CSSProperties = { padding: "10px 12px", border: "1px solid #878789", borderRadius: 8, background: "#F7F7F7", fontSize: 14, lineHeight: "20px", color: "#58595B" };
