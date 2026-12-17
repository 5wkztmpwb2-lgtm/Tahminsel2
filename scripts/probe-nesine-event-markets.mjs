const H = { accept: "application/json", referer: "https://www.nesine.com/iddaa", "user-agent": "Mozilla/5.0 (compatible; Tahminsel/1.0)" };
const j = await (await fetch("https://cdnbulten.nesine.com/api/bulten/getprebultenfull", { headers: H })).json();
const ev = j.sg.EA.filter(e => e.GT === 1);
// Union of outcome names (ON) per MTID over all football events, plus how many events carry it.
const byId = new Map();
for (const x of ev) for (const m of x.MA) {
  const r = byId.get(m.MTID) ?? { n: 0, sov: new Set(), on: new Set(), hasON: false, mst: m.MST };
  r.n++; r.sov.add(m.SOV);
  for (const o of m.OCA) if (o.ON) { r.hasON = true; if (r.on.size < 14) r.on.add(o.ON); }
  byId.set(m.MTID, r);
}
for (const [id, r] of [...byId].sort((a, b) => a[0] - b[0]))
  console.log("MT", id, "mst=" + r.mst, "events=" + r.n, "sov=" + [...r.sov].slice(0, 6).join("/"), r.hasON ? "ON: " + [...r.on].join(" | ").slice(0, 300) : "(no ON)");
// Dictionary: does it know these ids?
for (const sid of [1]) {
  const d = await (await fetch("https://bulten.nesine.com/api/bulten/GetOutcomeGroupFilters?sportId=" + sid, { headers: H })).text();
  console.log("DICT_LEN", d.length);
  for (const id of [805, 806, 807, 808, 871, 872, 803, 716, 777, 779, 776, 801]) {
    const i = d.indexOf('"key":' + id + ',') >= 0 ? d.indexOf('"key":' + id + ',') : d.indexOf('"key":"' + id + '"');
    console.log("DICT", id, i < 0 ? "yok" : d.slice(Math.max(0, i - 20), i + 220));
  }
  console.log("DICT_SUT", [...d.matchAll(/[^"]{0,25}(şut|Şut|ofsayt|Ofsayt|Faul|Taç|Kart)[^"]{0,30}/g)].map(m => m[0]).slice(0, 25).join(" || "));
}
