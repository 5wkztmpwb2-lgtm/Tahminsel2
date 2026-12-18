const H = { accept: "*/*", "accept-language": "tr-TR,tr;q=0.9", "user-agent": "Mozilla/5.0 (compatible; Tahminsel/1.0)" };
const get = async u => (await fetch(u, { headers: H, signal: AbortSignal.timeout(30000) })).text();
const cc = await get("https://cdnsc.nesine.com/10984617990/www/CCAll.min.js?v=10984617990");
const calc = await get("https://cdnsc.nesine.com/10984617990/www/scripts/EventResultCalculator2.min.js?v=10984617990");
// Full market definition block for a given MTID: from `ID:{Title:` to the next top-level `,NNN:{Title:`.
const block = id => { const i = cc.indexOf("," + id + ":{Title:"); if (i < 0) return null; const rest = cc.slice(i + 1); const m = /\},\d+:\{Title:/.exec(rest.slice(10)); return rest.slice(0, m ? m.index + 11 : 3000); };
for (const id of [571, 777, 779, 414, 340, 338, 301, 805, 871, 872, 5, 43, 38, 216, 218]) {
  const b = block(id);
  console.log("DEF", id, b ? b.replace(/couponTitle:"[^"]*",?/g, "").slice(0, id === 571 ? 4000 : 900) : "yok");
}
// Result calculator: how 571 / 4+ is settled.
for (const needle of ['4+', 'Score:"0:0 / 0:0"']) {
  let from = 0, n = 0;
  while (n < 3) { const i = calc.indexOf(needle, from); if (i < 0) break; console.log("CALC", needle, JSON.stringify(calc.slice(Math.max(0, i - 700), i + 300))); from = i + needle.length; n++; }
}
const j = calc.indexOf('Score:"0:0 / 0:0"');
console.log("CALC571_FULL", JSON.stringify(calc.slice(j - 1200, j + 4200)));
