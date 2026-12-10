import type { CanonicalMarket } from "../bets/types.js";
import type { MatchAnalysisContext } from "./match-analysis-context.js";

export type HistoricalEvidenceField =
  | "full_time_goals" | "first_half_goals" | "second_half_goals" | "expected_goals"
  | "home_away_split" | "league_baseline";
export interface MarketEvidenceRequirement {
  marketId: string;
  /** Explicitly authored per-market; no inference from a Turkish display label. */
  historical: HistoricalEvidenceField[];
  /** Exact Maçkolik statistic keys, case-insensitive after trim. */
  mackolikStatisticKeys: string[];
  minimumStatisticCount?: number;
}
export interface NesineMarketQuote {
  marketId: string;
  bookmaker: "nesine";
  available: boolean;
  /** Must be true only after the feed label/outcome has passed registry validation. */
  mappingVerified: boolean;
  /** European half-goal line when this market is line-based. */
  line?: number;
}
export type MarketReadinessStatus = "ready" | "insufficient_data" | "unavailable" | "invalid_requirement";
export interface MarketReadiness {
  marketId: string;
  status: MarketReadinessStatus;
  reason: string;
  missingHistoricalEvidence: HistoricalEvidenceField[];
  missingMackolikStatisticKeys: string[];
  line?: number;
}

function europeanHalfLine(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) &&
    value >= 0.5 && Number.isInteger(value * 2) && Math.abs(value * 2 % 2) === 1;
}
function historicalFieldAvailable(context: MatchAnalysisContext, field: HistoricalEvidenceField): boolean {
  const home = context.homeHistory.teamProfile;
  const away = context.awayHistory.teamProfile;
  switch (field) {
    case "full_time_goals":
      return context.evidence.fullTimeGoals && Boolean(home && away);
    case "first_half_goals":
      return context.evidence.firstHalfGoals;
    case "second_half_goals":
      return context.evidence.secondHalfGoals;
    case "expected_goals":
      return context.evidence.expectedGoals;
    case "home_away_split":
      return Boolean(home && away && home.home.matches > 0 && away.away.matches > 0);
    case "league_baseline":
      return Boolean(home?.competition === context.fixture.competition &&
        away?.competition === context.fixture.competition &&
        home.leagueBaseline && away.leagueBaseline &&
        home.leagueBaseline.matches > 0 && away.leagueBaseline.matches > 0);
  }
}

/**
 * Fails closed for every market unless an explicit requirement, an available
 * Nesine quote, and verified market mapping all exist. Market semantics are
 * never inferred from labels/family names. This reports readiness only.
 */
export function evaluateMarketReadiness(
  context: MatchAnalysisContext,
  catalog: readonly CanonicalMarket[],
  requirements: readonly MarketEvidenceRequirement[],
  quotes: readonly NesineMarketQuote[],
): MarketReadiness[] {
  const requirementCounts = new Map<string, number>();
  for (const requirement of requirements) {
    if (requirement && typeof requirement.marketId === "string") {
      requirementCounts.set(requirement.marketId, (requirementCounts.get(requirement.marketId) ?? 0) + 1);
    }
  }
  const quoteByMarket = new Map<string, NesineMarketQuote[]>();
  for (const quote of quotes) {
    if (!quote || typeof quote.marketId !== "string") continue;
    const rows = quoteByMarket.get(quote.marketId) ?? [];
    rows.push(quote);
    quoteByMarket.set(quote.marketId, rows);
  }
  return catalog.map((market) => {
    const requirementRows = requirements.filter(item => item?.marketId === market.id);
    if (requirementCounts.get(market.id) !== 1 || requirementRows.length !== 1) {
      return { marketId: market.id, status: "invalid_requirement", reason: "market_requirement_missing_or_ambiguous", missingHistoricalEvidence: [], missingMackolikStatisticKeys: [] };
    }
    const requirement = requirementRows[0]!;
    const validRequirement = Array.isArray(requirement.historical) &&
      requirement.historical.every(field => ["full_time_goals","first_half_goals","second_half_goals","expected_goals","home_away_split","league_baseline"].includes(field)) &&
      Array.isArray(requirement.mackolikStatisticKeys) &&
      requirement.mackolikStatisticKeys.every(key => typeof key === "string" && key.trim().length > 0) &&
      (requirement.minimumStatisticCount === undefined ||
        (Number.isInteger(requirement.minimumStatisticCount) && requirement.minimumStatisticCount >= 0));
    if (!validRequirement) {
      return { marketId: market.id, status: "invalid_requirement", reason: "market_requirement_malformed", missingHistoricalEvidence: [], missingMackolikStatisticKeys: [] };
    }
    const marketQuotes = quoteByMarket.get(market.id) ?? [];
    const validQuotes = marketQuotes.filter(quote =>
      quote.bookmaker === "nesine" && quote.available === true && quote.mappingVerified === true &&
      (quote.line === undefined || europeanHalfLine(quote.line))
    );
    if (marketQuotes.length !== 1 || validQuotes.length !== 1) {
      return { marketId: market.id, status: "unavailable", reason: "nesine_quote_missing_ambiguous_or_unverified", missingHistoricalEvidence: [], missingMackolikStatisticKeys: [] };
    }
    if (market.verification !== "verified" ||
        !market.evidence?.some(evidence => evidence.bookmaker === "nesine") ||
        !market.selections.some(selection => selection.verification === "verified" && selection.evidence.some(evidence => evidence.bookmaker === "nesine")) &&
        !market.selectionTemplates?.some(selection => selection.verification === "verified" && selection.evidence.some(evidence => evidence.bookmaker === "nesine"))) {
      return { marketId: market.id, status: "unavailable", reason: "nesine_catalog_semantics_not_verified", missingHistoricalEvidence: [], missingMackolikStatisticKeys: [] };
    }
    const missingHistoricalEvidence = requirement.historical.filter(field => !historicalFieldAvailable(context, field));
    const availableStats = new Set(
      context.mackolikStatistics?.accepted
        ? (context.mackolikStatistics.statistics ?? []).map(item => item.key.trim().toLocaleLowerCase("tr-TR"))
        : [],
    );
    const missingMackolikStatisticKeys = requirement.mackolikStatisticKeys.filter(key =>
      !availableStats.has(key.trim().toLocaleLowerCase("tr-TR")),
    );
    const requiredCount = requirement.minimumStatisticCount ?? requirement.mackolikStatisticKeys.length;
    const countInsufficient = availableStats.size < requiredCount;
    if (missingHistoricalEvidence.length || missingMackolikStatisticKeys.length || countInsufficient) {
      return {
        marketId: market.id, status: "insufficient_data",
        reason: "required_evidence_missing",
        missingHistoricalEvidence, missingMackolikStatisticKeys,
        line: validQuotes[0]!.line,
      };
    }
    return {
      marketId: market.id, status: "ready", reason: "all_declared_evidence_available",
      missingHistoricalEvidence: [], missingMackolikStatisticKeys: [],
      line: validQuotes[0]!.line,
    };
  });
}
