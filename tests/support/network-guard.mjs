// Preloaded with NODE_OPTIONS="--import <this file>" into the API, simulator and fake Mailpit processes.
// Records (and refuses) any socket connection or DNS lookup that is not to this machine, so a green run proves
// the Mock path makes no outbound network calls. Violations are appended to NETWORK_GUARD_LOG.
import dns from "node:dns";
import net from "node:net";
import { appendFileSync } from "node:fs";

const log = process.env.NETWORK_GUARD_LOG;
const note = (line) => { if (log) appendFileSync(log, `${new Date().toISOString()} pid=${process.pid} ${line}\n`); };
const isLocal = (host) => {
  if (host === undefined || host === null || host === "") return true;
  const h = String(host).toLowerCase().replace(/^\[|\]$/g, "");
  return h === "localhost" || h === "::1" || h === "0.0.0.0" || h === "::" || /^127\./.test(h) || h.endsWith(".localhost");
};
const block = (what) => {
  note(`BLOCKED ${what}`);
  throw new Error(`network guard: outbound connection refused (${what}); the demo must run with Wi-Fi off`);
};

const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  // net.connect() hands over the normalised form: [options, callback]
  const a = Array.isArray(args[0]) ? args[0][0] : args[0];
  let host;
  if (a && typeof a === "object" && !Array.isArray(a)) host = a.path ? undefined : a.host;
  else if (typeof a === "string" && Number.isNaN(Number(a))) host = undefined; // unix socket path
  else host = typeof args[1] === "string" ? args[1] : undefined; // connect(port, host)
  if (!isLocal(host)) block(`connect ${host}`);
  return connect.apply(this, args);
};

for (const name of ["lookup"]) {
  const orig = dns[name];
  dns[name] = function (hostname, ...rest) {
    if (!isLocal(hostname)) {
      note(`BLOCKED dns.${name} ${hostname}`);
      const cb = rest.find((x) => typeof x === "function");
      const err = Object.assign(new Error(`network guard: DNS lookup refused (${hostname})`), { code: "ENOTFOUND" });
      if (cb) return process.nextTick(cb, err);
      throw err;
    }
    return orig.call(this, hostname, ...rest);
  };
}
note("guard active");
