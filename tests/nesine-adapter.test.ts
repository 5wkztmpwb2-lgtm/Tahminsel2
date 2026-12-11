import { describe, expect, it } from "vitest";
import { normalizeNesineMarketRows } from "../src/domain/bets/nesine-adapter.js";
import type { CanonicalMarket, SourceMarketLabel } from "../src/domain/bets/types.js";

const evidence={bookmaker:"nesine" as const,sourceUrl:"https://nesine.com",checkedAt:"2026-12-01T00:00:00Z"};
const catalog:CanonicalMarket[]=[{
 id:"total-goals-over-under",family:"goals",labelTr:"Toplam Gol Alt/Üst",
 verification:"verified",linePolicy:"european_half",evidence:[evidence],
 selections:[
  {id:"over",labelTr:"Üst",verification:"verified",evidence:[evidence]},
  {id:"under",labelTr:"Alt",verification:"verified",evidence:[evidence]},
 ],
}];
const mappings:SourceMarketLabel[]=[
 {bookmaker:"nesine",rawMarketName:"Toplam Gol 2,5",rawSelectionName:"Üst",marketId:"total-goals-over-under",selectionId:"over",verification:"verified",evidence:[evidence]},
 {bookmaker:"nesine",rawMarketName:"Toplam Gol 2,5",rawSelectionName:"Alt",marketId:"total-goals-over-under",selectionId:"under",verification:"verified",evidence:[evidence]},
];
describe("Nesine row adapter",()=>{
 it("resolves exact reviewed labels and preserves the source decimal odds",()=>{
  const result=normalizeNesineMarketRows([{bookmaker:"nesine",marketName:"Toplam Gol 2,5",selectionName:"Üst",line:2.5,decimalOdds:1.82,available:true}],mappings,catalog);
  expect(result.rejected).toHaveLength(0);
  expect(result.accepted[0]).toEqual({
   quote:{marketId:"total-goals-over-under",selectionId:"over",bookmaker:"nesine",available:true,mappingVerified:true,decimalOdds:1.82,line:2.5},
   decimalOdds:1.82,
  });
 });
 it("normalizes harmless whitespace differences without fuzzy label matching",()=>{
  const spacedMappings=mappings.map(item=>({...item,rawMarketName:" Toplam   Gol 2,5 "}));
  const result=normalizeNesineMarketRows([{
   bookmaker:"nesine",marketName:"Toplam Gol 2,5",selectionName:"Üst",
   line:2.5,decimalOdds:1.82,available:true,
  }],spacedMappings,catalog);
  expect(result.accepted).toHaveLength(1);
  expect(result.rejected).toHaveLength(0);
  const differentLabel=normalizeNesineMarketRows([{
   bookmaker:"nesine",marketName:"Toplam Gol 2,5 ek",selectionName:"Üst",
   line:2.5,decimalOdds:1.82,available:true,
  }],spacedMappings,catalog);
  expect(differentLabel.accepted).toHaveLength(0);
 });
 it("rejects quarter lines, missing line, and unknown labels",()=>{
  const rows=[
   {bookmaker:"nesine" as const,marketName:"Toplam Gol 2,5",selectionName:"Üst",line:2.25,decimalOdds:1.8,available:true},
   {bookmaker:"nesine" as const,marketName:"Toplam Gol 2,5",selectionName:"Üst",decimalOdds:1.8,available:true},
   {bookmaker:"nesine" as const,marketName:"Bilinmeyen",selectionName:"Üst",line:2.5,decimalOdds:1.8,available:true},
  ];
  expect(normalizeNesineMarketRows(rows,mappings,catalog).accepted).toHaveLength(0);
  expect(normalizeNesineMarketRows(rows,mappings,catalog).rejected).toHaveLength(3);
 });
 it("rejects malformed catalog and mapping entries without throwing",()=>{
  const malformedCatalog=[null,{id:"broken",labelTr:42,verification:"verified",evidence:[]}] as unknown as CanonicalMarket[];
  const malformedMappings=[null,{bookmaker:"nesine",rawMarketName:42,rawSelectionName:"Üst",marketId:"x",selectionId:"over"}] as unknown as SourceMarketLabel[];
  const rows=[{bookmaker:"nesine" as const,marketName:"Toplam Gol 2,5",selectionName:"Üst",line:2.5,decimalOdds:1.8,available:true}];
  expect(()=>normalizeNesineMarketRows(rows,malformedMappings,malformedCatalog)).not.toThrow();
  expect(normalizeNesineMarketRows(rows,malformedMappings,malformedCatalog).accepted).toHaveLength(0);
 });
 it("accepts integer and negative European handicap lines but never quarter lines",()=>{
  const handicapCatalog:CanonicalMarket[]=[{
   id:"handicap-result",family:"match_result",labelTr:"Handikap sonucu",
   verification:"verified",linePolicy:"european_handicap",selectionModel:"handicap_result",
   evidence:[evidence],selections:[],
   selectionTemplates:["1","X","2"].map(id=>({id,labelTr:id,verification:"verified" as const,evidence:[evidence]})),
  }];
  const handicapMappings:SourceMarketLabel[]=["1","X","2"].map(selectionId=>({
   bookmaker:"nesine",rawMarketName:"Handikap sonucu",rawSelectionName:selectionId,
   marketId:"handicap-result",selectionId,verification:"verified",evidence:[evidence],
  }));
  const makeRow=(line:number)=>({bookmaker:"nesine" as const,marketName:"Handikap sonucu",selectionName:"1",line,decimalOdds:1.8,available:true});
  const valid=normalizeNesineMarketRows([makeRow(0),makeRow(-0.5)],handicapMappings,handicapCatalog);
  expect(valid.accepted.map(item=>item.quote.line)).toEqual([0,-0.5]);
  expect(normalizeNesineMarketRows([makeRow(0.25)],handicapMappings,handicapCatalog).accepted).toHaveLength(0);
 });
 it("rejects invalid odds and malformed rows",()=>{
  const rows=[
   {bookmaker:"nesine" as const,marketName:"Toplam Gol 2,5",selectionName:"Üst",line:2.5,decimalOdds:1,available:true},
   {bookmaker:"nesine" as const,marketName:"Toplam Gol 2,5",selectionName:"Üst",line:2.5,decimalOdds:1.8,available:true},
  ];
  const result=normalizeNesineMarketRows(rows,mappings,catalog);
  expect(result.accepted).toHaveLength(1);
  expect(result.rejected).toHaveLength(1);
 });
 it("fails closed when no reviewed mappings exist",()=>{
  const result=normalizeNesineMarketRows([{bookmaker:"nesine",marketName:"Toplam Gol 2,5",selectionName:"Üst",line:2.5,decimalOdds:1.8,available:true}],[],catalog);
  expect(result.accepted).toHaveLength(0);
  expect(result.rejected).toHaveLength(1);
 });
 it("passes both independent half lines only as a complete pair",()=>{
  const bothHalves:CanonicalMarket={...catalog[0]!,id:"both-halves",linePolicy:undefined,selectionModel:"both_halves_over_under",selections:[],selectionTemplates:catalog[0]!.selections};
  const bothMappings:SourceMarketLabel[]=[{...mappings[0]!,marketId:"both-halves"}];
  const result=normalizeNesineMarketRows([{
   bookmaker:"nesine",marketName:"Toplam Gol 2,5",selectionName:"Üst",
   firstHalfLine:0.5,secondHalfLine:1.5,decimalOdds:1.8,available:true,
  }],bothMappings,[bothHalves]);
  expect(result.rejected).toHaveLength(0);
  expect(result.accepted[0]?.quote.firstHalfLine).toBe(0.5);
  expect(result.accepted[0]?.quote.secondHalfLine).toBe(1.5);
 });
 it("rejects incomplete independent half lines",()=>{
  const bothHalves:CanonicalMarket={...catalog[0]!,id:"both-halves",linePolicy:undefined,selectionModel:"both_halves_over_under"};
  const bothMappings:SourceMarketLabel[]=[{...mappings[0]!,marketId:"both-halves"}];
  const result=normalizeNesineMarketRows([{
   bookmaker:"nesine",marketName:"Toplam Gol 2,5",selectionName:"Üst",
   firstHalfLine:0.5,decimalOdds:1.8,available:true,
  }],bothMappings,[bothHalves]);
  expect(result.accepted).toHaveLength(0);
  expect(result.rejected[0]?.reason).toBe("invalid_or_incomplete_half_lines");
 });


  it("rejects every duplicate market/outcome/line quote instead of selecting or averaging a price", () => {
    const result = normalizeNesineMarketRows([
      { bookmaker: "nesine", marketName: "Toplam Gol 2,5", selectionName: "Üst", line: 2.5, decimalOdds: 1.85, available: true },
      { bookmaker: "nesine", marketName: "Toplam Gol 2,5", selectionName: "Üst", line: 2.5, decimalOdds: 1.92, available: true },
    ], mappings, catalog);
    expect(result.accepted).toHaveLength(0);
    expect(result.rejected.filter(item => item.reason === "duplicate_nesine_quote_identity")).toHaveLength(2);
  });
 it("rejects null top-level registry entries and malformed collection arguments",()=>{
  const mixedCatalog=[null,catalog[0]] as unknown as CanonicalMarket[];
  const mixedMappings=[null,mappings[0]] as unknown as SourceMarketLabel[];
  const row={bookmaker:"nesine" as const,marketName:"Toplam Gol 2,5",selectionName:"Üst",line:2.5,decimalOdds:1.8,available:true};
  expect(()=>normalizeNesineMarketRows([row],mixedMappings,mixedCatalog)).not.toThrow();
  expect(normalizeNesineMarketRows([row],mixedMappings,mixedCatalog).accepted).toHaveLength(1);
  expect(normalizeNesineMarketRows(null as unknown as never,mappings,catalog).rejected[0]?.reason)
   .toBe("malformed_adapter_input");
  expect(normalizeNesineMarketRows([row],null as unknown as never,catalog).rejected[0]?.reason)
   .toBe("malformed_adapter_input");
  expect(normalizeNesineMarketRows([row],mappings,null as unknown as never).rejected[0]?.reason)
   .toBe("malformed_adapter_input");
 });

});
