import type { Bookmaker, MarketMappingResult } from "./types.js";
import { isEuropeanHalfLine } from "./validation.js";

const SUPPORTED_BOOKMAKERS = ["nesine", "iddaa", "bilyoner", "oley", "misli"] as const;
function validBookmaker(value: unknown): value is Bookmaker {
 return typeof value === "string" && (SUPPORTED_BOOKMAKERS as readonly string[]).includes(value);
}
/** Parses decimal-comma or decimal-point lines and rejects integer/Asian quarter lines. */
export function normalizeEuropeanHalfLine(raw:string|number):number|null {
 if(typeof raw!=="string" && typeof raw!=="number")return null;
 if(typeof raw==="string" && !/^\d+(?:[.,]\d+)?$/.test(raw.trim()))return null;
 const line=typeof raw==="number"?raw:Number(raw.trim().replace(",", "."));
 return isEuropeanHalfLine(line)?line:null;
}
/** Parses integer/half-point European handicaps, including zero and negative values. */
export function normalizeEuropeanHandicapLine(raw:string|number):number|null {
 if(typeof raw!=="string" && typeof raw!=="number")return null;
 if(typeof raw==="string" && !/^-?\d+(?:[.,]\d+)?$/.test(raw.trim()))return null;
 const line=typeof raw==="number"?raw:Number(raw.trim().replace(",", "."));
 return Number.isFinite(line) && Number.isInteger(line*2) ? line : null;
}
/** Parses source-provided integer or percentage thresholds without rounding or guessing. */
export function normalizeDynamicThreshold(raw:string|number,policy:"integer_at_least"|"percentage_point"):number|null {
 if(typeof raw==="number"){
  if(!Number.isSafeInteger(raw))return null;
  if(policy==="percentage_point" && (raw<0 || raw>100))return null;
  return raw>=0?raw:null;
 }
 if(typeof raw!=="string" || raw.trim().length===0)return null;
 const value=raw.trim().toLocaleLowerCase("tr-TR");
 if(policy==="integer_at_least"){
  const match=value.match(/^(?:en\s+az\s+)?(\d+)(?:\s*\+|\s+ve\s+üzeri|\s+üstü)?$/u);
  if(!match?.[1])return null;
  const parsed=Number(match[1]);
  return Number.isSafeInteger(parsed)?parsed:null;
 }
 if(policy==="percentage_point"){
  const match=value.match(/^(\d{1,3})\s*%?$/u);
  if(!match?.[1])return null;
  const parsed=Number(match[1]);
  return Number.isInteger(parsed)&&parsed>=0&&parsed<=100?parsed:null;
 }
 return null;
}
/** Extracts exactly one half-point line from a source market label such as "2,5 Gol Alt/Üst". */
export function extractEuropeanHalfLineFromMarketLabel(raw:string):number|null {
 if(typeof raw!=="string" || raw.trim().length===0)return null;
 const normalized=raw.toLocaleLowerCase("tr-TR");
 const numbers=[...normalized.matchAll(/(\d+(?:[.,]\d+)?)/g)];
 if(numbers.length!==1 || !numbers[0]?.[1])return null;
 if(!/(altı?\s*\/\s*üstü?|a\s*\/\s*ü|gol|korner|kart|şut|sut|faul|pas)/u.test(normalized))return null;
 return normalizeEuropeanHalfLine(numbers[0][1]);
}
/** Syntactic Alt/Üst selection parser; source-specific production use remains registry-gated. */
export function normalizeOverUnderSelection(raw:string):"under"|"over"|null {
 if(typeof raw!=="string" || raw.trim().length===0)return null;
 const key=raw.trim().toLocaleLowerCase("tr-TR");
 if(key==="alt" || key==="altı" || key==="under")return "under";
 if(key==="üst" || key==="üstü" || key==="ust" || key==="ustu" || key==="over")return "over";
 return null;
}
/** Canonical match-result parser. Both feed tokens 0 and X resolve to the same draw ID; production authorization remains registry-gated. */
export function normalizeMatchResultSelection(bookmaker:Bookmaker,raw:string):MarketMappingResult {
 if(!validBookmaker(bookmaker) || typeof raw !== "string" || raw.trim().length === 0) {
  return {status:"unknown",reason:"Invalid bookmaker or match-result selection"};
 }
 const key=raw.trim().toUpperCase().replace(/\s+/g,"");
 const selectionId=key==="1"?"1":key==="2"?"2":key==="0"||key==="X"?"X":undefined;
 return selectionId?{status:"matched",marketId:"match-result",selectionId}:{status:"unknown",reason:"Unrecognized match-result selection: "+raw};
}
/** First-half result parser using the same canonical 1/X/2 identity as match result. */
export function normalizeFirstHalfResultSelection(bookmaker:Bookmaker,raw:string):MarketMappingResult {
 const result=normalizeMatchResultSelection(bookmaker,raw);
 return result.status==="matched"?{...result,marketId:"first-half-result"}:result;
}
/** Second-half result parser; the market is settled from second-half goals only. */
export function normalizeSecondHalfResultSelection(bookmaker:Bookmaker,raw:string):MarketMappingResult {
 const result=normalizeMatchResultSelection(bookmaker,raw);
 return result.status==="matched"?{...result,marketId:"second-half-result"}:result;
}
/** Draw-no-bet has only home and away selections; a draw is a refund, not an outcome. */
export function normalizeDrawNoBetSelection(bookmaker:Bookmaker,raw:string):MarketMappingResult {
 const result=normalizeMatchResultSelection(bookmaker,raw);
 if(result.status!=="matched" || (result.selectionId!=="1" && result.selectionId!=="2"))return {status:"unknown",reason:"Draw-no-bet accepts only home or away selections"};
 return {...result,marketId:"draw-no-bet"};
}
/** Syntactic double-chance parser. Draw aliases 0 and X share canonical selection IDs. */
export function normalizeDoubleChanceSelection(bookmaker:Bookmaker,raw:string):MarketMappingResult {
 if(!validBookmaker(bookmaker) || typeof raw !== "string" || raw.trim().length === 0) {
  return {status:"unknown",reason:"Invalid bookmaker or double-chance selection"};
 }
 const normalized=raw.trim().toUpperCase().replace(/\s+/g,"").replace(/VEYA|VE/g,"/");
 const tokens=/[\/|+]/.test(normalized)
  ? normalized.split(/[\/|+]/)
  : normalized.length===2 ? [...normalized] : [];
 if(tokens.length!==2 || !tokens.every(token=>["1","0","X","2"].includes(token))) {
  return {status:"unknown",reason:"Unrecognized double-chance selection: "+raw};
 }
 const outcomes=tokens.map(token=>token==="0"?"X":token);
 if(outcomes[0]===outcomes[1]) {
  return {status:"unknown",reason:"Double-chance selection must contain two different outcomes: "+raw};
 }
 const pair=new Set(outcomes);
 const selectionId=pair.has("1")&&pair.has("X")?"1x"
  :pair.has("X")&&pair.has("2")?"x2"
  :pair.has("1")&&pair.has("2")?"12":undefined;
 return selectionId?{status:"matched",marketId:"double-chance",selectionId}:{status:"unknown",reason:"Unrecognized double-chance selection: "+raw};
}
/** First-half double chance is a separate market identity from full-time double chance. */
export function normalizeFirstHalfDoubleChanceSelection(bookmaker:Bookmaker,raw:string):MarketMappingResult {
 const result=normalizeDoubleChanceSelection(bookmaker,raw);
 return result.status==="matched"?{...result,marketId:"first-half-double-chance"}:result;
}
/** Second-half double chance is independent of both full-time and first-half outcomes. */
export function normalizeSecondHalfDoubleChanceSelection(bookmaker:Bookmaker,raw:string):MarketMappingResult {
 const result=normalizeDoubleChanceSelection(bookmaker,raw);
 return result.status==="matched"?{...result,marketId:"second-half-double-chance"}:result;
}
/** Syntactic HFT parser. Both 0 and X normalize to canonical X; production acceptance remains registry-gated. */
export function normalizeHalfTimeFullTimeSelection(bookmaker:Bookmaker,raw:string):MarketMappingResult {
 if(!validBookmaker(bookmaker) || typeof raw !== "string" || raw.trim().length === 0) {
  return {status:"unknown",reason:"Invalid bookmaker or HFT selection label"};
 }
 const key=raw.trim().toUpperCase().replace(/\s+/g,"");
 const parts=key.split("/");
 if(parts.length!==2 || !parts.every(part=>part==="1" || part==="0" || part==="X" || part==="2")) {
  return {status:"unknown",reason:"Unrecognized HFT selection for "+bookmaker+": "+raw};
 }
 // Normalize each half independently so mixed feed aliases (0/X or X/0)
 // resolve to the same canonical draw identity as X/X.
 const canonical=parts.map(part=>part==="0"?"X":part);
 const selectionId=canonical[0]+"-"+canonical[1];
 return {status:"matched",marketId:"half-time-full-time",selectionId};
}
export function normalizeBinaryYesNo(raw:string):"yes"|"no"|null {
 if(typeof raw !== "string" || raw.trim().length === 0) return null;
 const key=raw.trim().toLocaleLowerCase("tr-TR");
 if(["var","evet","e","yes"].includes(key))return "yes";
 if(["yok","hayır","hayir","h","no"].includes(key))return "no";
 return null;
}
/** Syntactic parser for the six-way first-half result + first-half BTTS market. This does not authorize a source mapping; production acceptance is gated by BettingMappingRegistry. */
export function normalizeFirstHalfResultAndBttsSelection(bookmaker:Bookmaker,raw:string):MarketMappingResult {
 if(!validBookmaker(bookmaker) || typeof raw !== "string" || raw.trim().length === 0) {
  return {status:"unknown",reason:"Invalid bookmaker or first-half result + BTTS label"};
 }
 const value=raw.trim().toLocaleLowerCase("tr-TR")
  .replace(/\s*(?:\+|&)\s*/gu," ve ")
  .replace(/\s+ile\s+/gu," ve ")
  .replace(/\s+/gu," ");
 const match=value.match(/^(1|0|x|2) ve (var|yok|evet|hayır|hayir)$/u);
 if(!match)return {status:"unknown",reason:"Unrecognized first-half result + BTTS selection: "+raw};
 // 0 and X are equivalent draw tokens in this market; source-specific production
 // activation is still controlled separately by the verified mapping registry.
 const result=match[1]==="0"||match[1]==="x"?"X":match[1]!;
 const btts=["var","evet"].includes(match[2]!)?"yes":"no";
 return {status:"matched",marketId:"first-half-result-and-btts",selectionId:result+"-"+btts};
}
/** Bilyoner-specific four-way first/second-half BTTS market parser. */
export function normalizeFirstSecondHalfBttsSelection(bookmaker:Bookmaker,raw:string):MarketMappingResult {
 if(!validBookmaker(bookmaker) || typeof raw !== "string" || raw.trim().length === 0) {
  return {status:"unknown",reason:"Invalid bookmaker or first/second-half BTTS label"};
 }
 if(bookmaker!=="bilyoner")return {status:"unknown",reason:"This four-way market parser is currently verified only for Bilyoner"};
 const parts=raw.trim().toLocaleLowerCase("tr-TR").split(/[\\/|]+|\s+ve\s+/).map(x=>x.trim());
 if(parts.length!==2)return {status:"unknown",reason:"Unrecognized first/second-half BTTS selection: "+raw};
 const yesNo=(x:string)=>["evet","var","yes"].includes(x)?"yes":["hayır","hayir","yok","no"].includes(x)?"no":null;
 const first=yesNo(parts[0]!);const second=yesNo(parts[1]!);
 if(!first||!second)return {status:"unknown",reason:"Unrecognized first/second-half BTTS selection: "+raw};
 return {status:"matched",marketId:"first-second-half-btts-combination",selectionId:first+"-"+second};
}
