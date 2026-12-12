import { describe, expect, it } from "vitest";
import { buildApprovedNesineCodeMappings, normalizeNesineRawMarketCodes } from "../src/domain/bets/nesine-code-mapping.js";
import type { CanonicalMarket, SourceMarketLabel } from "../src/domain/bets/types.js";
import type { NesineRawMarketSnapshot } from "../src/domain/matches/match-identity.js";

const evidence = [{ bookmaker: "nesine" as const, sourceUrl: "https://www.nesine.com", checkedAt: "2026-12-01T00:00:00Z" }];
const catalog: CanonicalMarket[] = [{
  id: "match-result", family: "match_result", labelTr: "Maç sonucu", verification: "verified",
  evidence, selections: ["1", "X", "2"].map(id => ({ id, labelTr: id, verification: "verified" as const, evidence })),
}];
const mapping: SourceMarketLabel = {
  bookmaker: "nesine", rawMarketName: "reviewed", rawSelectionName: "reviewed",
  marketId: "match-result", selectionId: "1", verification: "verified", evidence,
};
const review = (overrides: Record<string, unknown> = {}) => ({
  record: { marketTypeId: 20, selectionCode: 1, mapping, ...overrides },
  status: "approved" as const, reviewerConfirmed: true, reviewedAt: "2026-12-01T10:00:00Z",
});
const market: NesineRawMarketSnapshot = {
  marketTypeId: 20, outcomes: [{ selectionCode: 1, decimalOdds: 1.91, available: true }],
};

describe("Nesine exact provider code mapping", () => {
  it("approves only manually confirmed mappings that satisfy the canonical catalog", () => {
    expect(buildApprovedNesineCodeMappings([review()], catalog).approved).toHaveLength(1);
    expect(buildApprovedNesineCodeMappings([{ ...review(), reviewerConfirmed: false }], catalog).approved).toHaveLength(0);
    expect(buildApprovedNesineCodeMappings([{ ...review(), reviewedAt: "yesterday" }], catalog).approved).toHaveLength(0);
    expect(buildApprovedNesineCodeMappings([review({ mapping: { ...mapping, marketId: "unknown" } })], catalog).approved).toHaveLength(0);
  });

  it("maps exact MTID and selection codes into canonical quotes without guessing", () => {
    const approved = buildApprovedNesineCodeMappings([review()], catalog).approved;
    const result = normalizeNesineRawMarketCodes([market], approved);
    expect(result.rejected).toHaveLength(0);
    expect(result.accepted).toEqual([{
      marketId: "match-result", selectionId: "1", bookmaker: "nesine",
      available: true, mappingVerified: true, decimalOdds: 1.91,
    }]);
  });

  it("keeps unknown market and selection codes out of the accepted quotes", () => {
    const approved = buildApprovedNesineCodeMappings([review()], catalog).approved;
    const result = normalizeNesineRawMarketCodes([{
      marketTypeId: 999, outcomes: [{ selectionCode: 1, decimalOdds: 1.91, available: true }],
    }], approved);
    expect(result.accepted).toHaveLength(0);
    expect(result.rejected[0]?.reason).toBe("provider_market_or_selection_code_unmapped");
  });

  it("requires an exact SOV context when a mapping declares one", () => {
    const approved = buildApprovedNesineCodeMappings([review({ sourceOverUnderValue: 2.5 })], catalog).approved;
    expect(normalizeNesineRawMarketCodes([{ ...market, sourceOverUnderValue: 2.5 }], approved).accepted).toHaveLength(1);
    expect(normalizeNesineRawMarketCodes([market], approved).accepted).toHaveLength(0);
  });

  it("blocks duplicate code identities rather than choosing one mapping", () => {
    const result = buildApprovedNesineCodeMappings([review(), review()], catalog);
    expect(result.approved).toHaveLength(0);
    expect(result.blocked).toHaveLength(2);
  });

  it("rejects unavailable and invalid-odds selections", () => {
    const approved = buildApprovedNesineCodeMappings([review()], catalog).approved;
    const result = normalizeNesineRawMarketCodes([{
      marketTypeId: 20, outcomes: [
        { selectionCode: 1, decimalOdds: 1, available: true },
        { selectionCode: 1, decimalOdds: 1.9, available: false },
      ],
    }], approved);
    expect(result.accepted).toHaveLength(0);
    expect(result.rejected).toHaveLength(2);
  });
});
