import { describe, expect, it } from "vitest";
import { evaluateMarketReadiness, type MarketEvidenceRequirement } from "../src/domain/analysis/market-readiness.js";
import type { MatchAnalysisContext } from "../src/domain/analysis/match-analysis-context.js";
import type { CanonicalMarket } from "../src/domain/bets/types.js";

const evidence={bookmaker:"nesine" as const,sourceUrl:"https://nesine.com",checkedAt:"2026-12-01T00:00:00Z"};
const market:CanonicalMarket={id:"total-goals",family:"goals",labelTr:"Toplam Gol",verification:"verified",evidence:[evidence],linePolicy:"european_half",selections:[
 {id:"over",labelTr:"Üst",verification:"verified",evidence:[evidence]},
 {id:"under",labelTr:"Alt",verification:"verified",evidence:[evidence]},
]};
const context={fixture:{matchId:"m1",competition:"League",kickoff:"2026-12-20T18:00:00Z",homeTeam:"A",awayTeam:"B"},status:"ready",reason:"ok",homeHistory:{status:"ready",reason:"ok",teamProfile:{team:"A",competition:"League",overall:{matches:5,firstHalfGoalsForPerMatch:1,secondHalfGoalsForPerMatch:1,xgForPerMatch:1.2},home:{matches:3},away:{matches:2},leagueBaseline:{matches:20,goalsPerMatch:2.6,firstHalfGoalsPerMatch:1.1,firstHalfMatches:18,secondHalfGoalsPerMatch:1.5,secondHalfMatches:18}}},awayHistory:{status:"ready",reason:"ok",teamProfile:{team:"B",competition:"League",overall:{matches:5,firstHalfGoalsForPerMatch:1,secondHalfGoalsForPerMatch:1,xgForPerMatch:1.1},home:{matches:2},away:{matches:3},leagueBaseline:{matches:20,goalsPerMatch:2.6,firstHalfGoalsPerMatch:1.1,firstHalfMatches:18,secondHalfGoalsPerMatch:1.5,secondHalfMatches:18}}},evidence:{fullTimeGoals:true,firstHalfGoals:true,secondHalfGoals:true,expectedGoals:true,mackolikMatchStatistics:false},mackolikStatistics:null} as unknown as MatchAnalysisContext;
const req:MarketEvidenceRequirement[]=[{marketId:"total-goals",historical:["full_time_goals","first_half_goals"],mackolikStatisticKeys:[]}];
const quote={marketId:"total-goals",selectionId:"over",bookmaker:"nesine" as const,available:true,mappingVerified:true,line:2.5};
describe("market evidence readiness",()=>{
 it("opens an outcome only with an explicit contract and verified Nesine quote",()=>{
  expect(evaluateMarketReadiness(context,[market],req,[quote])[0]?.status).toBe("ready");
 });
 it("preserves the exact source price on a ready market outcome",()=>{
  const priced=evaluateMarketReadiness(context,[market],req,[{...quote,decimalOdds:1.87}])[0]!;
  expect(priced.status).toBe("ready");
  expect(priced.decimalOdds).toBe(1.87);
 });
 it("fails closed when the market evidence contract is absent",()=>{
  expect(evaluateMarketReadiness(context,[market],[],[quote])[0]?.status).toBe("invalid_requirement");
 });
 it("rejects unverified quotes and duplicate selection/line identities",()=>{
  expect(evaluateMarketReadiness(context,[market],req,[{...quote,mappingVerified:false}])[0]?.status).toBe("unavailable");
  const duplicateRows=evaluateMarketReadiness(context,[market],req,[quote,quote]);
  expect(duplicateRows).toHaveLength(2);
  expect(duplicateRows.every(row=>row.status==="unavailable" && row.reason==="duplicate_selection_line_quote")).toBe(true);
  expect(evaluateMarketReadiness(context,[market],req,[quote,{...quote}]).every(row=>row.status==="unavailable")).toBe(true);
 });
 it("requires exact Maçkolik statistic keys when a contract declares them",()=>{
  const needs:MarketEvidenceRequirement[]=[{marketId:"total-goals",historical:[],mackolikStatisticKeys:["shots_on_target"],mackolikStatisticPeriod:"match"}];
  const r=evaluateMarketReadiness(context,[market],needs,[quote])[0]!;
  expect(r.status).toBe("insufficient_data");
  expect(r.missingMackolikStatisticKeys).toEqual(["shots_on_target"]);
 });
 it("rejects European half lines outside the product's four approved goal lines even without an allowlist",()=>{
  for(const line of [4.5,5.5,6.5]){
   expect(evaluateMarketReadiness(context,[market],req,[{...quote,line}])[0]?.status).toBe("unavailable");
  }
  for(const line of [0.5,1.5,2.5,3.5]){
   expect(evaluateMarketReadiness(context,[market],req,[{...quote,line}])[0]?.status).toBe("ready");
  }
 });
 it("rejects quarter lines and requires a line for European half-line markets",()=>{
  expect(evaluateMarketReadiness(context,[market],req,[{...quote,line:2.25}])[0]?.status).toBe("unavailable");
  expect(evaluateMarketReadiness(context,[market],req,[{...quote,line:undefined}])[0]?.status).toBe("unavailable");
 });
 it("evaluates multiple outcomes and European lines independently",()=>{
  const rows=evaluateMarketReadiness(context,[market],req,[
   {...quote,line:0.5},{...quote,line:1.5},{...quote,selectionId:"under",line:2.5},{...quote,selectionId:"under",line:3.5},
  ]);
  expect(rows).toHaveLength(4);
  expect(rows.every(row=>row.status==="ready")).toBe(true);
  expect(rows.map(row=>row.line)).toEqual([0.5,1.5,2.5,3.5]);
 });
 it("enforces the exact four permitted goal-total lines when the market contract declares them",()=>{
  const restricted:MarketEvidenceRequirement[]=[{...req[0]!,allowedLines:[0.5,1.5,2.5,3.5]}];
  for(const line of [0.5,1.5,2.5,3.5]){
   expect(evaluateMarketReadiness(context,[market],restricted,[{...quote,line}])[0]?.status).toBe("ready");
  }
  for(const line of [4.5,5.5]){
   expect(evaluateMarketReadiness(context,[market],restricted,[{...quote,line}])[0]?.status).toBe("unavailable");
  }
  expect(evaluateMarketReadiness(context,[market],restricted,[{...quote,line:2.25}])[0]?.status).toBe("unavailable");
 });

 it("applies the reviewed goal-line allowlist to both halves independently",()=>{
  const bothHalves:CanonicalMarket={...market,id:"both-halves",linePolicy:undefined,selectionModel:"both_halves_over_under"};
  const bothHalvesRequirement:MarketEvidenceRequirement[]=[{marketId:"both-halves",historical:["first_half_goals","second_half_goals"],mackolikStatisticKeys:[],allowedLines:[0.5,1.5,2.5,3.5]}];
  const baseQuote={marketId:"both-halves",selectionId:"over",bookmaker:"nesine" as const,available:true,mappingVerified:true};
  expect(evaluateMarketReadiness(context,[bothHalves],bothHalvesRequirement,[{...baseQuote,firstHalfLine:1.5,secondHalfLine:3.5}])[0]?.status).toBe("ready");
  for(const invalidLine of [4.5,2.25]){
   const row=evaluateMarketReadiness(context,[bothHalves],bothHalvesRequirement,[{...baseQuote,firstHalfLine:invalidLine,secondHalfLine:2.5}])[0];
   expect(row?.status).toBe("unavailable");
  }
  const invalidSecond=evaluateMarketReadiness(context,[bothHalves],bothHalvesRequirement,[{...baseQuote,firstHalfLine:2.5,secondHalfLine:5.5}])[0];
  expect(invalidSecond?.status).toBe("unavailable");
 });
 it("rejects duplicate historical fields and duplicate normalized statistic keys",()=>{
  const duplicateHistory:MarketEvidenceRequirement[]=[{marketId:"total-goals",historical:["full_time_goals","full_time_goals"],mackolikStatisticKeys:[]}];
  expect(evaluateMarketReadiness(context,[market],duplicateHistory,[quote])[0]?.status).toBe("invalid_requirement");
  const duplicateStats:MarketEvidenceRequirement[]=[{marketId:"total-goals",historical:[],mackolikStatisticKeys:["shots"," SHOTS "],mackolikStatisticPeriod:"match"}];
  expect(evaluateMarketReadiness(context,[market],duplicateStats,[quote])[0]?.status).toBe("invalid_requirement");
 });
 it("rejects malformed or duplicate allowed-line contracts",()=>{
  expect(evaluateMarketReadiness(context,[market],[{...req[0]!,allowedLines:[0.5,0.5]}],[quote])[0]?.status).toBe("invalid_requirement");
  expect(evaluateMarketReadiness(context,[market],[{...req[0]!,allowedLines:[]}],[quote])[0]?.status).toBe("invalid_requirement");
 });
 it("rejects lines on static markets and enforces handicap-line semantics",()=>{
  const staticMarket:CanonicalMarket={...market,id:"static-result",linePolicy:undefined};
  const staticRequirement:MarketEvidenceRequirement[]=[{marketId:"static-result",historical:[],mackolikStatisticKeys:[]}];
  const staticQuote={...quote,marketId:"static-result",line:undefined};
  expect(evaluateMarketReadiness(context,[staticMarket],staticRequirement,[{...staticQuote,line:1.5}])[0]?.status).toBe("unavailable");
  const handicap:CanonicalMarket={...market,id:"handicap-result",linePolicy:"european_handicap"};
  const handicapRequirement:MarketEvidenceRequirement[]=[{marketId:"handicap-result",historical:[],mackolikStatisticKeys:[]}];
  const handicapQuote={...quote,marketId:"handicap-result",line:0.5};
  expect(evaluateMarketReadiness(context,[handicap],handicapRequirement,[handicapQuote])[0]?.status).toBe("ready");
  expect(evaluateMarketReadiness(context,[handicap],handicapRequirement,[{...handicapQuote,selectionId:"X",line:0.5}])[0]?.status).toBe("unavailable");
  expect(evaluateMarketReadiness(context,[handicap],handicapRequirement,[{...handicapQuote,line:0.25}])[0]?.status).toBe("unavailable");
 });

 it("blocks home-away split evidence when either venue sample has fewer than two matches",()=>{
  const needs:MarketEvidenceRequirement[]=[{marketId:"total-goals",historical:["home_away_split"],mackolikStatisticKeys:[]}];
  const sparseHome={...context,
   homeHistory:{...context.homeHistory,teamProfile:{...context.homeHistory.teamProfile!,home:{matches:1}}},
   awayHistory:{...context.awayHistory,teamProfile:{...context.awayHistory.teamProfile!,away:{matches:3}}}
  } as unknown as MatchAnalysisContext;
  expect(evaluateMarketReadiness(sparseHome,[market],needs,[quote])[0]?.status).toBe("insufficient_data");
  const sparseAway={...context,
   homeHistory:{...context.homeHistory,teamProfile:{...context.homeHistory.teamProfile!,home:{matches:3}}},
   awayHistory:{...context.awayHistory,teamProfile:{...context.awayHistory.teamProfile!,away:{matches:1}}}
  } as unknown as MatchAnalysisContext;
  expect(evaluateMarketReadiness(sparseAway,[market],needs,[quote])[0]?.status).toBe("insufficient_data");
 });
 it("requires the exact Maçkolik statistic period declared by the contract",()=>{
  const needs:MarketEvidenceRequirement[]=[{marketId:"total-goals",historical:[],mackolikStatisticKeys:["shots_on_target"],mackolikStatisticPeriod:"first_half"}];
  const wrongPeriod={...context,mackolikStatistics:{accepted:true,statistics:[{key:"shots_on_target",value:5,period:"match"}]}} as unknown as MatchAnalysisContext;
  const wrong=evaluateMarketReadiness(wrongPeriod,[market],needs,[quote])[0]!;
  expect(wrong.status).toBe("insufficient_data");
  expect(wrong.missingMackolikStatisticKeys).toEqual(["shots_on_target"]);
  const exactPeriod={...context,mackolikStatistics:{accepted:true,statistics:[{key:"shots_on_target",value:5,period:"first_half"}]}} as unknown as MatchAnalysisContext;
  expect(evaluateMarketReadiness(exactPeriod,[market],needs,[quote])[0]?.status).toBe("ready");
 });
 it("rejects statistic contracts that omit their period",()=>{
  const needs:MarketEvidenceRequirement[]=[{marketId:"total-goals",historical:[],mackolikStatisticKeys:["shots_on_target"]}];
  expect(evaluateMarketReadiness(context,[market],needs,[quote])[0]?.status).toBe("invalid_requirement");
 });

 it("ignores malformed Maçkolik statistic rows without throwing or satisfying evidence",()=>{
  const malformedContext={...context,mackolikStatistics:{accepted:true,statistics:[null,{key:42},{key:" shots_on_target ",period:"match"},{key:"shots_on_target",value:-1,period:"match"},{key:"shots_on_target",value:5,period:"invalid"}]}} as unknown as MatchAnalysisContext;
  const needs:MarketEvidenceRequirement[]=[{marketId:"total-goals",historical:[],mackolikStatisticKeys:["shots_on_target"],mackolikStatisticPeriod:"match"}];
  const result=evaluateMarketReadiness(malformedContext,[market],needs,[quote])[0]!;
  expect(result.status).toBe("insufficient_data");
  expect(result.missingMackolikStatisticKeys).toEqual(["shots_on_target"]);
 });
 it("counts only explicitly reviewed statistics from the contract's exact period",()=>{
  const needs:MarketEvidenceRequirement[]=[{marketId:"total-goals",historical:[],mackolikStatisticKeys:["shots","corners"],mackolikStatisticPeriod:"first_half",minimumStatisticCount:2}];
  const unrelatedOnly={...context,mackolikStatistics:{accepted:true,statistics:[
   {key:"shots",value:5,period:"match"},{key:"corners",value:3,period:"match"},
   {key:"fouls",value:7,period:"first_half"},{key:"offsides",value:2,period:"first_half"}
  ]}} as unknown as MatchAnalysisContext;
  expect(evaluateMarketReadiness(unrelatedOnly,[market],needs,[quote])[0]?.status).toBe("insufficient_data");
  const enoughFirstHalf={...unrelatedOnly,mackolikStatistics:{accepted:true,statistics:[
   {key:"shots",value:5,period:"first_half"},{key:"corners",value:3,period:"first_half"}
  ]}} as unknown as MatchAnalysisContext;
  expect(evaluateMarketReadiness(enoughFirstHalf,[market],needs,[quote])[0]?.status).toBe("ready");
 });
 it("honors minimum statistic counts without requiring every optional key",()=>{
  const needs:MarketEvidenceRequirement[]=[{marketId:"total-goals",historical:[],mackolikStatisticKeys:["shots","corners"],mackolikStatisticPeriod:"match",minimumStatisticCount:1}];
  const oneAvailable={...context,mackolikStatistics:{accepted:true,statistics:[
   {key:"shots",value:5,period:"match"}
  ]}} as unknown as MatchAnalysisContext;
  const result=evaluateMarketReadiness(oneAvailable,[market],needs,[quote])[0]!;
  expect(result.status).toBe("ready");
  expect(result.missingMackolikStatisticKeys).toEqual(["corners"]);
  const noneAvailable=evaluateMarketReadiness(context,[market],needs,[quote])[0]!;
  expect(noneAvailable.status).toBe("insufficient_data");
 });
 it("rejects minimum statistic counts without an explicit reviewed key list",()=>{
  const needs:MarketEvidenceRequirement[]=[{marketId:"total-goals",historical:[],mackolikStatisticKeys:[],mackolikStatisticPeriod:"first_half",minimumStatisticCount:1}];
  expect(evaluateMarketReadiness(context,[market],needs,[quote])[0]?.status).toBe("invalid_requirement");
 });
 it("requires a period when a minimum statistic count is declared",()=>{
  const needs:MarketEvidenceRequirement[]=[{marketId:"total-goals",historical:[],mackolikStatisticKeys:[],minimumStatisticCount:1}];
  expect(evaluateMarketReadiness(context,[market],needs,[quote])[0]?.status).toBe("invalid_requirement");
 });
 it("fails closed when canonical selections are malformed",()=>{
  const malformedMarket={...market,selections:null} as unknown as CanonicalMarket;
  expect(evaluateMarketReadiness(context,[malformedMarket],req,[quote])[0]?.status).toBe("unavailable");
 });
 it("rejects a quote whose canonical selection is not in the verified catalog",()=>{
  expect(evaluateMarketReadiness(context,[market],req,[{...quote,selectionId:"draw"}])[0]?.status).toBe("unavailable");
 });
 it("fails closed on malformed top-level collections and skips null catalog rows",()=>{
  const mixedCatalog=[null,market] as unknown as CanonicalMarket[];
  expect(()=>evaluateMarketReadiness(context,mixedCatalog,req,[quote])).not.toThrow();
  expect(evaluateMarketReadiness(context,mixedCatalog,req,[quote])).toHaveLength(1);
  expect(evaluateMarketReadiness(context,[market],null as unknown as MarketEvidenceRequirement[],[quote])[0]?.status)
   .toBe("invalid_requirement");
  expect(evaluateMarketReadiness(context,[market],req,null as unknown as typeof quote[])[0]?.status)
   .toBe("unavailable");
  expect(evaluateMarketReadiness(context,null as unknown as CanonicalMarket[],req,[quote])).toEqual([]);
 });

 it("rejects impossible negative and out-of-range historical evidence values",()=>{
  const needs:MarketEvidenceRequirement[]=[{marketId:"total-goals",historical:["opponent_strength"],mackolikStatisticKeys:[]}];
  const invalidStrength={...context,
    homeHistory:{...context.homeHistory,teamProfile:{...context.homeHistory.teamProfile!,overall:{...context.homeHistory.teamProfile!.overall,averageOpponentStrength:-1,opponentStrengthMatches:context.homeHistory.teamProfile!.overall.matches}}},
    awayHistory:{...context.awayHistory,teamProfile:{...context.awayHistory.teamProfile!,overall:{...context.awayHistory.teamProfile!.overall,averageOpponentStrength:101,opponentStrengthMatches:context.awayHistory.teamProfile!.overall.matches}}}
  } as unknown as MatchAnalysisContext;
  expect(evaluateMarketReadiness(invalidStrength,[market],needs,[quote])[0]?.status).toBe("insufficient_data");
  const invalidBaseline={...context,
    homeHistory:{...context.homeHistory,teamProfile:{...context.homeHistory.teamProfile!,leagueBaseline:{matches:20,goalsPerMatch:-0.1,firstHalfGoalsPerMatch:1,secondHalfGoalsPerMatch:1}}},
    awayHistory:{...context.awayHistory,teamProfile:{...context.awayHistory.teamProfile!,leagueBaseline:{matches:20,goalsPerMatch:2,firstHalfGoalsPerMatch:1,secondHalfGoalsPerMatch:1}}}
  } as unknown as MatchAnalysisContext;
  expect(evaluateMarketReadiness(invalidBaseline,[market],[{marketId:"total-goals",historical:["league_baseline"],mackolikStatisticKeys:[]}],[quote])[0]?.status).toBe("insufficient_data");
 });
 it("rejects negative first- and second-half league baselines",()=>{
  const firstHalf={...context,
   homeHistory:{...context.homeHistory,teamProfile:{...context.homeHistory.teamProfile!,leagueBaseline:{matches:20,goalsPerMatch:2,firstHalfGoalsPerMatch:-0.1,secondHalfGoalsPerMatch:1}}},
   awayHistory:{...context.awayHistory,teamProfile:{...context.awayHistory.teamProfile!,leagueBaseline:{matches:20,goalsPerMatch:2,firstHalfGoalsPerMatch:1,secondHalfGoalsPerMatch:1}}}
  } as unknown as MatchAnalysisContext;
  const secondHalf={...context,
   homeHistory:{...context.homeHistory,teamProfile:{...context.homeHistory.teamProfile!,leagueBaseline:{matches:20,goalsPerMatch:2,firstHalfGoalsPerMatch:1,secondHalfGoalsPerMatch:-0.1}}},
   awayHistory:{...context.awayHistory,teamProfile:{...context.awayHistory.teamProfile!,leagueBaseline:{matches:20,goalsPerMatch:2,firstHalfGoalsPerMatch:1,secondHalfGoalsPerMatch:1}}}
  } as unknown as MatchAnalysisContext;
  expect(evaluateMarketReadiness(firstHalf,[market],[{marketId:"total-goals",historical:["league_first_half_baseline"],mackolikStatisticKeys:[]}],[quote])[0]?.status).toBe("insufficient_data");
  expect(evaluateMarketReadiness(secondHalf,[market],[{marketId:"total-goals",historical:["league_second_half_baseline"],mackolikStatisticKeys:[]}],[quote])[0]?.status).toBe("insufficient_data");
 });
 it("requires measured opponent-strength evidence when the contract declares it",()=>{
  const needs:MarketEvidenceRequirement[]=[{marketId:"total-goals",historical:["opponent_strength"],mackolikStatisticKeys:[]}];
  expect(evaluateMarketReadiness(context,[market],needs,[quote])[0]?.status).toBe("insufficient_data");
  const measured={...context,
    homeHistory:{...context.homeHistory,teamProfile:{...context.homeHistory.teamProfile!,overall:{...context.homeHistory.teamProfile!.overall,averageOpponentStrength:62,opponentStrengthMatches:context.homeHistory.teamProfile!.overall.matches}}},
    awayHistory:{...context.awayHistory,teamProfile:{...context.awayHistory.teamProfile!,overall:{...context.awayHistory.teamProfile!.overall,averageOpponentStrength:58,opponentStrengthMatches:context.awayHistory.teamProfile!.overall.matches}}}
  } as unknown as MatchAnalysisContext;
  expect(evaluateMarketReadiness(measured,[market],needs,[quote])[0]?.status).toBe("ready");
 });
 it("blocks opponent-strength evidence when its sample does not cover every historical match",()=>{
  const sparse={...context,
   homeHistory:{...context.homeHistory,teamProfile:{...context.homeHistory.teamProfile!,overall:{...context.homeHistory.teamProfile!.overall,averageOpponentStrength:62,opponentStrengthMatches:1}}},
   awayHistory:{...context.awayHistory,teamProfile:{...context.awayHistory.teamProfile!,overall:{...context.awayHistory.teamProfile!.overall,averageOpponentStrength:58,opponentStrengthMatches:context.awayHistory.teamProfile!.overall.matches}}}
  } as unknown as MatchAnalysisContext;
  const needs:MarketEvidenceRequirement[]=[{marketId:"total-goals",historical:["opponent_strength"],mackolikStatisticKeys:[]}];
  expect(evaluateMarketReadiness(sparse,[market],needs,[quote])[0]?.status).toBe("insufficient_data");
 });
 it("blocks markets when the matching league-period baseline is absent",()=>{
  const noFullTimeBaseline={...context,homeHistory:{...context.homeHistory,teamProfile:{...context.homeHistory.teamProfile!,leagueBaseline:{matches:20,goalsPerMatch:null}}}} as unknown as MatchAnalysisContext;
  expect(evaluateMarketReadiness(noFullTimeBaseline,[market],[{...req[0]!,historical:["league_baseline"]}],[quote])[0]?.status).toBe("insufficient_data");
  const firstHalfRequirement:MarketEvidenceRequirement[]=[{marketId:"total-goals",historical:["league_first_half_baseline"],mackolikStatisticKeys:[]}];
  const noFirstHalfBaseline={...context,awayHistory:{...context.awayHistory,teamProfile:{...context.awayHistory.teamProfile!,leagueBaseline:{matches:20,goalsPerMatch:2.5,firstHalfGoalsPerMatch:null,secondHalfGoalsPerMatch:1.2}}}} as unknown as MatchAnalysisContext;
  expect(evaluateMarketReadiness(noFirstHalfBaseline,[market],firstHalfRequirement,[quote])[0]?.status).toBe("insufficient_data");
  const noContributingFirstHalf={...context,homeHistory:{...context.homeHistory,teamProfile:{...context.homeHistory.teamProfile!,leagueBaseline:{matches:20,goalsPerMatch:2.5,firstHalfGoalsPerMatch:1.1,firstHalfMatches:0,secondHalfGoalsPerMatch:1.2,secondHalfMatches:18}}}} as unknown as MatchAnalysisContext;
  expect(evaluateMarketReadiness(noContributingFirstHalf,[market],firstHalfRequirement,[quote])[0]?.status).toBe("insufficient_data");
  const secondHalfRequirement:MarketEvidenceRequirement[]=[{marketId:"total-goals",historical:["league_second_half_baseline"],mackolikStatisticKeys:[]}];
  const noContributingSecondHalf={...context,awayHistory:{...context.awayHistory,teamProfile:{...context.awayHistory.teamProfile!,leagueBaseline:{matches:20,goalsPerMatch:2.5,firstHalfGoalsPerMatch:1.1,firstHalfMatches:18,secondHalfGoalsPerMatch:1.2,secondHalfMatches:0}}}} as unknown as MatchAnalysisContext;
  expect(evaluateMarketReadiness(noContributingSecondHalf,[market],secondHalfRequirement,[quote])[0]?.status).toBe("insufficient_data");
 });
 it("fails closed when analysis context or nested requirement records are malformed",()=>{
  const withoutContext=evaluateMarketReadiness(null as unknown as MatchAnalysisContext,[market],req,[quote]);
  expect(withoutContext[0]?.status).toBe("insufficient_data");
  const malformedRequirement=[{marketId:"total-goals",historical:null,mackolikStatisticKeys:[]}] as unknown as MarketEvidenceRequirement[];
  expect(evaluateMarketReadiness(context,[market],malformedRequirement,[quote])[0]?.status).toBe("invalid_requirement");
  const malformedQuoteRows=[null,{...quote}] as unknown as typeof quote[];
  expect(evaluateMarketReadiness(context,[market],req,malformedQuoteRows).every(row=>row.status!=="ready" || row.selectionId==="over")).toBe(true);
 });

});
