// Walk-forward backtest of the goal bot on a finished football-data.co.uk season. Offline measurement only.
import { parseFootballDataCsv } from "../src/domain/matches/football-data-source.js";
import { buildHistoricalTeamProfile, type HistoricalTeamMatch } from "../src/domain/analysis/historical-profile.js";
import { runGoalsAndResultBot } from "../src/domain/engines/expert-bots.js";
import { calculateGoalProbabilities } from "../src/domain/engines/goal-probability-model.js";
import { buildBotPicks } from "../src/domain/bot-picks/bot-picks.js";

const season = process.argv[2] ?? "2526";
const leagues = ["E0", "D1", "I1", "SP1", "F1", "T1", "N1", "P1", "B1", "G1"];
const acc: Record<string, { n: number; hit: number }> = {};
const add = (k: string, ok: boolean) => { const a = (acc[k] ??= { n: 0, hit: 0 }); a.n++; if (ok) a.hit++; };
let sumExp = 0, sumAct = 0, nExp = 0, sumHome = 0, sumHomeAct = 0;
const side = (h: number, a: number) => (h > a ? "1" : h === a ? "0" : "2");
const range = (t: number) => (t <= 1 ? "0-1 Gol" : t <= 3 ? "2-3 Gol" : t <= 5 ? "4-5 Gol" : "6+ Gol");
for (const lg of leagues) {
  const res = await fetch(`https://www.football-data.co.uk/mmz4281/${season}/${lg}.csv`);
  if (!res.ok) { console.log("skip", lg, res.status); continue; }
  const rows = parseFootballDataCsv(lg, await res.text()).sort((a, b) => a.date - b.date);
  const hist: HistoricalTeamMatch[] = rows.map((m, i) => ({ status: "completed", matchId: String(i), competition: lg, kickoff: new Date(m.date).toISOString(), homeTeam: m.home, awayTeam: m.away, homeGoals: m.goals.home, awayGoals: m.goals.away, ...(m.goals.homeHt !== undefined ? { homeFirstHalfGoals: m.goals.homeHt, awayFirstHalfGoals: m.goals.awayHt } : {}) }));
  for (let i = 0; i < rows.length; i++) {
    const m = rows[i]!; if (i < 60) continue;
    const asOf = new Date(m.date); const prior = hist.slice(0, i).filter(x => Date.parse(x.kickoff) < m.date);
    const home = buildHistoricalTeamProfile(prior, m.home, lg, { asOf, maximumMatches: 10 });
    const away = buildHistoricalTeamProfile(prior, m.away, lg, { asOf, maximumMatches: 10 });
    const ctx = { status: "ready", reason: "", fixture: {} as never, homeHistory: home, awayHistory: away, evidence: {} as never, mackolikStatistics: null } as never;
    const bot = runGoalsAndResultBot(ctx);
    if (bot.status !== "ready") continue;
    const gp = calculateGoalProbabilities(bot.evidence);
    if (gp.status === "blocked") continue;
    const F = Number(process.env.HF ?? 1), G = Number(process.env.AF ?? 1);
    const scaled = { ...gp, expectedGoals: { home: gp.expectedGoals.home * F, away: gp.expectedGoals.away * G, total: gp.expectedGoals.home * F + gp.expectedGoals.away * G } };
    const t = buildBotPicks(scaled as never, null).table;
    if (!t.ms) continue;
    const { home: gh, away: ga } = m.goals; const tot = gh + ga;
    sumExp += gp.expectedGoals.total; sumAct += tot; nExp++; sumHome += gp.expectedGoals.home; sumHomeAct += gh;
    add("MS", t.ms === side(gh, ga)); add("TGA", t.tga === range(tot)); add("Skor", t.score === gh + "-" + ga);
    add("MS+KG", t.msKg === side(gh, ga).replace("0", "X") + " ve " + (gh > 0 && ga > 0 ? "Var" : "Yok") || t.msKg === (side(gh, ga) === "0" ? "0" : side(gh, ga)) + " ve " + (gh > 0 && ga > 0 ? "Var" : "Yok"));
    add("baz: hep ev sahibi", side(gh, ga) === "1"); add("baz: hep 2-3 gol", range(tot) === "2-3 Gol");
    add("TGA marj. en olası", range(tot) === (Object.entries(gp.fullTime.goalRanges).sort((a, b) => b[1] - a[1])[0]![0] === "2-3" ? "2-3 Gol" : Object.entries(gp.fullTime.goalRanges).sort((a, b) => b[1] - a[1])[0]![0] === "0-1" ? "0-1 Gol" : Object.entries(gp.fullTime.goalRanges).sort((a, b) => b[1] - a[1])[0]![0] === "4-5" ? "4-5 Gol" : "6+ Gol"));
  }
}
console.log("BT season", season, "maç", nExp);
console.log("BT beklenen toplam gol", (sumExp / nExp).toFixed(2), "gerçek", (sumAct / nExp).toFixed(2), "| ev beklenen", (sumHome / nExp).toFixed(2), "gerçek", (sumHomeAct / nExp).toFixed(2));
for (const [k, v] of Object.entries(acc)) console.log("BT", k, v.n, (100 * v.hit / v.n).toFixed(1) + "%");
