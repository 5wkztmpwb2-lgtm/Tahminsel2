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
const arr = Array.isArray(list) ? list : [];
console.log("E2E competitions", [...new Set(arr.map(x => x.competition))].slice(0, 60).join(" | "));
const picks = [];
for (const re of [/liverpool/i, /dortmund/i, /3\. liga|3\.liga/i, /galatasaray|fenerbah|beşikta|trabzon|başakşehir/i, /arsenal|chelsea|liverpool|man(chester)? (city|utd|united)|tottenham/i, /barcelona|real madrid|atletico|sevilla/i, /milan|inter|juventus|napoli|roma/i, /psg|paris|marseille|lyon/i]) {
  const f = arr.find(x => re.test(x.homeTeam + " " + x.awayTeam + " " + x.competition) && !picks.includes(x));
  if (f) picks.push(f);
}
for (const f of arr) { if (picks.length >= 9) break; if (!picks.includes(f)) picks.push(f); }
for (const f of picks) {
  const t = await call("analyze " + f.homeTeam + "-" + f.awayTeam + " [" + f.competition + "]", "/api/matches/analyze-selected", { method: "POST", headers: { ...H, "Content-Type": "application/json" }, body: JSON.stringify({ fixture: f }) });
  if (!t) continue;
  try {
    const j = JSON.parse(t); const b = j.botPicks ?? {};
    const sum = tb => tb ? JSON.stringify({ ms: tb.ms, msKg: tb.msKg, htft: tb.htft, score: tb.score, htftScore: tb.htftScore, kg2: tb.bothHalvesKg, tga: tb.tga, corners: tb.corners, fhc: tb.firstHalfCorners, cards: tb.cards, shots: tb.shots, sot: tb.shotsOnTarget, off: tb.offsides, nOdds: Object.keys(tb.odds ?? {}).length }) : "yok";
    console.log("E2E goalprob", JSON.stringify(j.expertBots?.goalProbabilities)?.slice(0, 700)); console.log("E2E diag", JSON.stringify(b.cornerDiagnostics), JSON.stringify(b.historyCounts), "basis", b.basis);
    console.log("E2E safe", sum(b.table)); console.log("E2E risk", sum(b.riskTable));
  } catch { console.log("E2E body", t.slice(0, 300)); }
}
server.kill();
