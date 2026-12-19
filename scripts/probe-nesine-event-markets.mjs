const H = { accept: "*/*", "user-agent": "Mozilla/5.0 (compatible; Tahminsel/1.0)" };
const get = async u => (await fetch(u, { headers: H })).text();
const calc = await get("https://cdnsc.nesine.com/10984617990/www/scripts/EventResultCalculator2.min.js?v=10984617990");
const cc = await get("https://cdnsc.nesine.com/10984617990/www/CCAll.min.js");
const show = (tag, t, re, n = 8, w = 900) => { let c = 0; for (const m of t.matchAll(re)) { if (c++ >= n) break; console.log(tag, JSON.stringify(t.slice(Math.max(0, m.index - 100), m.index + w))); } };
show("CALC-CARD", calc, /(\w*(?:Card|Booking|Kart)\w*)\s*[:=]\s*function/gi, 10);
show("CALC-301", calc, /\b301\b/g, 5);
show("CC-KARTPUAN", cc, /Kart Puan/gi, 6, 500);
show("CC-BOOKING", cc, /booking ?points?/gi, 4, 500);
