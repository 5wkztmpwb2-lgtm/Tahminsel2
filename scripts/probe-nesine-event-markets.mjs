const H = { accept: "*/*", "user-agent": "Mozilla/5.0 (compatible; Tahminsel/1.0)" };
const get = async u => (await fetch(u, { headers: H })).text();
const urls = ["https://cdnsc.nesine.com/10984617990/www/scripts/EventResultCalculator2.min.js?v=10984617990","https://cdnsc.nesine.com/10984617990/www/CCAll.min.js","https://cdnsc.nesine.com/10984617990/www/BetList/BetListConstants.min.js"];
for (const u of urls) {
  const t = await get(u);
  for (const m of t.matchAll(/(?:GetCardPointWithSpecificEventTimes|GetAnyCardWithSpecificEventTimes)\s*[:=]\s*function/g)) console.log("DEF", u.slice(-30), JSON.stringify(t.slice(m.index, m.index + 1100)));
}
