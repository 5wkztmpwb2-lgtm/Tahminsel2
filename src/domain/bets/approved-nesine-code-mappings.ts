import type { NesineCodeMappingReviewRecord } from "./nesine-code-mapping.js";

/**
 * Provider-code mappings explicitly approved by the app's owner.
 *
 * İY/MS (half-time / full-time): Nesine bulletin market MTID 5 (MT 2, MST 90, SOV 0, no VT)
 * has nine outcomes N=1..9 in the order 1/1, 1/X, 1/2, X/1, X/X, X/2, 2/1, 2/X, 2/2.
 * Evidence from the live bulletin (2026-12-14): for a home-favourite match 1/1 is the
 * shortest price and 1/2 and 2/1 the longest; for an away-favourite 2/2 is shortest.
 * Owner approval given in chat on 2026-12-14.
 */
const HT_FT_ORDER = ["1-1", "1-X", "1-2", "X-1", "X-X", "X-2", "2-1", "2-X", "2-2"] as const;
const evidence = [{
  bookmaker: "nesine" as const,
  sourceUrl: "https://www.nesine.com",
  checkedAt: "2026-12-14T19:40:00Z",
  notes: "MTID 5 outcome order verified against live bulletin price shape; owner approved.",
}];

const HT_FT_MAPPINGS: readonly NesineCodeMappingReviewRecord[] =
  HT_FT_ORDER.map((selectionId, index) => ({
    record: {
      marketTypeId: 5,
      selectionCode: index + 1,
      sourceOverUnderValue: 0,
      marketType: 2,
      marketSubType: 90,
      mapping: {
        bookmaker: "nesine" as const,
        rawMarketName: "MTID:5",
        rawSelectionName: "N:" + (index + 1),
        marketId: "half-time-full-time",
        selectionId,
        verification: "verified" as const,
        evidence,
      },
    },
    status: "approved" as const,
    reviewerConfirmed: true,
    reviewedAt: "2026-12-14T19:40:00Z",
  }));

/**
 * Toplam Gol aralığı: Nesine MTID 43 (MT 2, MST 4, SOV 0, no VT) has four outcomes N=1..4 named
 * "0-1 Gol", "2-3 Gol", "4-5 Gol", "6+ Gol" in the project's recorded Nesine market data
 * (market key nesine_market_4, 721 observations). Owner approval given in chat on 2026-12-15.
 */
const TOTAL_GOALS_RANGE_ORDER = ["0-1", "2-3", "4-5", "6-plus"] as const;
const rangeEvidence = [{
  bookmaker: "nesine" as const,
  sourceUrl: "https://www.nesine.com",
  checkedAt: "2026-12-15T02:40:00Z",
  notes: "MTID 43 / MST 4 outcome names 0-1, 2-3, 4-5, 6+ Gol from recorded Nesine market data; owner approved.",
}];

const TOTAL_GOALS_RANGE_MAPPINGS: readonly NesineCodeMappingReviewRecord[] =
  TOTAL_GOALS_RANGE_ORDER.map((selectionId, index) => ({
    record: {
      marketTypeId: 43,
      selectionCode: index + 1,
      sourceOverUnderValue: 0,
      marketType: 2,
      marketSubType: 4,
      mapping: {
        bookmaker: "nesine" as const,
        rawMarketName: "MTID:43",
        rawSelectionName: "N:" + (index + 1),
        marketId: "total-goals-range",
        selectionId,
        verification: "verified" as const,
        evidence: rangeEvidence,
      },
    },
    status: "approved" as const,
    reviewerConfirmed: true,
    reviewedAt: "2026-12-15T02:40:00Z",
  }));

export const APPROVED_NESINE_CODE_MAPPINGS: readonly NesineCodeMappingReviewRecord[] = [
  ...HT_FT_MAPPINGS,
  ...TOTAL_GOALS_RANGE_MAPPINGS,
];
