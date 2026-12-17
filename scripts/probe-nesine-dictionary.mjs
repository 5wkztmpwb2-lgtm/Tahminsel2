// Read-only: structure and market names of Nesine's public outcome-group dictionary.
const r = await fetch("https://bulten.nesine.com/api/bulten/GetOutcomeGroupFilters?sportId=1", { headers: { "User-Agent": "Mozilla/5.0 (compatible; Tahminsel/1.0)" } });
const text = await r.text();
console.log("ND status", r.status, "bytes", text.length);
const json = JSON.parse(text);
const describe = (node, depth, label) => {
  if (depth > 4) return;
  if (Array.isArray(node)) { console.log("ND", " ".repeat(depth * 2) + label, "array", node.length); if (node[0] !== undefined) describe(node[0], depth + 1, label + "[0]"); return; }
  if (node && typeof node === "object") { console.log("ND", " ".repeat(depth * 2) + label, "object keys:", Object.keys(node).slice(0, 14).join(",")); for (const k of Object.keys(node).slice(0, 8)) if (node[k] && typeof node[k] === "object") describe(node[k], depth + 1, label + "." + k); return; }
  console.log("ND", " ".repeat(depth * 2) + label, "=", String(node).slice(0, 60));
};
describe(json, 0, "root");
// print every string value that mentions our markets, with its parent object
const hits = [];
const walk = (node, parent) => {
  if (Array.isArray(node)) return node.forEach(n => walk(n, parent));
  if (node && typeof node === "object") { for (const [k, v] of Object.entries(node)) { if (typeof v === "string" && /korner|kart|şut|sut|ofsayt|skor|karşılıklı|maç sonucu|handikap/i.test(v)) hits.push(JSON.stringify(node).slice(0, 260)); else walk(v, node); } }
};
walk(json, null);
for (const h of [...new Set(hits)].slice(0, 70)) console.log("NDHIT", h);
