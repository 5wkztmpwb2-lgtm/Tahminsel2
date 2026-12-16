// Read-only check of football-data.co.uk's free CSV files: coverage of corners/shots/cards for the current season.
const files = ["E0", "SP1", "D1", "I1", "F1", "N1", "T1", "P1", "B1", "G1", "SC0", "E1"];
for (const code of files) {
  try {
    const res = await fetch(`https://www.football-data.co.uk/mmz4281/2627/${code}.csv`);
    const text = await res.text();
    if (!res.ok) { console.log("FD", code, "HTTP", res.status); continue; }
    const lines = text.trim().split(/\r?\n/);
    const head = lines[0].replace(/^\uFEFF/, "").split(",");
    const idx = k => head.indexOf(k);
    const rows = lines.slice(1).map(l => l.split(","));
    const has = k => rows.filter(r => idx(k) >= 0 && r[idx(k)] !== undefined && r[idx(k)] !== "").length;
    const last = rows[rows.length - 1] ?? [];
    console.log("FD", code, "rows", rows.length, "HC", has("HC"), "HS", has("HS"), "HY", has("HY"), "lastDate", last[idx("Date")], last[idx("HomeTeam")], "-", last[idx("AwayTeam")]);
  } catch (e) { console.log("FD", code, "ERR", e.message); }
}
