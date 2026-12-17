const res = await fetch("https://cdnbulten.nesine.com/api/bulten/getprebultenfull", { headers: { accept: "application/json", referer: "https://www.nesine.com/iddaa", "user-agent": "Mozilla/5.0 (compatible; Tahminsel/1.0)" } });
const j = await res.json();
console.log("TOP_KEYS", Object.keys(j).join(","), "SG_KEYS", Object.keys(j.sg).join(","));
const ev = j.sg.EA.filter(e => e.GT === 1);
const e = ev.find(x => /bayern/i.test(x.HN + " " + x.AN)) ?? ev[0];
console.log("EVENT", e.HN, "-", e.AN);
const seen = new Set();
for (const m of e.MA) {
  if (seen.has(m.MTID) && ![805, 806, 807, 808, 871, 872, 803, 716].includes(m.MTID)) continue;
  seen.add(m.MTID);
  console.log("RAW", JSON.stringify(m).slice(0, 700));
}
// For every football event: the distinct (MTID) set, counts of events that carry each
const count = new Map();
for (const x of ev) for (const m of x.MA) count.set(m.MTID, (count.get(m.MTID) ?? 0) + 1);
console.log("EVENTS", ev.length);
console.log("MTID_COUNTS", JSON.stringify([...count].sort((a, b) => a[0] - b[0])));
// Other places in payload that may hold market names
for (const k of Object.keys(j.sg)) if (!["EA", "LA"].includes(k)) console.log("SG_EXTRA", k, JSON.stringify(j.sg[k]).slice(0, 300));
