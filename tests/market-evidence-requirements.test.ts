import { describe, expect, it } from "vitest";
import { getHistoricalGoalMarketRequirements, HISTORICAL_GOAL_MARKET_IDS } from "../src/domain/analysis/market-evidence-requirements.js";

describe("explicit historical market requirements",()=>{
 it("returns contracts only for reviewed exact goal-market IDs",()=>{
  const rows=getHistoricalGoalMarketRequirements(["total-goals-over-under","total-shots-over-under","player-to-score","total-goals-over-under"]);
  expect(rows).toHaveLength(1);
  expect(rows[0]?.marketId).toBe("total-goals-over-under");
  expect(rows[0]?.historical).toContain("full_time_goals");
 });
 it("does not invent Maçkolik stat keys for statistical markets",()=>{
  expect(getHistoricalGoalMarketRequirements(["total-shots-over-under","team-possession"])).toEqual([]);
 });
 it("keeps requirements unique and stable",()=>{
  expect(new Set(HISTORICAL_GOAL_MARKET_IDS).size).toBe(HISTORICAL_GOAL_MARKET_IDS.length);
 });
});
