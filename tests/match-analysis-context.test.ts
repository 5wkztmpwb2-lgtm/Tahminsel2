import { describe, expect, it } from "vitest";
import { buildMatchAnalysisContext } from "../src/domain/analysis/match-analysis-context.js";
import type { HistoricalTeamMatch } from "../src/domain/analysis/historical-profile.js";

const asOf = new Date("2026-12-01T00:00:00Z");
const fixture={matchId:"upcoming-1",competition:"League",kickoff:"2026-12-20T18:00:00Z",homeTeam:"Alpha",awayTeam:"Beta"};
const history:HistoricalTeamMatch[]=[
 ...[1,2,3].map((n)=>({status:"completed" as const,matchId:"a"+n,competition:"League",kickoff:`2026-11-${String(n).padStart(2,"0")}T18:00:00Z`,homeTeam:"Alpha",awayTeam:"Opponent "+n,homeGoals:2,awayGoals:1,homeFirstHalfGoals:1,awayFirstHalfGoals:0,homeXg:1.4})),
 ...[1,2,3].map((n)=>({status:"completed" as const,matchId:"b"+n,competition:"League",kickoff:`2026-10-${String(n).padStart(2,"0")}T18:00:00Z`,homeTeam:"Opponent "+n,awayTeam:"Beta",homeGoals:1,awayGoals:1,homeFirstHalfGoals:0,awayFirstHalfGoals:1,awayXg:1.1})),
];
describe("match analysis context",()=>{
 it("joins both team profiles and exposes only available evidence",()=>{
  const r=buildMatchAnalysisContext(fixture,history,null,{asOf});
  expect(r.status).toBe("ready");
  expect(r.homeHistory.teamProfile?.overall.matches).toBe(3);
  expect(r.awayHistory.teamProfile?.overall.matches).toBe(3);
  expect(r.evidence.fullTimeGoals).toBe(true);
  expect(r.evidence.firstHalfGoals).toBe(true);
  expect(r.evidence.expectedGoals).toBe(false);
  expect(r.evidence.mackolikMatchStatistics).toBe(false);
  expect(r.mackolikStatistics).toBeNull();
 });
 it("does not enable half-goal evidence when even one sampled match lacks half-time scores",()=>{
  const partialHalfHistory=history.map((row,index)=>index===0?{...row,homeFirstHalfGoals:undefined,awayFirstHalfGoals:undefined}:row);
  const r=buildMatchAnalysisContext(fixture,partialHalfHistory,null,{asOf});
  expect(r.status).toBe("ready");
  expect(r.evidence.firstHalfGoals).toBe(false);
  expect(r.evidence.secondHalfGoals).toBe(false);
 });
 it("enables xG evidence only when every sampled match has xG for both teams",()=>{
  const completeXg=history.map(row=>({...row,homeXg:row.homeXg ?? 1.0,awayXg:row.awayXg ?? 1.0}));
  const r=buildMatchAnalysisContext(fixture,completeXg,null,{asOf});
  expect(r.evidence.expectedGoals).toBe(true);
  const partial=buildMatchAnalysisContext(fixture,history,null,{asOf});
  expect(partial.evidence.expectedGoals).toBe(false);
 });
 it("marks a one-sided historical sample partial, not ready",()=>{
  const r=buildMatchAnalysisContext(fixture,history.filter(x=>x.homeTeam==="Alpha"),null,{asOf});
  expect(r.status).toBe("partial");
  expect(r.awayHistory.status).toBe("insufficient_data");
  expect(r.evidence.fullTimeGoals).toBe(false);
  expect(r.evidence.firstHalfGoals).toBe(false);
  expect(r.evidence.secondHalfGoals).toBe(false);
  expect(r.evidence.expectedGoals).toBe(false);
 });
 it("rejects a fixture that is not upcoming",()=>{
  const r=buildMatchAnalysisContext({...fixture,kickoff:"2026-11-20T18:00:00Z"},history,null,{asOf});
  expect(r.status).toBe("invalid_fixture");
  expect(r.evidence.fullTimeGoals).toBe(false);
 });
 it("does not accept unverified Maçkolik statistics",()=>{
  const r=buildMatchAnalysisContext(fixture,history,{accepted:false,reason:"identity_not_verified"},{asOf});
  expect(r.evidence.mackolikMatchStatistics).toBe(false);
  expect(r.mackolikStatistics).toBeNull();
 });
 it("does not expose forged accepted statistics with malformed or duplicate rows",()=>{
  const malformed=buildMatchAnalysisContext(fixture,history,{
   accepted:true,reason:"statistics_accepted",matchId:"MK-1",
   statistics:[{key:"shots",value:-1,period:"match"}]
  },{asOf});
  expect(malformed.evidence.mackolikMatchStatistics).toBe(false);
  expect(malformed.mackolikStatistics).toBeNull();
  const duplicate=buildMatchAnalysisContext(fixture,history,{
   accepted:true,reason:"statistics_accepted",matchId:"MK-1",
   statistics:[{key:"shots",value:3,period:"match"},{key:" SHOTS ",value:4,period:"match"}]
  },{asOf});
  expect(duplicate.evidence.mackolikMatchStatistics).toBe(false);
  expect(duplicate.mackolikStatistics).toBeNull();
 });
 it("requires a non-empty verified Maçkolik match ID before exposing statistics",()=>{
  const r=buildMatchAnalysisContext(fixture,history,{
   accepted:true,reason:"statistics_accepted",matchId:" ",
   statistics:[{key:"shots",value:3,period:"match"}]
  },{asOf});
  expect(r.evidence.mackolikMatchStatistics).toBe(false);
  expect(r.mackolikStatistics).toBeNull();
 });
});
