// Read-only: every market (key = MTID) and outcome title in Nesine's public dictionary, football pages first.
const r = await fetch("https://bulten.nesine.com/api/bulten/GetOutcomeGroupFilters?sportId=1", { headers: { "User-Agent": "Mozilla/5.0 (compatible; Tahminsel/1.0)" } });
const json = JSON.parse(await r.text());
const seen = new Map();
const walk = (node, trail) => {
  if (Array.isArray(node)) return node.forEach(n => walk(n, trail));
  if (node && typeof node === "object") {
    if (typeof node.key === "string" && typeof node.title === "string" && Array.isArray(node.outcomeMasks)) {
      const id = node.key + "|" + node.title;
      if (!seen.has(id)) seen.set(id, { trail, outcomes: node.outcomeMasks.filter(m => m.outcomeID).map(m => m.outcomeID + "=" + (m.title ?? "")).join(";"), sov: node.outcomeMasks.some(m => m.handicap) });
    }
    for (const [k, v] of Object.entries(node)) walk(v, typeof node.title === "string" ? node.title : trail);
  }
};
walk(json, "");
console.log("NK count", seen.size);
for (const [id, v] of [...seen].sort((a, b) => Number(a[0].split("|")[0]) - Number(b[0].split("|")[0]))) {
  console.log("NK", id, "| line:", v.sov ? "yes" : "no", "|", v.outcomes.slice(0, 110));
}
