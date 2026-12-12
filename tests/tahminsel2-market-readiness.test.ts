import { describe, expect, it } from "vitest";
import { TAHMINSEL2_MARKET_CATALOG } from "../src/domain/bets/tahminsel2-catalog.js";
import { getHistoricalGoalMarketRequirements, HISTORICAL_GOAL_MARKET_IDS } from "../src/domain/analysis/market-evidence-requirements.js";
import { INITIAL_MARKET_CATALOG } from "../src/domain/bets/catalog.js";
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
  it("keeps the historical contract registry unique and non-empty", () => {
    expect(new Set(HISTORICAL_GOAL_MARKET_IDS).size).toBe(HISTORICAL_GOAL_MARKET_IDS.length);
    const contracts = getHistoricalGoalMarketRequirements(HISTORICAL_GOAL_MARKET_IDS);
    expect(contracts).toHaveLength(HISTORICAL_GOAL_MARKET_IDS.length);
    expect(contracts.every(row => row.historical.length > 0 || row.mackolikStatisticKeys.length > 0)).toBe(true);
  });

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


  it("accounts for every public market as contracted or explicitly blocked", () => {
    const catalogIds = TAHMINSEL2_MARKET_CATALOG.map(market => market.id);
    const contractIds = getHistoricalGoalMarketRequirements(catalogIds).map(row => row.marketId);
    const expectedBlockedIds = catalogIds.filter(id => !contractIds.includes(id)).sort();
    const actualBlockedIds = evaluateTahminsel2MarketReadiness(context, [])
      .filter(row => row.status === "invalid_requirement")
      .map(row => row.marketId)
      .sort();

    expect(new Set(contractIds).size).toBe(contractIds.length);
    expect(actualBlockedIds).toEqual(expectedBlockedIds);
    expect(evaluateTahminsel2MarketReadiness(context, []).map(row => row.marketId).sort())
      .toEqual([...catalogIds].sort());
  });

  it("contracts reviewed match-result markets but leaves unsupported scoreline and event markets blocked", () => {
    const requirements = getHistoricalGoalMarketRequirements([
      "match-result", "double-chance", "draw-no-bet", "handicap-match-result",
      "match-score", "first-half-score", "winning-margin", "team-to-qualify",
      "penalty-shootout-winner",
    ]);
    expect(requirements.map(row => row.marketId).sort()).toEqual([
      "double-chance", "draw-no-bet", "first-half-score", "handicap-match-result", "match-result",
    ]);
    const blocked = evaluateTahminsel2MarketReadiness(context, []).filter(row =>
      ["match-score", "first-half-score", "winning-margin", "team-to-qualify", "penalty-shootout-winner"].includes(row.marketId)
    );
    expect(blocked).toHaveLength(5);
    expect(blocked.every(row => row.status === "invalid_requirement")).toBe(true);
  });

  it("does not let generic Maçkolik statistics unlock uncontracted statistical markets", () => {
    const withGenericStatistics = {
      ...context,
      evidence: { ...context.evidence, mackolikMatchStatistics: true },
      mackolikStatistics: {
        accepted: true,
        reason: "statistics_accepted",
        matchId: "mackolik-verified-1",
        statistics: [{ key: "shots", value: 9, period: "match" }],
      },
    } as unknown as MatchAnalysisContext;
    const result = evaluateTahminsel2MarketReadiness(withGenericStatistics, []);
    const statisticalMarkets = TAHMINSEL2_MARKET_CATALOG.filter(market =>
      ["corners", "cards", "offsides", "shots", "throw_ins", "fouls", "passes", "possession", "team_stats"].includes(market.family)
    );
    expect(statisticalMarkets.length).toBeGreaterThan(0);
    const rows = result.filter(row => statisticalMarkets.some(market => market.id === row.marketId));
    expect(rows).toHaveLength(statisticalMarkets.length);
    expect(rows.every(row =>
      row.status === "invalid_requirement" &&
      row.reason === "market_requirement_missing_or_ambiguous"
    )).toBe(true);
  });

  it("never marks a market ready without an explicit verified Nesine quote", () => {
    const result = evaluateTahminsel2MarketReadiness(context, []);
    expect(result.every(row => row.status !== "ready")).toBe(true);
  });

  it("publishes only verified non-player markets with market-level Nesine evidence", () => {
    expect(TAHMINSEL2_MARKET_CATALOG.length).toBeGreaterThan(0);
    expect(TAHMINSEL2_MARKET_CATALOG.every(market =>
      market.family !== "player_stats" &&
      market.verification === "verified" &&
      market.evidence?.some(item => item.bookmaker === "nesine") === true
    )).toBe(true);
    expect(TAHMINSEL2_MARKET_CATALOG.some(market => market.family === "player_stats")).toBe(false);
    expect(TAHMINSEL2_MARKET_CATALOG.length).toBeLessThanOrEqual(INITIAL_MARKET_CATALOG.length);
  });
});
