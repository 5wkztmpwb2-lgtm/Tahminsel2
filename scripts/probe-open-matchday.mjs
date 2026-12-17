// Read-only check of the public open-matchday CSV dataset: which competitions carry corners/shots/cards for 2026/27.
const headers = { "User-Agent": "tahminsel-probe", ...(process.env.GITHUB_TOKEN ? { Authorization: "Bearer " + process.env.GITHUB_TOKEN } : {}) };
const api = async path => { const r = await fetch("https://api.github.com/repos/oladeeayo/open-matchday" + path, { headers }); if (!r.ok) throw new Error(path + " " + r.status); return r.json(); };
try {
  const repo = await api("");
  console.log("OM repo", repo.pushed_at, "license", repo.license?.spdx_id ?? "none", "branch", repo.default_branch);
  const dirs = (await api("/contents/data")).filter(d => d.type === "dir").map(d => d.name);
  console.log("OM folders", dirs.length);
  let shown = 0;
  for (const dir of dirs) {
    const url = `https://raw.githubusercontent.com/oladeeayo/open-matchday/${repo.default_branch}/data/${dir}/results_2627.csv`;
    const res = await fetch(url);
    if (!res.ok) { console.log("OM", dir, "HTTP", res.status); continue; }
    const lines = (await res.text()).trim().split(/\r?\n/);
    const head = lines[0].split(",");
    if (shown === 0) { console.log("OM HEADER", lines[0]); shown += 1; }
    const rows = lines.slice(1).map(l => l.split(","));
    const filled = k => { const i = head.indexOf(k); return i < 0 ? -1 : rows.filter(r => r[i] !== undefined && r[i] !== "").length; };
    const last = rows[rows.length - 1] ?? [];
    console.log("OM", dir, "rows", rows.length, "corners", filled("home_corners"), "shots", filled("home_shots"), "yellow", filled("home_yellow"), "last", last[head.indexOf("date")]);
  }
} catch (e) { console.log("OM ERR", e.message); }
