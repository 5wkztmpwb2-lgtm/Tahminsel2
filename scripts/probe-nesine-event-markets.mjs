const H = { accept: "*/*", "user-agent": "Mozilla/5.0 (compatible; Tahminsel/1.0)" };
const get = async u => (await fetch(u, { headers: H })).text();
const calc = await get("https://cdnsc.nesine.com/10984617990/www/scripts/EventResultCalculator2.min.js?v=10984617990");
for (const m of calc.matchAll(/(\w*(?:Both|KG|BTTS|GoalGoal)\w*):function/g)) console.log("FN", m[1], JSON.stringify(calc.slice(m.index, m.index + 700)));
const cc = await get("https://cdnsc.nesine.com/10984617990/www/CCAll.min.js");
for (const m of cc.matchAll(/Her Yar[ıi]/g)) console.log("CC", JSON.stringify(cc.slice(Math.max(0, m.index - 300), m.index + 500)));
for (const m of cc.matchAll(/Both ?Halves? ?(?:Both|BTTS|KG)/gi)) console.log("CC2", JSON.stringify(cc.slice(Math.max(0, m.index - 200), m.index + 400)));
const b = await (await fetch("https://cdnbulten.nesine.com/api/bulten/getprebultenfull", { headers: H })).json();
const ev = b.sg.EA.filter(e => e.GT === 1);
const stat = {};
for (const e of ev) for (const mk of e.MA ?? []) { const s = stat[mk.MTID] ??= { n: 0, oc: new Set(), ex: null }; s.n++; s.oc.add(mk.OCA?.length); s.ex ??= JSON.stringify(mk).slice(0, 500); }
for (const [k, v] of Object.entries(stat)) if ([...v.oc].includes(4) || [...v.oc].includes(8)) console.log("MT", k, v.n, [...v.oc], v.ex);
