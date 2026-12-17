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

/**
 * Maç Sonucu (MTID 1), Karşılıklı Gol (MTID 38), Korner Alt/Üst (MTID 216) and 1. Yarı Korner Alt/Üst
 * (MTID 218): names, keys and outcome order read on 2026-12-17 from Nesine's public market dictionary
 * (GetOutcomeGroupFilters?sportId=1) and matched to the live bulletin's MTID/MT/MST codes.
 * MS outcomes 1/2/3 = MS 1 / MS X / MS 2; KG 1/2 = Var / Yok; corner outcomes 1/2 = Alt / Üst with the
 * line in SOV. Owner asked in chat on 2026-12-17 to finish the market definitions.
 */
const dictionaryEvidence = [{
  bookmaker: "nesine" as const,
  sourceUrl: "https://www.nesine.com",
  checkedAt: "2026-12-17T05:40:00Z",
  notes: "Market name, key (MTID) and outcome order read from Nesine's public market dictionary (bulten.nesine.com GetOutcomeGroupFilters, sportId=1); owner approved.",
}];
const REVIEWED_AT = "2026-12-17T05:40:00Z";

function record(
  marketTypeId: number, marketType: number, marketSubType: number, selectionCode: number,
  marketId: string, selectionId: string, rawName: string, sov?: number,
): NesineCodeMappingReviewRecord {
  return {
    record: {
      marketTypeId, selectionCode, marketType, marketSubType,
      ...(sov === undefined ? {} : { sourceOverUnderValue: sov, line: sov }),
      mapping: {
        bookmaker: "nesine" as const,
        rawMarketName: "MTID:" + marketTypeId,
        rawSelectionName: rawName + (sov === undefined ? "" : "@" + sov),
        marketId, selectionId, verification: "verified" as const, evidence: dictionaryEvidence,
      },
    },
    status: "approved" as const, reviewerConfirmed: true, reviewedAt: REVIEWED_AT,
  };
}

const MATCH_RESULT_MAPPINGS = (["1", "X", "2"] as const).map((id, i) => record(1, 1, 1, i + 1, "match-result", id, "N:" + (i + 1)));
const BTTS_MAPPINGS = (["yes", "no"] as const).map((id, i) => record(38, 2, 89, i + 1, "both-teams-to-score", id, "N:" + (i + 1)));
const lines = (from: number, to: number) => Array.from({ length: Math.round(to - from) + 1 }, (_, i) => from + i);
const CORNER_MAPPINGS = lines(3.5, 16.5).flatMap(line => (["under", "over"] as const).map((id, i) =>
  record(216, 2, 48, i + 1, "total-corners-over-under", id, "N:" + (i + 1), line)));
const FIRST_HALF_CORNER_MAPPINGS = lines(0.5, 9.5).flatMap(line => (["under", "over"] as const).map((id, i) =>
  record(218, 2, 49, i + 1, "first-half-corners-over-under", id, "N:" + (i + 1), line)));

export const APPROVED_NESINE_CODE_MAPPINGS: readonly NesineCodeMappingReviewRecord[] = [
  ...HT_FT_MAPPINGS,
  ...TOTAL_GOALS_RANGE_MAPPINGS,
  ...MATCH_RESULT_MAPPINGS,
  ...BTTS_MAPPINGS,
  ...CORNER_MAPPINGS,
  ...FIRST_HALF_CORNER_MAPPINGS,
];
