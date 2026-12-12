import { describe, expect, it } from "vitest";
import { evaluateMarketPredictions } from "../src/domain/engines/market-prediction-engine.js";
import { calculateGoalProbabilities } from "../src/domain/engines/goal-probability-model.js";
import type { GoalsAndResultEvidence } from "../src/domain/engines/expert-bots.js";
import type { MarketReadiness } from "../src/domain/analysis/market-readiness.js";

const model = calculateGoalProbabilities({
  home: { matches: 8, goalsFor: 1.75, goalsAgainst: 0.875, firstHalfGoalsFor: 0.75, firstHalfGoalsAgainst: 0.375, secondHalfGoalsFor: 1, secondHalfGoalsAgainst: 0.5, xgFor: 1.6 },
  away: { matches: 8, goalsFor: 1.125, goalsAgainst: 1.5, firstHalfGoalsFor: 0.375, firstHalfGoalsAgainst: 0.75, secondHalfGoalsFor: 0.75, secondHalfGoalsAgainst: 0.75, xgFor: 1.1 },
  league: { goalsPerMatch: 2.7, firstHalfGoalsPerMatch: 1.1, secondHalfGoalsPerMatch: 1.6, matches: 100 },
} satisfies GoalsAndResultEvidence);

const ready = (marketId: string, selectionId: string, decimalOdds = 2, line?: number): MarketReadiness => ({
  marketId, selectionId, status: "ready", reason: "test",
  missingHistoricalEvidence: [], missingMackolikStatisticKeys: [], decimalOdds,
  ...(line === undefined ? {} : { line }),
});

