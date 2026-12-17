// Read-only: Nesine's public market dictionary and live bulletin markets, to certify market codes.
const get = async url => { const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; Tahminsel/1.0)" } }); return { status: r.status, body: await r.text() }; };
const d = await get("https://bulten.nesine.com/api/bulten/GetOutcomeGroupFilters?sportId=1");
console.log("ND dict status", d.status, "bytes", d.body.length);
let dict; try { dict = JSON.parse(d.body); } catch { console.log("ND not json", d.body.slice(0, 200)); }
console.log("ND head", d.body.slice(0, 700));
const names = new Map();
const walk = (node, path) => {
  if (Array.isArray(node)) return node.forEach(n => walk(n, path));
  if (node && typeof node === "object") {
    const keys = Object.keys(node);
    const id = node.Key ?? node.key ?? node.MTID ?? node.Id ?? node.id ?? node.GroupId;
    const name = node.Value ?? node.value ?? node.Name ?? node.name ?? node.Title ?? node.MN ?? node.MTN;
    if (id !== undefined && typeof name === "string") names.set(String(id), name);
    for (const k of keys) walk(node[k], path + "." + k);
  }
};
if (dict) walk(dict, "");
console.log("ND names", names.size);
for (const [id, name] of names) if (/korner|kart|şut|sut|ofsayt|skor|karşılıklı|maç sonucu|alt\/üst|gol/i.test(name)) console.log("ND", id, "=", name);
const bulletin = await (await fetch("https://cdnbulten.nesine.com/api/bulten/getprebultenfull", { headers: { "User-Agent": "Mozilla/5.0 (compatible; Tahminsel/1.0)" } })).json();
const events = (bulletin.sg?.EA ?? bulletin.EA ?? []).filter(e => e.GT === 1 || e.GT === undefined);
console.log("NB events", events.length);
const stats = new Map();
for (const e of events) for (const m of e.MA ?? []) {
  const k = [m.MTID, m.MT, m.MST].join("|");
  const s = stats.get(k) ?? { n: 0, sov: new Set(), outcomes: 0, sample: "" };
  s.n += 1; if (m.SOV) s.sov.add(m.SOV); s.outcomes = (m.OCA ?? []).length;
  if (!s.sample) s.sample = (m.OCA ?? []).map(o => o.N + ":" + o.O).join(" ");
  stats.set(k, s);
}
for (const [k, s] of [...stats].sort((a, b) => b[1].n - a[1].n)) console.log("NB", k, "events", s.n, "outcomes", s.outcomes, "sov", [...s.sov].slice(0, 6).join(","), "|", s.sample.slice(0, 90));
