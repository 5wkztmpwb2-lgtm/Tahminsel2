import { describe, expect, it } from "vitest";
import { getHistoricalGoalMarketRequirements, HISTORICAL_GOAL_MARKET_IDS } from "../src/domain/analysis/market-evidence-requirements.js";
import { INITIAL_MARKET_CATALOG } from "../src/domain/bets/catalog.js";
import { TAHMINSEL2_MARKET_CATALOG } from "../src/domain/bets/tahminsel2-catalog.js";

describe("explicit historical market requirements",()=>{
 it("returns contracts only for reviewed exact goal-market IDs",()=>{
  const rows=getHistoricalGoalMarketRequirements(["total-goals-over-under","total-shots-over-under","player-to-score","total-goals-over-under"]);
  expect(rows).toHaveLength(1);
  expect(rows[0]?.marketId).toBe("total-goals-over-under");
  expect(rows[0]?.historical).toContain("full_time_goals");
 });
 it("declares first-half scoreline probabilities against first-half goal evidence",()=>{
  expect(getHistoricalGoalMarketRequirements(["first-half-score"])).toEqual([{
   marketId:"first-half-score",historical:["first_half_goals"],mackolikStatisticKeys:[]
  }]);
 });
 it("does not invent Maçkolik stat keys for statistical markets",()=>{
  expect(getHistoricalGoalMarketRequirements(["total-shots-over-under","team-possession"])).toEqual([]);
 });
 it("keeps requirements unique and stable",()=>{
  expect(new Set(HISTORICAL_GOAL_MARKET_IDS).size).toBe(HISTORICAL_GOAL_MARKET_IDS.length);
 });
 it("maps every reviewed requirement to an exact canonical catalog ID",()=>{
  const catalogIds=new Set(INITIAL_MARKET_CATALOG.map(market=>market.id));
  expect(HISTORICAL_GOAL_MARKET_IDS.filter(id=>!catalogIds.has(id))).toEqual([]);
 });
 it("never publishes player markets in the personal Tahminsel2 catalog",()=>{
  expect(TAHMINSEL2_MARKET_CATALOG.some(market=>market.family==="player_stats")).toBe(false);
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
  const teamGoalRows=getHistoricalGoalMarketRequirements(["home-team-total-goals-over-under","away-team-total-goals-over-under","home-team-first-half-goals-over-under","away-team-first-half-goals-over-under"]);
  expect(teamGoalRows.map(row=>row.marketId)).toEqual(["home-team-total-goals-over-under","away-team-total-goals-over-under","home-team-first-half-goals-over-under","away-team-first-half-goals-over-under"]);
  for(const row of teamGoalRows) expect(row.allowedLines).toEqual([0.5,1.5,2.5,3.5]);
 });

});