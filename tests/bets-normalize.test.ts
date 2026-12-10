import {describe,expect,it} from "vitest";
import {normalizeBinaryYesNo,normalizeEuropeanHalfLine,extractEuropeanHalfLineFromMarketLabel,normalizeOverUnderSelection,normalizeDoubleChanceSelection,normalizeDrawNoBetSelection,normalizeFirstHalfDoubleChanceSelection,normalizeSecondHalfDoubleChanceSelection,normalizeFirstHalfResultSelection,normalizeSecondHalfResultSelection,normalizeMatchResultSelection,normalizeFirstHalfResultAndBttsSelection,normalizeFirstSecondHalfBttsSelection,normalizeHalfTimeFullTimeSelection,normalizeDynamicThreshold} from "../src/domain/bets/index.js";
describe("source label normalization",()=>{
 it.each([["1",1],["10",10],["10+",10],["En az 10",10],["10 ve üzeri",10],["1000+",1000],["1001+",1001]] as const)("parses integer dynamic threshold %s",(raw,expected)=>expect(normalizeDynamicThreshold(raw,"integer_at_least")).toBe(expected));
 it.each(["1.5","1,5","-1","1.75",""] as const)("rejects invalid integer dynamic threshold %s",raw=>expect(normalizeDynamicThreshold(raw,"integer_at_least")).toBeNull());
 it.each([["0%",0],["55",55],["55%",55],["100%",100]] as const)("parses percentage threshold %s",(raw,expected)=>expect(normalizeDynamicThreshold(raw,"percentage_point")).toBe(expected));
 it.each(["101%","55.5%","-1%","abc"] as const)("rejects invalid percentage threshold %s",raw=>expect(normalizeDynamicThreshold(raw,"percentage_point")).toBeNull());
 it.each([["0.5",0.5],["1.5",1.5],["2,5",2.5],["3.5",3.5],["4.5",4.5]] as const)("parses European half line %s", (raw,expected)=>expect(normalizeEuropeanHalfLine(raw)).toBe(expected));
 it.each(["1","1.75","2.25","0","-0.5","NaN","1,25",""] as const)("rejects non-European line %s",raw=>expect(normalizeEuropeanHalfLine(raw)).toBeNull());
 it.each([["0,5 Gol Alt/Üst",0.5],["1,5 Alt / Üst",1.5],["Maç Sonucu ve 2,5 Alt/Üst",2.5],["Ev Sahibi 3,5 Gol Alt/Üst",3.5],["2,5 Gol",2.5],["3,5 Korner",3.5],["ALTI / ÜSTÜ 2,5",2.5],["İLK YARI 1,5 A/Ü",1.5],["KORNER 9,5 A/Ü",9.5],["2.5 Alt/Üst ve KG Var",2.5]] as const)("extracts European line from source label %s",(raw,expected)=>expect(extractEuropeanHalfLineFromMarketLabel(raw)).toBe(expected));
 it("rejects quarter lines, missing lines and ambiguous multi-line labels",()=>{
  expect(extractEuropeanHalfLineFromMarketLabel("1,75 Gol Alt/Üst")).toBeNull();
  expect(extractEuropeanHalfLineFromMarketLabel("Toplam Gol Alt/Üst")).toBeNull();
  expect(extractEuropeanHalfLineFromMarketLabel("1,5 Gol Alt/Üst + 2,5 Gol Alt/Üst")).toBeNull();
  expect(extractEuropeanHalfLineFromMarketLabel("1/2 Maç Sonucu")).toBeNull();
 });
 it.each([["Alt","under"],["Altı","under"],["Under","under"],["Üst","over"],["Üstü","over"],["Ust","over"],["Over","over"]] as const)("normalizes Alt/Üst label %s",(raw,expected)=>expect(normalizeOverUnderSelection(raw)).toBe(expected));
 it("rejects unknown Alt/Üst labels",()=>expect(normalizeOverUnderSelection("Push")).toBeNull());
 it("normalizes official E/H binary aliases",()=>{expect(normalizeBinaryYesNo("E")).toBe("yes");expect(normalizeBinaryYesNo("H")).toBe("no");});
 it("normalizes first-half and second-half result markets without mixing market identities",()=>{
  expect(normalizeFirstHalfResultSelection("nesine","0")).toEqual({status:"matched",marketId:"first-half-result",selectionId:"X"});
  expect(normalizeFirstHalfResultSelection("iddaa","X").selectionId).toBe("X");
  expect(normalizeSecondHalfResultSelection("bilyoner","0")).toEqual({status:"matched",marketId:"second-half-result",selectionId:"X"});
  expect(normalizeSecondHalfResultSelection("misli","2").marketId).toBe("second-half-result");
  expect(normalizeFirstHalfResultSelection("iddaa","3").status).toBe("unknown");
 });
 it.each([["1","1"],["0","X"],["X","X"],["2","2"]])("normalizes match result token %s", (raw,expected)=>expect(normalizeMatchResultSelection("nesine",raw)).toEqual({status:"matched",marketId:"match-result",selectionId:expected}));
 it("keeps first-half double chance separate from full-time double chance",()=>{
  expect(normalizeFirstHalfDoubleChanceSelection("nesine","1/0")).toEqual({status:"matched",marketId:"first-half-double-chance",selectionId:"1x"});
  expect(normalizeFirstHalfDoubleChanceSelection("iddaa","X/2").selectionId).toBe("x2");
 });
 it("keeps second-half double chance separate from the other periods",()=>{
  expect(normalizeSecondHalfDoubleChanceSelection("nesine","0/2")).toEqual({status:"matched",marketId:"second-half-double-chance",selectionId:"x2"});
  expect(normalizeSecondHalfDoubleChanceSelection("bilyoner","1/X").selectionId).toBe("1x");
 });
 it("normalizes draw-no-bet home and away selections but rejects a draw",()=>{
  expect(normalizeDrawNoBetSelection("nesine","1")).toEqual({status:"matched",marketId:"draw-no-bet",selectionId:"1"});
  expect(normalizeDrawNoBetSelection("iddaa","2").selectionId).toBe("2");
  expect(normalizeDrawNoBetSelection("iddaa","0").status).toBe("unknown");
  expect(normalizeDrawNoBetSelection("iddaa","X").status).toBe("unknown");
 });
 it.each([["1/0","1x"],["0/1","1x"],["1/X","1x"],["X/1","1x"],["1 veya 0","1x"],["1 ve 0","1x"],["0/2","x2"],["2/0","x2"],["X/2","x2"],["2/X","x2"],["0 veya 2","x2"],["0 ve 2","x2"],["1/2","12"],["2/1","12"],["1 veya 2","12"]])("normalizes double-chance token %s", (raw,expected)=>expect(normalizeDoubleChanceSelection("iddaa",raw)).toEqual({status:"matched",marketId:"double-chance",selectionId:expected}));
 it("rejects unknown match-result and double-chance selections",()=>{
  expect(normalizeMatchResultSelection("iddaa","3").status).toBe("unknown");
  expect(normalizeDoubleChanceSelection("iddaa","1/1").status).toBe("unknown");
  expect(normalizeDoubleChanceSelection("iddaa","0/X").status).toBe("unknown");
  expect(normalizeDoubleChanceSelection("invalid" as never,"1/X").status).toBe("unknown");
 });
 it.each([["1/1","1-1"],["1/X","1-X"],["1/2","1-2"],["X/1","X-1"],["X/X","X-X"],["X/2","X-2"],["2/1","2-1"],["2/X","2-X"],["2/2","2-2"]])("normalizes explicit HFT draw labels %s", (raw,expected)=>expect(normalizeHalfTimeFullTimeSelection("iddaa",raw)).toEqual({status:"matched",marketId:"half-time-full-time",selectionId:expected}));
 it.each([["1/0","1-X"],["0/1","X-1"],["0/0","X-X"],["0/2","X-2"],["2/0","2-X"]])("normalizes official HFT zero alias %s for iddaa",(raw,expected)=>expect(normalizeHalfTimeFullTimeSelection("iddaa",raw)).toEqual({status:"matched",marketId:"half-time-full-time",selectionId:expected}));
 it.each([["1/0","1-X"],["0/1","X-1"],["0/0","X-X"],["0/2","X-2"],["2/0","2-X"]])("normalizes official HFT zero alias %s for Bilyoner",(raw,expected)=>expect(normalizeHalfTimeFullTimeSelection("bilyoner",raw)).toEqual({status:"matched",marketId:"half-time-full-time",selectionId:expected}));
 it.each([["1/0","1-X"],["0/1","X-1"],["0/0","X-X"],["0/2","X-2"],["2/0","2-X"]])("normalizes official HFT zero alias %s for Nesine",(raw,expected)=>expect(normalizeHalfTimeFullTimeSelection("nesine",raw)).toEqual({status:"matched",marketId:"half-time-full-time",selectionId:expected}));
 it("normalizes HFT zero aliases syntactically for every source; registry controls production acceptance",()=>{
  const aliases=["1/0","0/1","0/0","0/2","2/0"];
  for(const raw of aliases){
   for(const bookmaker of ["nesine","iddaa","bilyoner","oley","misli"] as const){
    expect(normalizeHalfTimeFullTimeSelection(bookmaker,raw).status).toBe("matched");
   }
  }
 });
 it.each([["0/X","X-X"],["X/0","X-X"],["1/0","1-X"],["0/2","X-2"],["2/0","2-X"]])("normalizes mixed HFT draw aliases %s", (raw,expected)=>{
  expect(normalizeHalfTimeFullTimeSelection("iddaa",raw)).toEqual({status:"matched",marketId:"half-time-full-time",selectionId:expected});
 });
 it("does not guess unknown HFT labels",()=>expect(normalizeHalfTimeFullTimeSelection("bilyoner","1/3").status).toBe("unknown"));
 it("normalizes whitespace around HFT separators",()=>expect(normalizeHalfTimeFullTimeSelection("iddaa"," 1 / 1 ").selectionId).toBe("1-1"));
 it.each([["Var","yes"],["Evet","yes"],["Yok","no"],["Hayır","no"]])("normalizes binary label %s",(raw,expected)=>expect(normalizeBinaryYesNo(raw)).toBe(expected));
 it.each(["1 + Var","1+Var","1  +  Var","0 + Yok","X+Hayır","2 + Evet"])("normalizes spaced plus aliases in first-half result + BTTS: %s",(raw)=>{
  expect(normalizeFirstHalfResultAndBttsSelection("iddaa",raw).status).toBe("matched");
 });
 it.each(["nesine","iddaa","bilyoner","oley","misli"] as const)("normalizes all six first-half result + BTTS outcomes and 0/X aliases for %s",(bookmaker)=>{
  const expected=["1-yes","1-no","X-yes","X-no","2-yes","2-no"];
  const labels=["1 ve Var","1 ve Yok","0 ve Var","0 ve Yok","2 ve Var","2 ve Yok"];
  labels.forEach((label,index)=>{
   expect(normalizeFirstHalfResultAndBttsSelection(bookmaker,label)).toMatchObject({status:"matched",marketId:"first-half-result-and-btts",selectionId:expected[index]});
  });
  expect(normalizeFirstHalfResultAndBttsSelection(bookmaker,"X ve Var").selectionId).toBe("X-yes");
  expect(normalizeFirstHalfResultAndBttsSelection(bookmaker,"X ve Yok").selectionId).toBe("X-no");
 });
 it("normalizes six first-half result + BTTS selections with bookmaker context",()=>{
  expect(normalizeFirstHalfResultAndBttsSelection("bilyoner","0 ve Var").selectionId).toBe("X-yes");
  expect(normalizeFirstHalfResultAndBttsSelection("bilyoner","X ve Var").selectionId).toBe("X-yes");
  expect(normalizeFirstHalfResultAndBttsSelection("bilyoner","X ve Yok").selectionId).toBe("X-no");
  expect(normalizeFirstHalfResultAndBttsSelection("bilyoner","0-0").status).toBe("unknown");
  expect(normalizeFirstHalfResultAndBttsSelection("bilyoner","2 ve Yok").selectionId).toBe("2-no");
  expect(normalizeFirstHalfResultAndBttsSelection("bilyoner","1+Var").selectionId).toBe("1-yes");
  expect(normalizeFirstHalfResultAndBttsSelection("bilyoner","1 ve Var").selectionId).toBe("1-yes");
  expect(normalizeFirstHalfResultAndBttsSelection("bilyoner"," 1   ve   Var ").selectionId).toBe("1-yes");
  expect(normalizeFirstHalfResultAndBttsSelection("iddaa","0 ve Var").selectionId).toBe("X-yes");
  expect(normalizeFirstHalfResultAndBttsSelection("nesine","0 ve Yok").selectionId).toBe("X-no");
  expect(normalizeFirstHalfResultAndBttsSelection("misli","X ve Var").selectionId).toBe("X-yes");
 });
 it("accepts both draw tokens for every feed parser while preserving the canonical draw ID",()=>{
  const bookmakers=["nesine","iddaa","bilyoner","oley","misli"] as const;
  for(const bookmaker of bookmakers){
   for(const drawToken of ["0","X"]){
    expect(normalizeFirstHalfResultAndBttsSelection(bookmaker,drawToken+" ve Var")).toEqual({status:"matched",marketId:"first-half-result-and-btts",selectionId:"X-yes"});
    expect(normalizeFirstHalfResultAndBttsSelection(bookmaker,drawToken+" ve Yok")).toEqual({status:"matched",marketId:"first-half-result-and-btts",selectionId:"X-no"});
   }
  }
 });
 it.each([
  ["1 ve Var","1-yes"],["1 ve Yok","1-no"],
  ["0 ve Var","X-yes"],["0 ve Yok","X-no"],
  ["2 ve Var","2-yes"],["2 ve Yok","2-no"],
  ["X ve Var","X-yes"],["X ve Yok","X-no"]
 ])("maps first-half result and first-half BTTS exactly: %s", (raw,expected)=>{
  expect(normalizeFirstHalfResultAndBttsSelection("iddaa",raw)).toEqual({
   status:"matched",marketId:"first-half-result-and-btts",selectionId:expected
  });
 });
 it("normalizes the four Bilyoner first/second-half BTTS selections",()=>{
  expect(normalizeFirstSecondHalfBttsSelection("bilyoner","Evet / Evet").selectionId).toBe("yes-yes");
  expect(normalizeFirstSecondHalfBttsSelection("bilyoner","Hayır / Evet").selectionId).toBe("no-yes");
  expect(normalizeFirstSecondHalfBttsSelection("bilyoner","Hayır / Hayır").selectionId).toBe("no-no");
  expect(normalizeFirstSecondHalfBttsSelection("bilyoner","Evet / Hayır").selectionId).toBe("yes-no");
  expect(normalizeFirstSecondHalfBttsSelection("bilyoner","Evet ve Evet").selectionId).toBe("yes-yes");
  expect(normalizeFirstSecondHalfBttsSelection("bilyoner","Hayır ve Evet").selectionId).toBe("no-yes");
  expect(normalizeFirstSecondHalfBttsSelection("nesine","Evet / Evet").status).toBe("unknown");
 });
 it("fails closed on malformed runtime labels and bookmaker values",()=>{
  expect(normalizeHalfTimeFullTimeSelection("invalid" as never,"1/1").status).toBe("unknown");
  expect(normalizeHalfTimeFullTimeSelection("iddaa",null as never).status).toBe("unknown");
  expect(normalizeFirstHalfResultAndBttsSelection("iddaa",null as never).status).toBe("unknown");
  expect(normalizeFirstHalfResultAndBttsSelection("invalid" as never,"1 ve Var").status).toBe("unknown");
  expect(normalizeFirstSecondHalfBttsSelection("bilyoner",null as never).status).toBe("unknown");
  expect(normalizeBinaryYesNo(null as never)).toBeNull();
  expect(normalizeMatchResultSelection("iddaa",null as never).status).toBe("unknown");
  expect(normalizeDoubleChanceSelection("iddaa",null as never).status).toBe("unknown");
  expect(normalizeFirstHalfResultSelection("iddaa",null as never).status).toBe("unknown");
  expect(normalizeSecondHalfResultSelection("iddaa",null as never).status).toBe("unknown");
  expect(normalizeFirstHalfDoubleChanceSelection("iddaa",null as never).status).toBe("unknown");
  expect(normalizeSecondHalfDoubleChanceSelection("iddaa",null as never).status).toBe("unknown");
  expect(normalizeDrawNoBetSelection("iddaa",null as never).status).toBe("unknown");
 });
 it("rejects ambiguous market labels",()=>{expect(normalizeBinaryYesNo("Olabilir")).toBeNull();expect(normalizeFirstHalfResultAndBttsSelection("bilyoner","1 & 2").status).toBe("unknown");});
});
