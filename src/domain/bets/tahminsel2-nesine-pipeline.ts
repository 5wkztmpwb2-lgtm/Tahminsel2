import type { SourceMarketLabel } from "./types.js";
import { TAHMINSEL2_MARKET_CATALOG } from "./tahminsel2-catalog.js";
import {
  normalizeNesineMarketRows,
  type RawNesineMarketRow,
  type NesineNormalizationResult,
} from "./nesine-adapter.js";
import {
  evaluateTahminsel2MarketReadiness,
} from "../analysis/tahminsel2-market-readiness.js";
import type { MatchAnalysisContext } from "../analysis/match-analysis-context.js";
import type { MarketReadiness } from "../analysis/market-readiness.js";

export interface Tahminsel2NesineMarketPipelineResult {
  normalization: NesineNormalizationResult;
  readiness: MarketReadiness[];
}

/**
 * The only supported raw-Nesine-to-Tahminsel2-market path.
 * Uses the restricted public catalog and retains source decimal odds.
 * No network access or source-label guessing occurs here.
 */
export function processTahminsel2NesineMarkets(
  context: MatchAnalysisContext,
  rows: readonly RawNesineMarketRow[],
  reviewedMappings: readonly SourceMarketLabel[],
): Tahminsel2NesineMarketPipelineResult {
  const normalization = normalizeNesineMarketRows(
    rows,
    reviewedMappings,
    TAHMINSEL2_MARKET_CATALOG,
  );
  const readiness = evaluateTahminsel2MarketReadiness(
    context,
    normalization.accepted.map(item => item.quote),
  );
  return { normalization, readiness };
}
