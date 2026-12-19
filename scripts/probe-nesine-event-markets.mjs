const H = { accept: "*/*", "user-agent": "Mozilla/5.0 (compatible; Tahminsel/1.0)" };
const get = async u => (await fetch(u, { headers: H })).text();
const html = await get("https://www.nesine.com/");
const srcs = [...new Set([...html.matchAll(/(?:src|href)="([^"]+\.js[^"]*)"/g)].map(m => m[1]))];
console.log("SCRIPTS", srcs.length, srcs.join(" "));
const abs = u => u.startsWith("//") ? "https:" + u : u.startsWith("http") ? u : "https://www.nesine.com" + (u.startsWith("/") ? "" : "/") + u;
for (const s of srcs) {
  try {
    const t = await get(abs(s));
    for (const m of t.matchAll(/GetCardPointWithSpecificEventTimes\s*[:=]\s*function/g)) console.log("DEF", abs(s), JSON.stringify(t.slice(m.index, m.index + 1200)));
    for (const m of t.matchAll(/CardPoint\w*\s*[:=]\s*function/g)) console.log("CP", abs(s), JSON.stringify(t.slice(m.index, m.index + 500)));
  } catch (e) { console.log("ERR", s, String(e)); }
}
