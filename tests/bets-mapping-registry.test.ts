import {describe,expect,it} from "vitest";
import {BettingMappingRegistry,INITIAL_MARKET_CATALOG} from "../src/domain/bets/index.js";
import type {CanonicalMarket,SourceMarketLabel} from "../src/domain/bets/index.js";
const ev={bookmaker:"iddaa" as const,sourceUrl:"https://www.iddaa.com/yardim/futbol",checkedAt:"2026-12-04T00:00:00Z"};
const market:CanonicalMarket={id:"match-result",family:"match_result",labelTr:"Maç Sonucu",verification:"verified",evidence:[ev],selections:[{id:"1",labelTr:"Ev Sahibi",verification:"verified",evidence:[ev]}]};
const row:SourceMarketLabel={bookmaker:"iddaa",rawMarketName:"Maç Sonucu",rawSelectionName:"1",marketId:"match-result",selectionId:"1",verification:"verified",evidence:[ev]};
describe("exact bookmaker mapping registry",()=>{
 it("resolves only exact bookmaker scoped labels",()=>{const r=new BettingMappingRegistry([row],[market]);expect(r.resolve("iddaa"," maç sonucu ","1").status).toBe("matched");expect(r.resolve("bilyoner","Maç Sonucu","1").status).toBe("unknown");});
 it("does not fuzzy-match labels",()=>expect(new BettingMappingRegistry([row],[market]).resolve("iddaa","Maç Sonuç","1").status).toBe("unknown"));
 it("resolves dynamic player-threshold markets without hardcoding player names",()=>{
  const dynamic:CanonicalMarket={
   id:"dynamic-player-shots",family:"player_stats",labelTr:"Oyuncu Şut Çeker",verification:"verified",
   timeScope:"regulation_90_plus_stoppage",selectionModel:"player_threshold",thresholdPolicy:"integer_at_least",
   selections:[],evidence:[ev],selectionTemplates:[{id:"player",labelTr:"Kaynakta belirtilen oyuncu",verification:"verified",evidence:[ev]}]
  };
  const playerRow:SourceMarketLabel={bookmaker:"iddaa",rawMarketName:"Oyuncu Şut Çeker",rawSelectionName:"*",marketId:"dynamic-player-shots",selectionId:"player",verification:"verified",evidence:[ev]};
  const registry=new BettingMappingRegistry([playerRow],[dynamic]);
  expect(registry.resolve("iddaa","Oyuncu Şut Çeker","Arda Güler").status).toBe("unknown");
  expect(registry.resolve("iddaa","Oyuncu Şut Çeker","Arda Güler 1+")).toEqual({status:"matched",marketId:"dynamic-player-shots",selectionId:"player",threshold:1,subjectName:"Arda Güler",subjectType:"player"});
  expect(registry.resolve("iddaa","Oyuncu Şut Çeker","Arda Güler 1+",undefined,2).status).toBe("unknown");
 });
 it("parses exact team and match statistic thresholds including first-half scope",()=>{
  const teamStats:CanonicalMarket={
   id:"dynamic-team-shots",family:"team_stats",labelTr:"Takım / Toplam Şut",verification:"verified",
   timeScope:"regulation_90_plus_stoppage",selectionModel:"team_or_total_threshold",thresholdPolicy:"integer_at_least",
   selections:[],evidence:[ev],selectionTemplates:[{id:"at-least",labelTr:"En az eşik",verification:"verified",evidence:[ev]}]
  };
  const statRow:SourceMarketLabel={bookmaker:"iddaa",rawMarketName:"Takım Şut",rawSelectionName:"*",marketId:"dynamic-team-shots",selectionId:"at-least",verification:"verified",evidence:[ev]};
  const registry=new BettingMappingRegistry([statRow],[teamStats]);
  expect(registry.resolve("iddaa","Takım Şut","İY Galatasaray 5+")).toEqual({status:"matched",marketId:"dynamic-team-shots",selectionId:"at-least",threshold:5,subjectName:"Galatasaray",subjectType:"team",period:"first_half"});
  expect(registry.resolve("iddaa","Takım Şut","Toplam 31+")).toEqual({status:"matched",marketId:"dynamic-team-shots",selectionId:"at-least",threshold:31,subjectName:"Toplam",subjectType:"match",period:"full_match"});
  expect(registry.resolve("iddaa","Takım Şut","İY Toplam 16+",undefined,17).status).toBe("unknown");
  expect(registry.resolve("iddaa","Takım Şut","İY Galatasaray 1.5").status).toBe("unknown");
 });
 it("keeps unverified rows out of production",()=>expect(new BettingMappingRegistry([{...row,verification:"unverified"}],[market]).resolve("iddaa","Maç Sonucu","1").status).toBe("unknown"));
 it("detects conflicting exact mappings",()=>{const other:SourceMarketLabel={...row,selectionId:"X"};expect(new BettingMappingRegistry([row,other],[market]).resolve("iddaa","Maç Sonucu","1").status).toBe("conflicted");});
 it("detects conflicts even when raw labels differ only by whitespace",()=>{const other:SourceMarketLabel={...row,rawMarketName:"Maç   Sonucu",selectionId:"X"};expect(new BettingMappingRegistry([row,other],[market]).resolve("iddaa","Maç Sonucu","1").status).toBe("conflicted");});

 it("requires an explicit European half line for dynamic Alt/Üst markets",()=>{
  const dynamic=INITIAL_MARKET_CATALOG.find(item=>item.id==="total-goals-over-under")!;
  const nesineEvidence={bookmaker:"nesine" as const,sourceUrl:"https://www.nesine.com/iddaa/futbol",checkedAt:"2026-12-05T00:00:00Z"};
  const rows:SourceMarketLabel[]=["under","over"].map(selectionId=>({bookmaker:"nesine",rawMarketName:"Toplam Gol Alt/Üst",rawSelectionName:selectionId==="under"?"Alt":"Üst",marketId:"total-goals-over-under",selectionId,verification:"verified",evidence:[nesineEvidence]}));
  const registry=new BettingMappingRegistry(rows,[dynamic]);
  expect(registry.resolve("nesine","Toplam Gol Alt/Üst","Alt").status).toBe("unknown");
  expect(registry.resolve("nesine","Toplam Gol Alt/Üst","Alt",0.5)).toEqual({status:"matched",marketId:"total-goals-over-under",selectionId:"under",line:0.5});
  expect(registry.resolve("nesine","Toplam Gol Alt/Üst","Üst",2.5)).toEqual({status:"matched",marketId:"total-goals-over-under",selectionId:"over",line:2.5});
  expect(registry.resolve("nesine","Toplam Gol Alt/Üst","Alt",1.75).status).toBe("unknown");
  expect(registry.resolve("nesine","Toplam Gol Alt/Üst","Alt",2).status).toBe("unknown");
 });
 it("does not treat different lines as permission for conflicting Alt/Üst meanings",()=>{
  const dynamic=INITIAL_MARKET_CATALOG.find(item=>item.id==="total-goals-over-under")!;
  const nesineEvidence={bookmaker:"nesine" as const,sourceUrl:"https://www.nesine.com/iddaa/futbol",checkedAt:"2026-12-05T00:00:00Z"};
  const conflicting:SourceMarketLabel[]=[
   {bookmaker:"nesine",rawMarketName:"Toplam Gol Alt/Üst",rawSelectionName:"Alt",marketId:dynamic.id,selectionId:"under",line:1.5,verification:"verified",evidence:[nesineEvidence]},
   {bookmaker:"nesine",rawMarketName:"Toplam Gol Alt/Üst",rawSelectionName:"Alt",marketId:dynamic.id,selectionId:"over",line:2.5,verification:"verified",evidence:[nesineEvidence]}
  ];
  const registry=new BettingMappingRegistry(conflicting,[dynamic]);
  expect(registry.resolve("nesine","Toplam Gol Alt/Üst","Alt",2.5).status).toBe("conflicted");
  expect(registry.getConflicts()).toHaveLength(2);
 });
 it("allows the same Alt/Üst meaning to be mapped at multiple European lines",()=>{
  const dynamic=INITIAL_MARKET_CATALOG.find(item=>item.id==="total-goals-over-under")!;
  const nesineEvidence={bookmaker:"nesine" as const,sourceUrl:"https://www.nesine.com/iddaa/futbol",checkedAt:"2026-12-05T00:00:00Z"};
  const rows:SourceMarketLabel[]=[1.5,2.5].map(line=>({bookmaker:"nesine",rawMarketName:"Toplam Gol Alt/Üst",rawSelectionName:"Alt",marketId:dynamic.id,selectionId:"under",line,verification:"verified",evidence:[nesineEvidence]}));
  const registry=new BettingMappingRegistry(rows,[dynamic]);
  expect(registry.getConflicts()).toHaveLength(0);
  expect(registry.resolve("nesine","Toplam Gol Alt/Üst","Alt",1.5).status).toBe("matched");
  expect(registry.resolve("nesine","Toplam Gol Alt/Üst","Alt",2.5).status).toBe("matched");
 });
 it("resolves dynamic over-under lines separately from integer thresholds",()=>{
  const lineMarket:CanonicalMarket={
   id:"dynamic-line-shots",family:"shots",labelTr:"Toplam Şut Alt/Üst",verification:"verified",
   linePolicy:"european_half",selectionModel:"over_under_line",selections:[],
   selectionTemplates:[
    {id:"under",labelTr:"Alt",verification:"verified",evidence:[ev]},
    {id:"over",labelTr:"Üst",verification:"verified",evidence:[ev]}
   ],evidence:[ev]
  };
  const rows:SourceMarketLabel[]=[
   {bookmaker:"iddaa",rawMarketName:"Toplam Şut",rawSelectionName:"Alt",marketId:"dynamic-line-shots",selectionId:"under",line:22.5,verification:"verified",evidence:[ev]},
   {bookmaker:"iddaa",rawMarketName:"Toplam Şut",rawSelectionName:"Üst",marketId:"dynamic-line-shots",selectionId:"over",line:22.5,verification:"verified",evidence:[ev]}
  ];
  const registry=new BettingMappingRegistry(rows,[lineMarket]);
  expect(registry.resolve("iddaa","Toplam Şut","Alt",22.5)).toMatchObject({status:"matched",marketId:"dynamic-line-shots",selectionId:"under",line:22.5});
  expect(registry.resolve("iddaa","Toplam Şut","Üst",22.5)).toMatchObject({status:"matched",marketId:"dynamic-line-shots",selectionId:"over",line:22.5});
  expect(registry.resolve("iddaa","Toplam Şut","Alt",22.25)).toMatchObject({status:"unknown"});
  expect(registry.resolve("iddaa","Toplam Şut","Alt",22.5,22)).toMatchObject({status:"unknown"});
 });
 it("resolves dynamic integer and percentage thresholds through reusable selection templates",()=>{
  const dynamic:CanonicalMarket={
   id:"dynamic-shots",family:"shots",labelTr:"Toplam Şut Alt/Üst",verification:"verified",
   selectionModel:"match_threshold",thresholdPolicy:"integer_at_least",selections:[],evidence:[ev],
   selectionTemplates:[
    {id:"under",labelTr:"Alt",verification:"verified",evidence:[ev]},
    {id:"over",labelTr:"Üst",verification:"verified",evidence:[ev]}
   ]
  };
  const rows:SourceMarketLabel[]=["under","over"].map(selectionId=>({
   bookmaker:"iddaa",rawMarketName:"Toplam Şut",rawSelectionName:selectionId==="under"?"Alt":"Üst",
   marketId:"dynamic-shots",selectionId,verification:"verified",evidence:[ev]
  }));
  const registry=new BettingMappingRegistry(rows,[dynamic]);
  expect(registry.resolve("iddaa","Toplam Şut","Alt").status).toBe("unknown");
  for(let threshold=0;threshold<=1000;threshold++){
   expect(registry.resolve("iddaa","Toplam Şut","Alt",undefined,threshold)).toEqual({status:"matched",marketId:"dynamic-shots",selectionId:"under",threshold});
  }
  expect(registry.resolve("iddaa","Toplam Şut","Alt",undefined,12.5).status).toBe("unknown");
 });
 it("rejects dynamic threshold mappings when templates or threshold evidence are incomplete",()=>{
  const dynamic:CanonicalMarket={
   id:"dynamic-shots",family:"shots",labelTr:"Toplam Şut Alt/Üst",verification:"verified",
   selectionModel:"match_threshold",thresholdPolicy:"integer_at_least",selections:[],evidence:[ev],
   selectionTemplates:[{id:"under",labelTr:"Alt",verification:"verified",evidence:[ev]}]
  };
  const row:SourceMarketLabel={bookmaker:"iddaa",rawMarketName:"Toplam Şut",rawSelectionName:"Alt",marketId:"dynamic-shots",selectionId:"under",threshold:12,verification:"verified",evidence:[ev]};
  expect(new BettingMappingRegistry([row],[dynamic]).resolve("iddaa","Toplam Şut","Alt",undefined,12).status).toBe("matched");
  expect(new BettingMappingRegistry([{...row,threshold:12.5}],[dynamic]).resolve("iddaa","Toplam Şut","Alt",undefined,12.5).status).toBe("unknown");
 });
 it("rejects line values on markets without an explicit dynamic-line policy",()=>{
  const registry=new BettingMappingRegistry([row], [market]);
  expect(registry.resolve("iddaa","Maç Sonucu","1",1.5).status).toBe("unknown");
 });
 it("keeps every HFT outcome blocked until its canonical market and selection are verified",()=>{
  const hft:CanonicalMarket={
   id:"half-time-full-time",family:"half_time_full_time",labelTr:"İlk Yarı / Maç Sonucu",verification:"unverified",
   selections:[
    ["1-1","1/1"],["1-X","1/0"],["1-2","1/2"],["X-1","0/1"],["X-X","0/0"],["X-2","0/2"],["2-1","2/1"],["2-X","2/0"],["2-2","2/2"]
   ].map(([id,labelTr])=>({id:id!,labelTr:labelTr!,verification:"unverified" as const,evidence:[]}))
  };
  expect(hft.selections).toHaveLength(9);
  const hftRow:SourceMarketLabel={bookmaker:"bilyoner",rawMarketName:"İlk Yarı / Maç Sonucu",rawSelectionName:"1/0",marketId:"half-time-full-time",selectionId:"1-X",verification:"verified",evidence:[{bookmaker:"bilyoner",sourceUrl:"https://yardim.bilyoner.com/hc/tr/articles/20499263696017-Yeni-Bahis-Marketleri",checkedAt:"2026-12-04T00:00:00Z"}]};
  const result=new BettingMappingRegistry([hftRow],[hft]).resolve("bilyoner","İlk Yarı / Maç Sonucu","1/0");
  expect(result.status).toBe("unknown");
  expect(result.reason).toContain("market and selected outcome require verified bookmaker-specific evidence");
 });
 it("allows a player-performance market only when its operator evidence and selection are verified",()=>{
  const player:CanonicalMarket={
   id:"player-shots",family:"player_stats",labelTr:"Oyuncu Şut Sayısı",verification:"verified",
   evidence:[ev],
   selectionModel:"player_threshold",thresholdPolicy:"integer_at_least",selections:[],
   selectionTemplates:[{id:"over",labelTr:"En az",verification:"verified",evidence:[ev]}]
  };
  const playerRow:SourceMarketLabel={
   bookmaker:"iddaa",rawMarketName:"Oyuncu Şut Sayısı",rawSelectionName:"En az",
   marketId:"player-shots",selectionId:"over",verification:"verified",evidence:[ev]
  };
  const registry=new BettingMappingRegistry([playerRow],[player]);
  expect(registry.resolve("iddaa","Oyuncu Şut Sayısı","En az",undefined,2)).toEqual({
   status:"matched",marketId:"player-shots",selectionId:"over",threshold:2
  });
  expect(registry.resolve("iddaa","Oyuncu Şut Sayısı","En az",undefined,undefined).status).toBe("unknown");
 });

 it("maps a named player as a dynamic selection without inventing a numeric threshold",()=>{
  const player:CanonicalMarket={
   id:"player-to-score",family:"player_stats",labelTr:"Oyuncu Gol Atar",verification:"verified",
   evidence:[ev],selectionModel:"player_selection",selections:[],
   selectionTemplates:[{id:"player",labelTr:"Kaynakta belirtilen oyuncu",verification:"verified",evidence:[ev]}]
  };
  const playerRow:SourceMarketLabel={
   bookmaker:"iddaa",rawMarketName:"Gol Atacak Oyuncu",rawSelectionName:"Örnek Oyuncu",
   marketId:"player-to-score",selectionId:"player",verification:"verified",evidence:[ev]
  };
  const registry=new BettingMappingRegistry([playerRow],[player]);
  expect(registry.resolve("iddaa","Gol Atacak Oyuncu","Örnek Oyuncu")).toEqual({
   status:"matched",marketId:"player-to-score",selectionId:"player",subjectName:"Örnek Oyuncu",subjectType:"player"
  });
  expect(registry.resolve("iddaa","Gol Atacak Oyuncu","Örnek Oyuncu",undefined,1).status).toBe("unknown");
 });

});