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

export interface Tahminsel2NesineMarketPipelineResult {
  review: NesineMappingReviewResult;
  normalization: NesineNormalizationResult;
  readiness: MarketReadiness[];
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
    normalization.accepted.map(item => item.quote),
  );
  return { review, normalization, readiness };
}
