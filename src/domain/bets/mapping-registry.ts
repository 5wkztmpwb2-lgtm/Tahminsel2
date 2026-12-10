import type { CanonicalMarket, MarketMappingResult, SourceMarketLabel } from "./types.js";
import { findConflictingRawLabels, hasVerifiedCatalogEvidence, isEuropeanHalfLine, isEuropeanHandicapLine, validateProductionMapping } from "./validation.js";

function validText(value: unknown): value is string {
 return typeof value === "string" && value.trim().length > 0;
}
function key(bookmaker:string,market:string,selection:string):string {
 return [bookmaker,market,selection].map(x=>x.trim().toLocaleLowerCase("tr-TR").replace(/\s+/g," ")).join("::");
}

/** Exact source-label resolver. No fuzzy matching or cross-bookmaker alias leakage. */
export class BettingMappingRegistry {
 constructor(private readonly mappings:readonly SourceMarketLabel[],private readonly catalog:readonly CanonicalMarket[]) {}
 resolve(bookmaker:SourceMarketLabel["bookmaker"],rawMarketName:string,rawSelectionName:string,line?:number,threshold?:number,halfLines?:{firstHalf:number;secondHalf:number}):MarketMappingResult {
  if (!validText(bookmaker) || !validText(rawMarketName) || !validText(rawSelectionName) ||
      !Array.isArray(this.mappings) || !Array.isArray(this.catalog)) {
   return {status:"unknown",reason:"Source identity or registry data is malformed"};
  }
  const candidates=this.mappings.filter((m) => {
   if(typeof m !== "object" || m === null ||
      !validText(m.bookmaker) || !validText(m.rawMarketName) || !validText(m.rawSelectionName) ||
      key(m.bookmaker,m.rawMarketName,"")!==key(bookmaker,rawMarketName,"")) return false;
   if(key(m.bookmaker,m.rawMarketName,m.rawSelectionName)===key(bookmaker,rawMarketName,rawSelectionName)) return true;
   // Player markets carry a changing player-name selection. Permit a wildcard
   // only for an exact bookmaker market label whose canonical market explicitly
   // declares a dynamic player model; the actual player name and (when required) threshold are supplied from the match bulletin.
   return m.rawSelectionName==="*" &&
    this.catalog.some((market)=>market.id===m.marketId && (
     market.selectionModel==="player_selection" || market.selectionModel==="player_threshold" ||
     market.selectionModel==="team_threshold" || market.selectionModel==="team_or_total_threshold" || market.selectionModel==="match_threshold"
    ));
  });
  if(candidates.length===0)return {status:"unknown",reason:"No exact source-specific mapping exists"};
  const dynamicScopeCandidates=candidates.length>1 &&
   candidates.every(m=>m.rawSelectionName==="*" && ["player_threshold","match_threshold"].includes(this.catalog.find(market=>market.id===m.marketId)?.selectionModel ?? ""));
  if(findConflictingRawLabels(candidates,this.catalog).length>0 && !dynamicScopeCandidates)return {status:"conflicted",reason:"The same raw operator label points to conflicting canonical destinations"};
  const exactLine=line===undefined?[]:candidates.filter(m=>m.line===line);
  const generic=candidates.filter(m=>m.line===undefined);
  const lineMatching=exactLine.length>0?exactLine:generic;
  const exactThreshold=threshold===undefined?lineMatching:lineMatching.filter(m=>m.threshold===threshold);
  const genericThreshold=threshold===undefined?[]:lineMatching.filter(m=>m.threshold===undefined);
  let matching=threshold===undefined?lineMatching:(exactThreshold.length>0?exactThreshold:genericThreshold);
  if(dynamicScopeCandidates && matching.length>1){
   const isMatchTotal=/^Toplam\s+\d+\+$/.test(rawSelectionName.trim());
   const isPlayerThreshold=/^.+?\s+\d+\+$/.test(rawSelectionName.trim()) && !isMatchTotal;
   matching=matching.filter(m=>{
    const model=this.catalog.find(market=>market.id===m.marketId)?.selectionModel;
    return isMatchTotal ? model==="match_threshold" : isPlayerThreshold ? model==="player_threshold" : false;
   });
  }
  if(matching.length===0)return {status:"unknown",reason:"No mapping exists for this exact line"};
  if(matching.length>1)return {status:"conflicted",reason:"Duplicate source label mappings are ambiguous, even when their destinations match"};
  const mapping=matching[0]!;
  const market=this.catalog.find(item=>item.id===mapping.marketId);
  if(!market)return {status:"unknown",reason:"Canonical market does not exist"};
  let subjectName:string|undefined;
  let subjectType:"player"|"team"|"match"|undefined;
  let period:"full_match"|"first_half"="full_match";
  let resolvedThreshold=threshold;
  if(mapping.rawSelectionName==="*" && market.selectionModel==="player_threshold"){
   const dynamicPlayer=/^(.+?)\s+(\d+)\+$/.exec(rawSelectionName.trim());
   if(!dynamicPlayer)return {status:"unknown",marketId:mapping.marketId,selectionId:mapping.selectionId,reason:"Dynamic player threshold label must contain a player name and an integer + threshold"};
   subjectName=dynamicPlayer[1]!.trim();
   subjectType="player";
   const labelThreshold=Number(dynamicPlayer[2]);
   if(resolvedThreshold!==undefined && resolvedThreshold!==labelThreshold)return {status:"unknown",marketId:mapping.marketId,selectionId:mapping.selectionId,reason:"Requested threshold differs from the exact player bulletin label"};
   resolvedThreshold=labelThreshold;
  } else if(market.selectionModel==="player_selection"){
   subjectName=rawSelectionName.trim();
   subjectType="player";
   if(!subjectName || resolvedThreshold!==undefined)return {status:"unknown",marketId:mapping.marketId,selectionId:mapping.selectionId,reason:"Dynamic player selection requires a player name and no numeric threshold"};
  } else if(mapping.rawSelectionName==="*" && ["team_threshold","team_or_total_threshold","match_threshold"].includes(market.selectionModel ?? "")){
   let label=rawSelectionName.trim();
   if(/^İY\s+/i.test(label)){period="first_half";label=label.replace(/^İY\s+/i,"").trim();}
   const total=/^Toplam\s+(\d+)\+$/.exec(label);
   const team=/^(.+?)\s+(\d+)\+$/.exec(label);
   let labelThreshold:number;
   if(total){
    subjectType="match";subjectName="Toplam";labelThreshold=Number(total[1]);
    if(market.selectionModel==="team_threshold")return {status:"unknown",marketId:mapping.marketId,selectionId:mapping.selectionId,reason:"This market requires a team-specific threshold label"};
   } else if(team){
    subjectType="team";subjectName=team[1]!.trim();labelThreshold=Number(team[2]);
    if(market.selectionModel==="match_threshold")return {status:"unknown",marketId:mapping.marketId,selectionId:mapping.selectionId,reason:"This market requires a match-total threshold label"};
   } else {
    return {status:"unknown",marketId:mapping.marketId,selectionId:mapping.selectionId,reason:"Dynamic team/stat label must identify a team or Toplam and an integer + threshold"};
   }
   if(resolvedThreshold!==undefined && resolvedThreshold!==labelThreshold)return {status:"unknown",marketId:mapping.marketId,selectionId:mapping.selectionId,reason:"Requested threshold differs from the exact bulletin label"};
   resolvedThreshold=labelThreshold;
  }
  if(!hasVerifiedCatalogEvidence(market,bookmaker,mapping.selectionId))return {status:"unknown",marketId:mapping.marketId,selectionId:mapping.selectionId,reason:"The market and selected outcome require verified bookmaker-specific evidence"};
  if(market.selectionModel==="both_halves_over_under") {
   if(line!==undefined || threshold!==undefined || !halfLines ||
      !isEuropeanHalfLine(halfLines.firstHalf) || !isEuropeanHalfLine(halfLines.secondHalf)) {
    return {status:"unknown",marketId:mapping.marketId,selectionId:mapping.selectionId,reason:"Both-halves markets require separate valid European half-goal lines from the match bulletin"};
   }
  } else if(halfLines!==undefined) {
   return {status:"unknown",reason:"Independent half-goal lines are accepted only by both-halves markets"};
  }
  if(market.linePolicy==="european_half" && line===undefined)return {status:"unknown",reason:"Dynamic European half-line value is required"};
  if(market.linePolicy==="european_handicap" && line===undefined)return {status:"unknown",reason:"Dynamic integer/half handicap value is required"};
  if(line!==undefined && market.linePolicy==="european_half" && !isEuropeanHalfLine(line))return {status:"unknown",reason:"Only European half-point lines are supported"};
  if(line!==undefined && market.linePolicy==="european_handicap" && !isEuropeanHandicapLine(line))return {status:"unknown",reason:"Handicap must be an integer or European half-point line"};
  if(line!==undefined && market.linePolicy===undefined)return {status:"unknown",reason:"This market does not accept a dynamic line"};
  if(market.selectionModel==="player_selection" && threshold!==undefined)return {status:"unknown",reason:"Player-name selections do not accept numeric thresholds"};
  if(market.selectionModel==="over_under_line" && threshold!==undefined)return {status:"unknown",reason:"Over/under line markets do not accept a separate numeric threshold"};
  if(market.selectionModel==="handicap_result"){
   if(threshold!==undefined || line===undefined || (mapping.selectionId==="X" && !Number.isInteger(line)))return {status:"unknown",reason:"Handicap draw is available only on integer handicap lines"};
  } else if(market.selectionModel!==undefined && market.selectionModel!=="player_selection" && market.selectionModel!=="over_under_line" && market.selectionModel!=="both_halves_over_under"){
   const validThreshold=market.thresholdPolicy==="integer_at_least"
    ? Number.isInteger(resolvedThreshold) && resolvedThreshold! >= 0
    : market.thresholdPolicy==="percentage_point"
     ? Number.isInteger(resolvedThreshold) && resolvedThreshold! >= 0 && resolvedThreshold! <= 100
     : false;
   if(!validThreshold)return {status:"unknown",reason:"Dynamic numeric threshold is required and must match the market threshold policy"};
  }
  if(market.selectionModel===undefined && threshold!==undefined)return {status:"unknown",reason:"This market does not accept a dynamic numeric threshold"};
  if(mapping.line!==undefined && mapping.line!==line)return {status:"unknown",reason:"Source mapping line does not match the requested line"};
  const resolvedMapping:SourceMarketLabel={...mapping,...(line!==undefined?{line}:{}),...(resolvedThreshold!==undefined?{threshold:resolvedThreshold}:{}),...(halfLines?{firstHalfLine:halfLines.firstHalf,secondHalfLine:halfLines.secondHalf}:{})};
  const gate=validateProductionMapping(resolvedMapping,this.catalog);
  if(!gate.ready)return {status:"unknown",marketId:mapping.marketId,selectionId:mapping.selectionId,reason:gate.reason ?? "Mapping gate rejected row"};
  return {status:"matched",marketId:mapping.marketId,selectionId:mapping.selectionId,...(line!==undefined?{line}:{}),...(resolvedThreshold!==undefined?{threshold:resolvedThreshold}:{}),...(halfLines?{firstHalfLine:halfLines.firstHalf,secondHalfLine:halfLines.secondHalf}:{}),...(subjectName?{subjectName}:{}),...(subjectType?{subjectType}:{}),...(subjectType==="team"||subjectType==="match"?{period}:{})};
 }
 getConflicts():SourceMarketLabel[]{
  return Array.isArray(this.mappings) ? findConflictingRawLabels(this.mappings,this.catalog) : [];
 }
}
