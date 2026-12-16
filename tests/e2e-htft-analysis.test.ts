import { describe, expect, it } from "vitest";
import { runAnalysisForClickedNesineMatch } from "../src/application/selected-match-analysis.js";
import { APPROVED_NESINE_CODE_MAPPINGS } from "../src/domain/bets/approved-nesine-code-mappings.js";
import type { HistoricalTeamMatch } from "../src/domain/analysis/historical-profile.js";

const source = {
  findFixturesForSelectedNesineMatch: async () => [],
  fetchFixture: async () => null,
  fetchStatistics: async () => ({ publiclyAccessible: false, statistics: [] }),
};
function history(): HistoricalTeamMatch[] {
  const out: HistoricalTeamMatch[] = [];
  const teams = ["A", "B", "C", "D"];
  let id = 0;
  for (let i = 0; i < 24; i += 1) {
    const home = teams[i % 4]!, away = teams[(i + 1 + (i % 3)) % 4]!;
    if (home === away) continue;
    out.push({ status: "completed", matchId: "h" + id++, competition: "Lig", kickoff: new Date(Date.UTC(2026, 10, 1 + i)).toISOString(),
      homeTeam: home, awayTeam: away, homeGoals: i % 3, awayGoals: (i + 1) % 3, homeFirstHalfGoals: Math.min(i % 2, i % 3), awayFirstHalfGoals: 0, homeOpponentStrength: 50, awayOpponentStrength: 50 });
  }
  return out;
}
describe("end-to-end HT/FT analysis without Maçkolik statistics pages", () => {
  it("produces predictions for approved HT/FT odds from feed history", async () => {
    const outcomes = [2.98, 12.4, 26, 5.41, 5.74, 6.71, 21.85, 12.75, 4.13]
      .map((o, i) => ({ selectionCode: i + 1, decimalOdds: o, available: true }));
    const run = await runAnalysisForClickedNesineMatch(
      { nesineMatchId: "n", homeTeam: "A", awayTeam: "B", competition: "Lig", kickoff: "2026-12-20T18:00:00Z",
        rawMarkets: [{ marketTypeId: 5, marketType: 2, marketSubType: 90, sourceOverUnderValue: 0, outcomes }] },
      source, history(), { asOf: new Date("2026-12-14T00:00:00Z") }, APPROVED_NESINE_CODE_MAPPINGS);
    expect(run.expertBots.marketPredictions.predictions.length).toBeGreaterThan(0);
  });
});

describe("analysis survives a failing Maçkolik lookup", () => {
  it("still produces predictions when the statistics source throws", async () => {
    const failing = { ...source, findFixturesForSelectedNesineMatch: async () => { throw new Error("Maçkolik HTTP 500"); } };
    const outcomes = [2.98, 12.4, 26, 5.41, 5.74, 6.71, 21.85, 12.75, 4.13]
      .map((o, i) => ({ selectionCode: i + 1, decimalOdds: o, available: true }));
    const run = await runAnalysisForClickedNesineMatch(
      { nesineMatchId: "n", homeTeam: "A", awayTeam: "B", competition: "Lig", kickoff: "2026-12-20T18:00:00Z",
        rawMarkets: [{ marketTypeId: 5, marketType: 2, marketSubType: 90, sourceOverUnderValue: 0, outcomes }] },
      failing as never, history(), { asOf: new Date("2026-12-14T00:00:00Z") }, APPROVED_NESINE_CODE_MAPPINGS);
    expect(run.expertBots.marketPredictions.predictions.length).toBeGreaterThan(0);
  });
});
