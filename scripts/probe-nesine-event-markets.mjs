const H = { accept: "*/*", "user-agent": "Mozilla/5.0 (compatible; Tahminsel/1.0)" };
const get = async u => (await fetch(u, { headers: H })).text();
const urls = ["https://cdnsc.nesine.com/10984617990/www/CCAll.min.js","https://cdnsc.nesine.com/10984617990/www/scripts/EventResultCalculator2.min.js?v=10984617990","https://cdnsc.nesine.com/10984617990/www/BetList/BetListConstants.min.js"];
for (const u of urls) {
  const t = await get(u);
  console.log("SRC", u.slice(-40), t.length);
  let c = 0;
  for (const m of t.matchAll(/GetCardPointWithSpecificEventTimes/g)) { if (c++ >= 4) break; console.log("DEF", JSON.stringify(t.slice(m.index - 50, m.index + 900))); }
}
