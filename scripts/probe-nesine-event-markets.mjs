const H = { accept: "*/*", "user-agent": "Mozilla/5.0 (compatible; Tahminsel/1.0)" };
const get = async u => (await fetch(u, { headers: H })).text();
const urls = ["https://cdnsc.nesine.com/10984617990/www/CCAll.min.js","https://cdnsc.nesine.com/10984617990/www/scripts/EventResultCalculator2.min.js?v=10984617990","https://cdnsc.nesine.com/10984617990/www/BetList/BetListConstants.min.js"];
for (const u of urls) {
  const t = await get(u);
  console.log("SRC", u, t.length);
  for (const m of t.matchAll(/HalfAndFinalTimeBothTeamsToScore/g)) console.log("REF", JSON.stringify(t.slice(Math.max(0, m.index - 400), m.index + 300)));
  for (const m of t.matchAll(/(?:1\.? ?Yar[ıi]\/2\.? ?Yar[ıi]|İY\/2Y|1Y\/2Y)[^"]{0,40}(?:KG|Kar[sş][ıi]l[ıi]kl[ıi])/gi)) console.log("TXT", JSON.stringify(t.slice(Math.max(0, m.index - 300), m.index + 400)));
}
const b = await (await fetch("https://cdnbulten.nesine.com/api/bulten/getprebultenfull", { headers: H })).json();
const ev = b.sg.EA.filter(e => e.GT === 1);
const stat = {};
for (const e of ev) for (const mk of e.MA ?? []) if (mk.OCA?.length === 4) { const s = stat[mk.MTID] ??= { n: 0, ex: [] }; s.n++; if (s.ex.length < 3) s.ex.push(mk.OCA.map(o => o.O).join(",")); }
for (const [k, v] of Object.entries(stat)) console.log("MT4", k, v.n, v.ex.join(" | "));
