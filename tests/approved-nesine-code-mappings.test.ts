import { describe, expect, it } from "vitest";
import { APPROVED_NESINE_CODE_MAPPINGS } from "../src/domain/bets/approved-nesine-code-mappings.js";
import { buildApprovedNesineCodeMappings } from "../src/domain/bets/nesine-code-mapping.js";
import { TAHMINSEL2_MARKET_CATALOG } from "../src/domain/bets/tahminsel2-catalog.js";
import { processTahminsel2NesineRawMarkets } from "../src/domain/bets/tahminsel2-nesine-pipeline.js";

describe("approved Nesine code mappings", () => {
  it("passes catalog validation for every approved code", () => {
    const result = buildApprovedNesineCodeMappings(APPROVED_NESINE_CODE_MAPPINGS, TAHMINSEL2_MARKET_CATALOG);
    expect(result.blocked).toEqual([]);
    expect(result.approved).toHaveLength(13 + 3 + 2 + 14 * 2 + 10 * 2);
  });
  it("maps a live-shaped MTID 5 market to canonical HT/FT selections", () => {
    const outcomes = [2.98, 12.4, 26, 5.41, 5.74, 6.71, 21.85, 12.75, 4.13]
      .map((odds, i) => ({ selectionCode: i + 1, decimalOdds: odds, available: true }));
    const context = { fixture: { matchId: "m", competition: "L", kickoff: "2026-12-20T18:00:00Z", homeTeam: "A", awayTeam: "B" },
      status: "ready", reason: "t", homeHistory: { status: "insufficient_data", reason: "t" },
      awayHistory: { status: "insufficient_data", reason: "t" },
      evidence: { fullTimeGoals: true, firstHalfGoals: true, secondHalfGoals: true, expectedGoals: false, mackolikMatchStatistics: false },
      mackolikStatistics: null } as never;
    const result = processTahminsel2NesineRawMarkets(context, [{
      marketTypeId: 5, marketType: 2, marketSubType: 90, sourceOverUnderValue: 0, outcomes,
    }], APPROVED_NESINE_CODE_MAPPINGS);
    expect(result.normalization.accepted).toHaveLength(9);
    const accepted = result.normalization.accepted as unknown as Array<{ quote: { marketId: string; selectionId: string; decimalOdds: number } }>;
    expect(accepted.find(x => x.quote.selectionId === "1-1")?.quote.decimalOdds).toBe(2.98);
    expect(accepted.find(x => x.quote.selectionId === "2-2")?.quote.decimalOdds).toBe(4.13);
    expect(accepted.every(x => x.quote.marketId === "half-time-full-time")).toBe(true);
  });
  it("maps Toplam Gol 0-1/2-3/4-5/6+ (MTID 43) to total-goals-range", () => {
    const outcomes = [1.84, 1.78, 6.41, 34.5].map((o, i) => ({ selectionCode: i + 1, decimalOdds: o, available: true }));
    const context = { fixture: { matchId: "m", competition: "L", kickoff: "2026-12-20T18:00:00Z", homeTeam: "A", awayTeam: "B" },
      status: "ready", reason: "t", homeHistory: { status: "insufficient_data", reason: "t" },
      awayHistory: { status: "insufficient_data", reason: "t" },
      evidence: { fullTimeGoals: true, firstHalfGoals: true, secondHalfGoals: true, expectedGoals: false, mackolikMatchStatistics: false },
      mackolikStatistics: null } as never;
    const result = processTahminsel2NesineRawMarkets(context, [{
      marketTypeId: 43, marketType: 2, marketSubType: 4, sourceOverUnderValue: 0, outcomes,
    }], APPROVED_NESINE_CODE_MAPPINGS);
    const accepted = result.normalization.accepted as unknown as Array<{ quote: { marketId: string; selectionId: string; decimalOdds: number } }>;
    expect(accepted).toHaveLength(4);
    expect(accepted.find(x => x.quote.selectionId === "6-plus")?.quote.decimalOdds).toBe(34.5);
  });
});

describe("Nesine dictionary-verified markets", () => {
  const ctx = { fixture: { matchId: "m", competition: "L", kickoff: "2026-12-20T18:00:00Z", homeTeam: "A", awayTeam: "B" },
    status: "ready", reason: "t", homeHistory: { status: "insufficient_data", reason: "t" },
    awayHistory: { status: "insufficient_data", reason: "t" },
    evidence: { fullTimeGoals: true, firstHalfGoals: true, secondHalfGoals: true, expectedGoals: false, mackolikMatchStatistics: false },
    mackolikStatistics: null } as never;
  const run = (raw: unknown[]) => {
    const r = processTahminsel2NesineRawMarkets(ctx, raw as never, APPROVED_NESINE_CODE_MAPPINGS);
    return r.normalization.accepted as unknown as Array<{ quote: { marketId: string; selectionId: string; decimalOdds: number; line?: number } }>;
  };
  const outs = (odds: number[]) => odds.map((o, i) => ({ selectionCode: i + 1, decimalOdds: o, available: true }));
  it("reads Maç Sonucu (MTID 1) as 1 / X / 2", () => {
    const q = run([{ marketTypeId: 1, marketType: 1, marketSubType: 1, outcomes: outs([2.6, 2.62, 2.08]) }]);
    expect(q.map(x => [x.quote.marketId, x.quote.selectionId, x.quote.decimalOdds])).toEqual([
      ["match-result", "1", 2.6], ["match-result", "X", 2.62], ["match-result", "2", 2.08]]);
  });
  it("reads Karşılıklı Gol (MTID 38) as yes / no", () => {
    const q = run([{ marketTypeId: 38, marketType: 2, marketSubType: 89, outcomes: outs([1.75, 1.48]) }]);
    expect(q.map(x => [x.quote.selectionId, x.quote.decimalOdds])).toEqual([["yes", 1.75], ["no", 1.48]]);
  });
  it("reads Korner Alt/Üst (MTID 216) with the line from SOV, Alt first", () => {
    const q = run([{ marketTypeId: 216, marketType: 2, marketSubType: 48, sourceOverUnderValue: 9.5, outcomes: outs([1.34, 2.05]) }]);
    expect(q.map(x => [x.quote.marketId, x.quote.selectionId, x.quote.line, x.quote.decimalOdds])).toEqual([
      ["total-corners-over-under", "under", 9.5, 1.34], ["total-corners-over-under", "over", 9.5, 2.05]]);
  });
  it("reads 1. Yarı Korner Alt/Üst (MTID 218)", () => {
    const q = run([{ marketTypeId: 218, marketType: 2, marketSubType: 49, sourceOverUnderValue: 4.5, outcomes: outs([2.27, 1.25]) }]);
    expect(q.map(x => [x.quote.marketId, x.quote.selectionId, x.quote.line])).toEqual([
      ["first-half-corners-over-under", "under", 4.5], ["first-half-corners-over-under", "over", 4.5]]);
  });
  it("does not accept an unknown corner line or the card-points market", () => {
    expect(run([{ marketTypeId: 216, marketType: 2, marketSubType: 48, sourceOverUnderValue: 25.5, outcomes: outs([1.3, 2.1]) }])).toHaveLength(0);
    expect(run([{ marketTypeId: 301, marketType: 2, marketSubType: 658, sourceOverUnderValue: 3.5, outcomes: outs([1.3, 2.1]) }])).toHaveLength(0);
  });
});
