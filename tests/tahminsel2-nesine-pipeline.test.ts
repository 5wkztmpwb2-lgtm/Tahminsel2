import { describe, expect, it } from "vitest";
import { processTahminsel2NesineMarkets, processTahminsel2NesineRawMarkets } from "../src/domain/bets/tahminsel2-nesine-pipeline.js";
import type { MatchAnalysisContext } from "../src/domain/analysis/match-analysis-context.js";
import type { NesineMappingReviewRecord } from "../src/domain/bets/nesine-mapping-review.js";
import type { SourceMarketLabel } from "../src/domain/bets/types.js";

const context = {
 fixture: { matchId: "m1", competition: "League", kickoff: "2026-12-20T18:00:00Z", homeTeam: "A", awayTeam: "B" },
 status: "ready", reason: "test",
 homeHistory: { status: "insufficient_data", reason: "test" },
 awayHistory: { status: "insufficient_data", reason: "test" },
 evidence: { fullTimeGoals: false, firstHalfGoals: false, secondHalfGoals: false, expectedGoals: false, mackolikMatchStatistics: false },
 mackolikStatistics: null,
} as unknown as MatchAnalysisContext;

const evidence = [{ bookmaker: "nesine" as const, sourceUrl: "https://www.nesine.com", checkedAt: "2026-12-01T00:00:00Z" }];
const unverifiedMapping: SourceMarketLabel = {
 bookmaker: "nesine", rawMarketName: "Unreviewed", rawSelectionName: "1",
 marketId: "not-a-canonical-market", selectionId: "1", verification: "unverified", evidence,
};

describe("Tahminsel2 Nesine pipeline review gate", () => {
 it("does not normalize source rows through pending or unconfirmed mappings", () => {
  const reviews: NesineMappingReviewRecord[] = [
   { mapping: unverifiedMapping, status: "pending", reviewerConfirmed: false },
  ];
  const result = processTahminsel2NesineMarkets(context, [{
   bookmaker: "nesine", marketName: "Unreviewed", selectionName: "1", decimalOdds: 1.91, available: true,
  }], reviews);
  expect(result.review.counts.pending).toBe(1);
  expect(result.review.approvedMappings).toHaveLength(0);
  expect(result.normalization.accepted).toHaveLength(0);
  expect(result.normalization.rejected).toHaveLength(1);
 });

 it("keeps live raw provider codes blocked when no code mappings have been reviewed", () => {
  const result = processTahminsel2NesineRawMarkets(context, [{
   marketTypeId: 20,
   outcomes: [
    { selectionCode: 1, decimalOdds: 1.91, available: true },
    { selectionCode: 2, decimalOdds: 3.2, available: true },
   ],
  }], []);
  expect(result.normalization.accepted).toHaveLength(0);
  expect(result.normalization.rejected).toHaveLength(2);
  expect(result.predictionEligibleOutcomes).toEqual([]);
 });

 it("rejects rows with no approved mapping records", () => {
  const result = processTahminsel2NesineMarkets(context, [{
   bookmaker: "nesine", marketName: "Unknown", selectionName: "1", decimalOdds: 1.91, available: true,
  }], []);
  expect(result.normalization.accepted).toHaveLength(0);
  expect(result.normalization.rejected).toHaveLength(1);
  expect(result.readiness.every(item => item.status !== "ready")).toBe(true);
  expect(result.predictionEligibleOutcomes).toEqual([]);
 });
});
