// Starts the real server.ts with throwaway secrets, then runs pair -> fixtures -> analyze-selected with timings.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
const PORT = 10555, BASE = "http://127.0.0.1:" + PORT;
const code = "probe-pairing-code-1234567890-abcdef";
const server = spawn("node", ["--import", "tsx", "server.ts"], { env: { ...process.env, PORT: String(PORT), TAHMINSEL_PAIRING_CODE: code, TAHMINSEL_SESSION_SECRET: "probe-session-secret-1234567890-abcdefghij" }, stdio: ["ignore", "pipe", "pipe"] });
server.stdout.on("data", d => process.stdout.write("[srv] " + d));
server.stderr.on("data", d => process.stdout.write("[srv-err] " + d));
const rss = () => { try { return readFileSync("/proc/" + server.pid + "/status", "utf8").match(/VmRSS:\s+(\d+)/)?.[1] / 1000 + "MB"; } catch { return "?"; } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
for (let i = 0; i < 30; i++) { try { if ((await fetch(BASE + "/health")).ok) break; } catch {} await sleep(1000); }
const call = async (label, path, init, ms = 150000) => {
  const s = Date.now();
  try { const r = await fetch(BASE + path, { ...init, signal: AbortSignal.timeout(ms) }); const t = await r.text(); console.log("E2E", label, r.status, (Date.now() - s) + "ms", "rss", rss()); return t; }
  catch (e) { console.log("E2E", label, "ERROR", e.message, (Date.now() - s) + "ms", "rss", rss()); return null; }
};
const pair = JSON.parse(await call("pair", "/api/pair", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) }) ?? "{}");
const H = { Accept: "application/json", Authorization: "Bearer " + pair.token };
const fx = JSON.parse(await call("fixtures", "/api/fixtures?windowHours=48", { headers: H }) ?? "{}");
const list = fx.fixtures ?? fx.matches ?? fx;
console.log("E2E fixtures count", Array.isArray(list) ? list.length : Object.keys(fx));
for (const re of [/bayern/i, /3\. liga/i]) {
  const f = (Array.isArray(list) ? list : []).find(x => re.test(x.homeTeam + " " + x.awayTeam + " " + x.competition));
  if (!f) { console.log("E2E no fixture for", re); continue; }
  const t = await call("analyze " + f.homeTeam + "-" + f.awayTeam, "/api/matches/analyze-selected", { method: "POST", headers: { ...H, "Content-Type": "application/json" }, body: JSON.stringify({ fixture: f }) });
  if (t) { try { const j = JSON.parse(t); console.log("E2E diag", JSON.stringify(j.botPicks?.cornerDiagnostics), JSON.stringify(j.botPicks?.historyCounts), "basis", j.botPicks?.basis); console.log("E2E table", JSON.stringify(j.botPicks?.table)?.slice(0, 600)); } catch { console.log("E2E body", t.slice(0, 300)); } }
}
server.kill();
