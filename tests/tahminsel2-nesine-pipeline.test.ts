import { describe, expect, it } from "vitest";
import { processTahminsel2NesineMarkets } from "../src/domain/bets/tahminsel2-nesine-pipeline.js";
import type { MatchAnalysisContext } from "../src/domain/analysis/match-analysis-context.js";
import type { SourceMarketLabel } from "../src/domain/bets/types.js";
import { TAHMINSEL2_MARKET_CATALOG } from "../src/domain/bets/tahminsel2-catalog.js";

const evidence={bookmaker:"nesine" as const,sourceUrl:"https://nesine.com",checkedAt:"2026-12-01T00:00:00Z"};
const context={
 fixture:{matchId:"m1",competition:"League",kickoff:"2026-12-20T18:00:00Z",homeTeam:"A",awayTeam:"B"},
 status:"ready",reason:"test",
 homeHistory:{status:"ready",reason:"test",teamProfile:{team:"A",competition:"League",overall:{matches:5,firstHalfGoalsForPerMatch:1,secondHalfGoalsForPerMatch:1,xgForPerMatch:1},home:{matches:3},away:{matches:2},leagueBaseline:{matches:10}}},
 awayHistory:{status:"ready",reason:"test",teamProfile:{team:"B",competition:"League",overall:{matches:5,firstHalfGoalsForPerMatch:1,secondHalfGoalsForPerMatch:1,xgForPerMatch:1},home:{matches:2},away:{matches:3},leagueBaseline:{matches:10}}},
 evidence:{fullTimeGoals:true,firstHalfGoals:true,secondHalfGoals:true,expectedGoals:true,mackolikMatchStatistics:false},
 mackolikStatistics:null,
} as unknown as MatchAnalysisContext;
const market=TAHMINSEL2_MARKET_CATALOG.find(item=>item.id==="total-goals-over-under");
const mappings:SourceMarketLabel[]=market?[
 {bookmaker:"nesine",rawMarketName:"Toplam Gol",rawSelectionName:"Üst",marketId:market.id,selectionId:market.selections[0]?.id??"over",verification:"verified",evidence},
]:[];
describe("Tahminsel2 Nesine pipeline",()=>{
 it("always normalizes against the restricted Tahminsel2 catalog and preserves accepted odds",()=>{
  const result=processTahminsel2NesineMarkets(context,[{
   bookmaker:"nesine",marketName:"Toplam Gol",selectionName:"Üst",line:2.5,decimalOdds:1.91,available:true,
  }],mappings);
  expect(result.normalization.accepted[0]?.decimalOdds).toBe(1.91);
  expect(result.normalization.accepted[0]?.quote.marketId).toBe(market?.id);
  expect(result.readiness.some(item=>item.marketId===market?.id)).toBe(true);
 });
 it("rejects every source label without an exact reviewed mapping",()=>{
  const result=processTahminsel2NesineMarkets(context,[{
   bookmaker:"nesine",marketName:"Bilinmeyen",selectionName:"Üst",line:2.5,decimalOdds:1.91,available:true,
  }],[]);
  expect(result.normalization.accepted).toHaveLength(0);
  expect(result.normalization.rejected).toHaveLength(1);
  expect(result.readiness.every(item=>item.status!=="ready")).toBe(true);
 });
});
