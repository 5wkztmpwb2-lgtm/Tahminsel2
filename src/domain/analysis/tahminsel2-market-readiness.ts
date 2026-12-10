import { TAHMINSEL2_MARKET_CATALOG } from "../bets/tahminsel2-catalog.js";
import type { MatchAnalysisContext } from "./match-analysis-context.js";
import {
  getHistoricalGoalMarketRequirements,
} from "./market-evidence-requirements.js";
import {
  evaluateMarketReadiness,
  type MarketReadiness,
  type NesineMarketQuote,
} from "./market-readiness.js";

/**
 * Runs the evidence gate against the actual Tahminsel2 public catalog.
 * Markets without an exact reviewed evidence contract remain blocked;
 * no market semantics are inferred from labels or family names.
 */
export function evaluateTahminsel2MarketReadiness(
  context: MatchAnalysisContext,
  quotes: readonly NesineMarketQuote[],
): MarketReadiness[] {
  const requirements = getHistoricalGoalMarketRequirements(
    TAHMINSEL2_MARKET_CATALOG.map((market) => market.id),
  );
  return evaluateMarketReadiness(
    context,
    TAHMINSEL2_MARKET_CATALOG,
    requirements,
    quotes,
  );
}
