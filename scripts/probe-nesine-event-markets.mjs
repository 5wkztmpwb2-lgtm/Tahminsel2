const H = { accept: "text/html,application/json,*/*", "accept-language": "tr-TR,tr;q=0.9", "user-agent": "Mozilla/5.0 (compatible; Tahminsel/1.0)" };
const get = async u => { try { const r = await fetch(u, { headers: H, signal: AbortSignal.timeout(20000) }); return { s: r.status, t: await r.text() }; } catch (e) { return { s: "ERR", t: String(e) }; } };
const page = await get("https://www.nesine.com/iddaa");
console.log("PAGE", page.s, page.t.length);
const scripts = [...new Set([...page.t.matchAll(/(?:src|href)="([^"]+\.js[^"]*)"/g)].map(m => new URL(m[1], "https://www.nesine.com").href))];
console.log("SCRIPTS", scripts.length, scripts.slice(0, 20).join(" "));
const needles = [/0:0 ?\/ ?0:1/, /İlk Yarı ?\/ ?Maç Skoru/i, /Ilk Yar[ıi] ?\/ ?Ma[cç] Skoru/i, /"?\b571\b"?[^0-9]{0,40}(Skor|skor)/, /Takım Şut/];
for (const u of scripts.slice(0, 40)) {
  const r = await get(u);
  const hits = needles.map((n, i) => (n.test(r.t) ? i : -1)).filter(i => i >= 0);
  console.log("JS", r.s, r.t.length, u.slice(-60), "hits", hits.join(","));
  for (const i of hits) { const m = needles[i].exec(r.t); console.log("  CTX", i, JSON.stringify(r.t.slice(Math.max(0, m.index - 200), m.index + 500))); }
}