describe("market probability and Nesine price comparison", () => {
  it("prices only supported result, double-chance, BTTS and European goal-line outcomes", () => {
    const result = evaluateMarketPredictions([
      ready("match-result", "1", 2.4),
      ready("match-result", "X", 3.1),
      ready("double-chance", "1x", 1.4),
      ready("both-teams-to-score", "yes", 1.8),
      ready("match-result-and-btts", "1-yes", 4.1),
      ready("match-result-and-btts", "X-no", 3.8),
      ready("match-result-and-btts", "2-yes", 4.5),
      ready("match-result-and-total-goals", "1-over", 2.2, 2.5),
      ready("match-result-and-total-goals", "X-under", 3.5, 2.5),
      ready("total-goals-over-under-and-btts", "over-yes", 2.15, 2.5),
      ready("which-team-scores", "home-only", 2.2),
      ready("which-team-scores", "away-only", 3.1),
      ready("which-team-scores", "both", 1.7),
      ready("which-team-scores", "none", 8.0),
      ready("total-goals-over-under", "over", 1.9, 2.5),
      ready("first-half-goals-over-under", "under", 1.7, 1.5),
      ready("second-half-goals-over-under", "over", 2.1, 0.5),
      ready("first-half-btts", "yes", 2.15),
      ready("second-half-btts", "no", 1.75),
      ready("both-halves-btts", "yes-yes", 3.2),
      ready("half-time-full-time", "1-X", 6.5),
      ready("home-team-scores-both-halves", "yes", 2.4),
      ready("away-team-scores-both-halves", "no", 1.6),
      ready("first-half-result", "1", 2.3),
      ready("first-half-result-and-btts", "1-yes", 4.2),
      ready("first-half-result-and-total-goals", "X-over", 3.8, 1.5),
      ready("total-goals-range", "6-plus", 5.5),
      ready("first-half-score", "score-1-0", 7.2),
      ready("home-full_time-goals-over-under", "over", 2.05, 1.5),
      ready("away-full_time-goals-over-under", "under", 1.55, 1.5),
      ready("home-second_half-goals-over-under", "over", 2.3, 0.5),
      ready("away-second_half-goals-over-under", "under", 1.7, 1.5),
      ready("home-team-total-goals-over-under", "over", 2.05, 1.5),
      ready("away-team-total-goals-over-under", "under", 1.55, 1.5),
      ready("home-team-first-half-goals-over-under", "over", 2.3, 0.5),
      ready("away-team-first-half-goals-over-under", "under", 1.7, 1.5),
      ready("home-first_half-clean-sheet", "yes", 2.2),
      ready("away-full_time-clean-sheet", "no", 1.8),
    ], model);
    expect(result.predictions).toHaveLength(38);
    expect(result.predictions.every(item => item.modelProbability >= 0 && item.modelProbability <= 1)).toBe(true);
    expect(result.predictions[0]?.impliedProbability).toBeCloseTo(1 / 2.4, 8);
    expect(result.predictions[0]?.expectedReturnPerUnit).toBeCloseTo(result.predictions[0]!.modelProbability * 2.4 - 1, 8);
  });

  it("keeps full-time result-and-BTTS outcomes exhaustive", () => {
    const result = evaluateMarketPredictions([
      ready("match-result-and-btts", "1-yes"),
      ready("match-result-and-btts", "1-no"),
      ready("match-result-and-btts", "X-yes"),
      ready("match-result-and-btts", "X-no"),
      ready("match-result-and-btts", "2-yes"),
      ready("match-result-and-btts", "2-no"),
    ], model);
    expect(result.predictions).toHaveLength(6);
    expect(result.predictions.reduce((sum, item) => sum + item.modelProbability, 0)).toBeCloseTo(1, 3);
  });

  it("keeps total-goals-and-BTTS outcomes exhaustive per European line", () => {
    const result = evaluateMarketPredictions([
      ready("total-goals-over-under-and-btts", "under-yes", 2, 2.5),
      ready("total-goals-over-under-and-btts", "over-yes", 2, 2.5),
      ready("total-goals-over-under-and-btts", "under-no", 2, 2.5),
      ready("total-goals-over-under-and-btts", "over-no", 2, 2.5),
    ], model);
    expect(result.predictions).toHaveLength(4);
    expect(result.predictions.reduce((sum, item) => sum + item.modelProbability, 0)).toBeCloseTo(1, 3);
  });

  it("keeps match-result-and-total-goals outcomes exhaustive per European line", () => {
    const result = evaluateMarketPredictions([
      ready("match-result-and-total-goals", "1-under", 2, 2.5),
      ready("match-result-and-total-goals", "X-under", 2, 2.5),
      ready("match-result-and-total-goals", "2-under", 2, 2.5),
      ready("match-result-and-total-goals", "1-over", 2, 2.5),
      ready("match-result-and-total-goals", "X-over", 2, 2.5),
      ready("match-result-and-total-goals", "2-over", 2, 2.5),
    ], model);
    expect(result.predictions).toHaveLength(6);
    expect(result.predictions.reduce((sum, item) => sum + item.modelProbability, 0)).toBeCloseTo(1, 3);
  });

  it("keeps which-team-scores outcomes mutually exhaustive", () => {
    const result = evaluateMarketPredictions([
      ready("which-team-scores", "home-only"),
      ready("which-team-scores", "away-only"),
      ready("which-team-scores", "both"),
      ready("which-team-scores", "none"),
    ], model);
    expect(result.predictions).toHaveLength(4);
    expect(result.predictions.reduce((sum, item) => sum + item.modelProbability, 0)).toBeCloseTo(1, 3);
  });

  it("withholds unmodeled markets and odds that are absent", () => {
    const result = evaluateMarketPredictions([
      ready("first-half-double-chance", "1x", 2.1),
      { ...ready("match-result", "1"), decimalOdds: undefined },
    ], model);
    expect(result.predictions).toHaveLength(0);
    expect(result.withheld.map(item => item.reason)).toEqual([
      "market_semantics_not_supported_by_current_model",
      "verified_nesine_decimal_odds_missing",
    ]);
  });

  it("never prices blocked or insufficient-data market rows", () => {
    const result = evaluateMarketPredictions([
      { ...ready("match-result", "1", 2.2), status: "insufficient_data" },
      { ...ready("match-result", "2", 2.2), status: "unavailable" },
    ], model);
    expect(result.predictions).toHaveLength(0);
    expect(result.withheld).toHaveLength(0);
  });

  it("rejects quarter goal lines rather than interpreting Asian lines", () => {
    const result = evaluateMarketPredictions([
      ready("total-goals-over-under", "over", 2, 1.75),
    ], model);
    expect(result.predictions).toHaveLength(0);
    expect(result.withheld[0]?.reason).toBe("market_semantics_not_supported_by_current_model");
  });
});
