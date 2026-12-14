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

export const APPROVED_NESINE_CODE_MAPPINGS: readonly NesineCodeMappingReviewRecord[] =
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
