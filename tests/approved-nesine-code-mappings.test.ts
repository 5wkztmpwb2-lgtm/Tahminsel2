import { describe, expect, it } from "vitest";
import { APPROVED_NESINE_CODE_MAPPINGS } from "../src/domain/bets/approved-nesine-code-mappings.js";
import { buildApprovedNesineCodeMappings } from "../src/domain/bets/nesine-code-mapping.js";
import { TAHMINSEL2_MARKET_CATALOG } from "../src/domain/bets/tahminsel2-catalog.js";
import { processTahminsel2NesineRawMarkets } from "../src/domain/bets/tahminsel2-nesine-pipeline.js";

describe("approved Nesine code mappings", () => {
  it("passes catalog validation for all nine HT/FT outcomes", () => {
    const result = buildApprovedNesineCodeMappings(APPROVED_NESINE_CODE_MAPPINGS, TAHMINSEL2_MARKET_CATALOG);
    expect(result.blocked).toEqual([]);
    expect(result.approved).toHaveLength(13);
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
