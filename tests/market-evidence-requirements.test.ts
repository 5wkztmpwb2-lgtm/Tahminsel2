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
 it("restricts every declared European goal-total contract to the four approved values",()=>{
  const ids=[
   "total-goals-over-under",
   "first-half-goals-over-under",
   "second-half-goals-over-under",
   "home-full_time-goals-over-under",
   "away-full_time-goals-over-under",
  ];
  const rows=getHistoricalGoalMarketRequirements(ids);
  expect(rows.map(row=>row.marketId)).toEqual(ids);
  for(const row of rows) expect(row.allowedLines).toEqual([0.5,1.5,2.5,3.5]);
  expect(getHistoricalGoalMarketRequirements(["home-team-total-goals-over-under","away-team-total-goals-over-under","home-team-first-half-goals-over-under","away-team-first-half-goals-over-under"])).toEqual([]);
 });

});