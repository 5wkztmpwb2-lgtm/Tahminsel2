const H = { accept: "application/json", referer: "https://www.nesine.com/iddaa", "user-agent": "Mozilla/5.0 (compatible; Tahminsel/1.0)" };
const d = await (await fetch("https://bulten.nesine.com/api/bulten/GetOutcomeGroupFilters?sportId=1", { headers: H })).json();
const groups = [];
const walk = n => { if (Array.isArray(n)) n.forEach(walk); else if (n && typeof n === "object") { if (Array.isArray(n.outcomeMasks) && n.key !== undefined) groups.push(n); Object.values(n).forEach(walk); } };
walk(d);
console.log("GROUPS", groups.length, "KEYS", [...new Set(groups.map(g => g.key))].sort((a, b) => a - b).join(","));
for (const g of groups) if ([571, 414, 340, 338, 777, 779, 588, 805, 806, 808].includes(Number(g.key)))
  console.log("G", g.key, JSON.stringify(g.title), "masks", g.outcomeMasks.length, g.outcomeMasks.slice(0, 50).map(m => m.outcomeID + ":" + m.title).join(" | ").slice(0, 900));
console.log("TITLES_WITH_SKOR", groups.filter(g => /skor/i.test(g.title)).map(g => g.key + ":" + g.title).join(" || "));
