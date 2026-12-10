import { describe, expect, it } from "vitest";
import { evaluateMarketReadiness, type MarketEvidenceRequirement } from "../src/domain/analysis/market-readiness.js";
import type { MatchAnalysisContext } from "../src/domain/analysis/match-analysis-context.js";
import type { CanonicalMarket } from "../src/domain/bets/types.js";

const market:CanonicalMarket={id:"total-goals",family:"goals",labelTr:"Toplam Gol",verification:"verified",evidence:[{bookmaker:"nesine",sourceUrl:"https://nesine.com",checkedAt:"2026-12-01T00:00:00Z"}],selections:[{id:"over",labelTr:"Üst",verification:"verified",evidence:[{bookmaker:"nesine",sourceUrl:"https://nesine.com",checkedAt:"2026-12-01T00:00:00Z"}]}]};
const context={fixture:{matchId:"m1",competition:"League",kickoff:"2026-12-20T18:00:00Z",homeTeam:"A",awayTeam:"B"},status:"ready",reason:"ok",homeHistory:{status:"ready",reason:"ok",teamProfile:{team:"A",competition:"League",overall:{matches:5,firstHalfGoalsForPerMatch:1,secondHalfGoalsForPerMatch:1,xgForPerMatch:1.2},home:{matches:3},away:{matches:2},leagueBaseline:{matches:20}}},awayHistory:{status:"ready",reason:"ok",teamProfile:{team:"B",competition:"League",overall:{matches:5,firstHalfGoalsForPerMatch:1,secondHalfGoalsForPerMatch:1,xgForPerMatch:1.1},home:{matches:2},away:{matches:3},leagueBaseline:{matches:20}}},evidence:{fullTimeGoals:true,firstHalfGoals:true,secondHalfGoals:true,expectedGoals:true,mackolikMatchStatistics:false},mackolikStatistics:null} as unknown as MatchAnalysisContext;
const req:MarketEvidenceRequirement[]=[{marketId:"total-goals",historical:["full_time_goals","first_half_goals"],mackolikStatisticKeys:[]}];
const quote=[{marketId:"total-goals",bookmaker:"nesine" as const,available:true,mappingVerified:true,line:2.5}];
describe("market evidence readiness",()=>{
 it("opens only markets with an explicit evidence contract and verified Nesine quote",()=>{
  expect(evaluateMarketReadiness(context,[market],req,quote)[0]?.status).toBe("ready");
 });
 it("fails closed when the market evidence contract is absent",()=>{
  expect(evaluateMarketReadiness(context,[market],[],quote)[0]?.status).toBe("invalid_requirement");
 });
 it("does not accept unverified or ambiguous quotes",()=>{
  expect(evaluateMarketReadiness(context,[market],req,[{...quote[0]!,mappingVerified:false}])[0]?.status).toBe("unavailable");
  expect(evaluateMarketReadiness(context,[market],req,[quote[0]!,quote[0]!])[0]?.status).toBe("unavailable");
 });
 it("requires exact Maçkolik statistic keys when a market contract declares them",()=>{
  const needs:MarketEvidenceRequirement[]=[{marketId:"total-goals",historical:[],mackolikStatisticKeys:["shots_on_target"]}];
  const r=evaluateMarketReadiness(context,[market],needs,quote)[0]!;
  expect(r.status).toBe("insufficient_data");
  expect(r.missingMackolikStatisticKeys).toEqual(["shots_on_target"]);
 });
 it("rejects quarter lines and permits only European half lines",()=>{
  expect(evaluateMarketReadiness(context,[market],req,[{...quote[0]!,line:2.25}])[0]?.status).toBe("unavailable");
 });
});
