import { TAHMINSEL2_MARKET_CATALOG } from "./tahminsel2-catalog.js";
import {
  buildApprovedNesineMappings,
  type NesineMappingReviewRecord,
  type NesineMappingReviewResult,
} from "./nesine-mapping-review.js";
import {
  normalizeNesineMarketRows,
  type RawNesineMarketRow,
  type NesineNormalizationResult,
} from "./nesine-adapter.js";
import { evaluateTahminsel2MarketReadiness } from "../analysis/tahminsel2-market-readiness.js";
import type { MatchAnalysisContext } from "../analysis/match-analysis-context.js";
import type { MarketReadiness } from "../analysis/market-readiness.js";
import { selectPredictionEligibleOutcomes } from "../analysis/prediction-readiness-gate.js";
import { buildApprovedNesineCodeMappings, normalizeNesineRawMarketCodes, type NesineCodeMappingReviewRecord } from "./nesine-code-mapping.js";
import type { NesineRawMarketSnapshot } from "../matches/match-identity.js";

export interface Tahminsel2NesineMarketPipelineResult {
  review: NesineMappingReviewResult;
  normalization: NesineNormalizationResult;
  readiness: MarketReadiness[];
  /** Strict allowlist for any prediction engine consuming this pipeline. */
  predictionEligibleOutcomes: MarketReadiness[];
}

/** Raw source rows cannot bypass manual mapping review. No network or provider access occurs here. */
export function processTahminsel2NesineMarkets(
  context: MatchAnalysisContext,
  rows: readonly RawNesineMarketRow[],
  mappingReviews: readonly NesineMappingReviewRecord[],
): Tahminsel2NesineMarketPipelineResult {
  const review = buildApprovedNesineMappings(mappingReviews, TAHMINSEL2_MARKET_CATALOG);
  const normalization = normalizeNesineMarketRows(rows, review.approvedMappings, TAHMINSEL2_MARKET_CATALOG);
  const readiness = evaluateTahminsel2MarketReadiness(
    context,
    normalization.accepted.map(item => ({ ...item.quote, decimalOdds: item.decimalOdds })),
  );
  const predictionEligibleOutcomes = selectPredictionEligibleOutcomes(readiness);
  return { review, normalization, readiness, predictionEligibleOutcomes };
}

/** Code-based feed path: only exact reviewed MTID/selection identities can enter market readiness. */
export function processTahminsel2NesineRawMarkets(
  context: MatchAnalysisContext,
  markets: readonly NesineRawMarketSnapshot[],
  codeMappingReviews: readonly NesineCodeMappingReviewRecord[],
): Tahminsel2NesineMarketPipelineResult {
  const review = buildApprovedNesineCodeMappings(codeMappingReviews, TAHMINSEL2_MARKET_CATALOG);
  const codeNormalization = normalizeNesineRawMarketCodes(markets, review.approved);
  const normalization: NesineNormalizationResult = {
    accepted: codeNormalization.accepted.map(quote => ({ quote, decimalOdds: quote.decimalOdds ?? 0 })),
    rejected: codeNormalization.rejected.map(item => ({
      index: item.marketIndex * 100000 + item.outcomeIndex,
      reason: item.reason,
    })),
  };
  const readiness = evaluateTahminsel2MarketReadiness(
    context,
    normalization.accepted.map(item => ({ ...item.quote, decimalOdds: item.decimalOdds })),
  );
  const predictionEligibleOutcomes = selectPredictionEligibleOutcomes(readiness);
  const labelReview = buildApprovedNesineMappings([], TAHMINSEL2_MARKET_CATALOG);
  return {
    review: {
      ...labelReview,
      issues: [
        ...labelReview.issues,
        ...review.blocked.map(item => ({
          index: item.index,
          code: "mapping_invalid" as const,
          reason: item.reason,
        })),
      ],
      counts: {
        total: codeMappingReviews.length,
        approved: review.approved.length,
        pending: codeMappingReviews.filter(item => item.status === "pending").length,
        rejected: codeMappingReviews.filter(item => item.status === "rejected").length,
        blocked: review.blocked.length,
      },
    },
    normalization,
    readiness,
    predictionEligibleOutcomes,
  };
}
