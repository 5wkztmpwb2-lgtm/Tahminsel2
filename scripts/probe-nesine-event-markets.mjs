const H = { accept: "application/json", referer: "https://www.nesine.com/iddaa", "user-agent": "Mozilla/5.0 (compatible; Tahminsel/1.0)" };
const j = await (await fetch("https://cdnbulten.nesine.com/api/bulten/getprebultenfull", { headers: H })).json();
const ev = j.sg.EA.filter(e => e.GT === 1);
const e = ev.find(x => /bayern/i.test(x.HN + " " + x.AN)) ?? ev[0];
console.log("EVENT", e.HN, "-", e.AN, "markets", e.MA.length);
for (const m of e.MA) if (m.OCA.length >= 10 || [301, 571, 414, 588, 340, 338].includes(m.MTID))
  console.log("BIG", "MTID=" + m.MTID, "MST=" + m.MST, "SOV=" + m.SOV, "n=" + m.OCA.length, m.OCA.map(o => (o.N + (o.ON ? ":" + o.ON : "") + "=" + o.O)).join(" ").slice(0, 900));
