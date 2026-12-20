import { parseFootballDataCsv } from "../src/domain/matches/football-data-source.js";
const leagues = ["E0", "D1", "I1", "SP1", "F1", "T1", "N1", "P1", "B1", "G1"];
type Row = ReturnType<typeof parseFootballDataCsv>[number];
const metrics: Record<string, (s: Record<string, number>) => number | undefined> = {
  korner: s => s.corners, kartPuani: s => (s.yellow !== undefined ? s.yellow + 2 * (s.red ?? 0) : undefined), sut: s => s.shots, isabetliSut: s => s.shotsOnTarget,
};
for (const season of ["2526", "2425"]) for (const perTeam of [4, 8, 12]) {
  const err: Record<string, { n: number; model: number; naive: number; exp: number; act: number; overHit: number; overN: number }> = {};
  for (const lg of leagues) {
    const r = await fetch(`https://www.football-data.co.uk/mmz4281/${season}/${lg}.csv`);
    if (!r.ok) continue;
    const rows: Row[] = parseFootballDataCsv(lg, await r.text()).sort((a, b) => a.date - b.date);
    for (let i = 80; i < rows.length; i++) {
      const m = rows[i]!; const prior = rows.slice(0, i);
      const recent = (team: string) => prior.filter(x => x.home === team || x.away === team).slice(-perTeam);
      const hr = recent(m.home), ar = recent(m.away);
      if (hr.length < 3 || ar.length < 3) continue;
      for (const [name, pick] of Object.entries(metrics)) {
        const forAgainst = (rs: Row[], team: string) => { const f: number[] = [], a: number[] = []; for (const x of rs) { const own = x.home === team ? x.home_ : x.away_, opp = x.home === team ? x.away_ : x.home_; const fv = pick(own), av = pick(opp); if (fv !== undefined && av !== undefined) { f.push(fv); a.push(av); } } return f.length ? { f: f.reduce((p, c) => p + c, 0) / f.length, a: a.reduce((p, c) => p + c, 0) / a.length } : null; };
        const H = forAgainst(hr, m.home), A = forAgainst(ar, m.away);
        const actH = pick(m.home_), actA = pick(m.away_);
        if (!H || !A || actH === undefined || actA === undefined) continue;
        const exp = (H.f + A.a) / 2 + (A.f + H.a) / 2, act = actH + actA;
        const leagueRows = prior.filter(x => x.league === lg).slice(-300).map(x => { const a = pick(x.home_), b = pick(x.away_); return a !== undefined && b !== undefined ? a + b : undefined; }).filter((v): v is number => v !== undefined);
        if (leagueRows.length < 50) continue;
        const naive = leagueRows.reduce((p, c) => p + c, 0) / leagueRows.length;
        const e = (err[name] ??= { n: 0, model: 0, naive: 0, exp: 0, act: 0, overHit: 0, overN: 0 });
        e.n++; e.model += Math.abs(exp - act); e.naive += Math.abs(naive - act); e.exp += exp; e.act += act;
        // direction test against the league's own typical total: does "model above league average" predict "actual above league average"?
        if (Math.abs(exp - naive) >= 0.5) { e.overN++; if ((exp > naive) === (act > naive)) e.overHit++; }
      }
    }
  }
  for (const [k, v] of Object.entries(err)) console.log("BT2", season, "perTeam", perTeam, k, "n", v.n, "MAE model", (v.model / v.n).toFixed(2), "naive", (v.naive / v.n).toFixed(2), "beklenen", (v.exp / v.n).toFixed(1), "gercek", (v.act / v.n).toFixed(1), "yon-dogru", v.overN ? (100 * v.overHit / v.overN).toFixed(1) + "%" : "-", "(" + v.overN + ")");
}
