import { describe, expect, it } from "vitest";
import { TAHMINSEL2_MARKET_CATALOG } from "../src/domain/bets/tahminsel2-catalog.js";
import { evaluateTahminsel2MarketReadiness } from "../src/domain/analysis/tahminsel2-market-readiness.js";
import type { MatchAnalysisContext } from "../src/domain/analysis/match-analysis-context.js";

const context = {
  fixture: { matchId: "m1", competition: "League", kickoff: "2026-12-20T18:00:00Z", homeTeam: "A", awayTeam: "B" },
  status: "ready", reason: "test",
  homeHistory: { status: "ready", reason: "test", teamProfile: { team: "A", competition: "League", overall: { matches: 5, firstHalfGoalsForPerMatch: 1, secondHalfGoalsForPerMatch: 1, xgForPerMatch: 1 }, home: { matches: 3 }, away: { matches: 2 }, leagueBaseline: { matches: 10 } } },
  awayHistory: { status: "ready", reason: "test", teamProfile: { team: "B", competition: "League", overall: { matches: 5, firstHalfGoalsForPerMatch: 1, secondHalfGoalsForPerMatch: 1, xgForPerMatch: 1 }, home: { matches: 2 }, away: { matches: 3 }, leagueBaseline: { matches: 10 } } },
  evidence: { fullTimeGoals: true, firstHalfGoals: true, secondHalfGoals: true, expectedGoals: true, mackolikMatchStatistics: false },
  mackolikStatistics: null,
} as unknown as MatchAnalysisContext;

describe("Tahminsel2 market readiness integration", () => {
  it("evaluates the exact public catalog without requiring callers to rebuild contracts", () => {
    const result = evaluateTahminsel2MarketReadiness(context, []);
    expect(result.map(row => row.marketId)).toEqual(TAHMINSEL2_MARKET_CATALOG.map(market => market.id));
    expect(result.length).toBe(TAHMINSEL2_MARKET_CATALOG.length);
  });

  it("keeps markets without a reviewed evidence contract blocked", () => {
    const result = evaluateTahminsel2MarketReadiness(context, []);
    const unsupported = result.filter(row => row.reason === "market_requirement_missing_or_ambiguous");
    expect(unsupported.length).toBeGreaterThan(0);
    expect(unsupported.every(row => row.status === "invalid_requirement")).toBe(true);
  });

  it("never marks a market ready without an explicit verified Nesine quote", () => {
    const result = evaluateTahminsel2MarketReadiness(context, []);
    expect(result.every(row => row.status !== "ready")).toBe(true);
  });
});
