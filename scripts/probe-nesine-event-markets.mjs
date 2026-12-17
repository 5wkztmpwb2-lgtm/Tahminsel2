const res = await fetch("https://cdnbulten.nesine.com/api/bulten/getprebultenfull", { headers: { accept: "application/json", referer: "https://www.nesine.com/iddaa", "user-agent": "Mozilla/5.0 (compatible; Tahminsel/1.0)" } });
const j = await res.json();
const ev = j.sg.EA.filter(e => e.GT === 1);
const e = ev.find(x => /bayern/i.test(x.HN + " " + x.AN)) ?? ev.sort((a, b) => b.MA.length - a.MA.length)[0];
console.log("EVENT", e.HN, "-", e.AN, "markets", e.MA.length);
console.log("MARKET_KEYS", Object.keys(e.MA[0]).join(","));
console.log("OUTCOME_KEYS", Object.keys(e.MA[0].OCA[0]).join(","));
for (const m of e.MA) {
  const name = m.N ?? m.NAME ?? m.MN ?? "";
  console.log("MK", "MTID=" + m.MTID, "MST=" + m.MST, "SOV=" + m.SOV, "name=" + JSON.stringify(name), "|", m.OCA.map(o => (o.N ?? "") + "#" + o.NO + "=" + o.O).join(" ; ").slice(0, 400));
}
// which MTIDs across all football events mention shots/offside etc.
const names = new Map();
for (const x of ev) for (const m of x.MA) { const n = m.N ?? m.NAME ?? ""; if (!names.has(m.MTID)) names.set(m.MTID, n); }
console.log("ALL_MTIDS", names.size);
for (const [id, n] of [...names].sort((a, b) => a[0] - b[0])) console.log("MTID", id, JSON.stringify(n));
