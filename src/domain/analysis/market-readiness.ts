import type { CanonicalMarket, CanonicalSelection } from "../bets/types.js";
import type { MatchAnalysisContext } from "./match-analysis-context.js";

export type HistoricalEvidenceField =
  | "full_time_goals" | "first_half_goals" | "second_half_goals" | "expected_goals"
  | "home_away_split" | "league_baseline"
  | "league_first_half_baseline" | "league_second_half_baseline" | "opponent_strength";
export interface MarketEvidenceRequirement {
  marketId: string;
  historical: HistoricalEvidenceField[];
  mackolikStatisticKeys: string[];
  /** Required Maçkolik period when statistic keys are declared. */
  mackolikStatisticPeriod?: "match" | "first_half" | "second_half";
  minimumStatisticCount?: number;
  /** Explicit permitted lines for this exact market; omitted means its reviewed policy applies. */
  allowedLines?: readonly number[];
}
export interface NesineMarketQuote {
  marketId: string;
  /** Exact canonical outcome ID, never a display label. */
  selectionId: string;
  bookmaker: "nesine";
  available: boolean;
  mappingVerified: boolean;
  /** Decimal price copied from the exact Nesine source row. */
  decimalOdds?: number;
  /** Exact European half line for line-based markets. */
  line?: number;
  threshold?: number;
  firstHalfLine?: number;
  secondHalfLine?: number;
}
export type MarketReadinessStatus = "ready" | "insufficient_data" | "unavailable" | "invalid_requirement";
export interface MarketReadiness {
  marketId: string;
  selectionId?: string;
  status: MarketReadinessStatus;
  reason: string;
  decimalOdds?: number;
  missingHistoricalEvidence: HistoricalEvidenceField[];
  missingMackolikStatisticKeys: string[];
  line?: number;
  threshold?: number;
  firstHalfLine?: number;
  secondHalfLine?: number;
}

const ALLOWED_EUROPEAN_HALF_LINES = new Set([0.5, 1.5, 2.5, 3.5]);

function europeanHalfLine(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) &&
    ALLOWED_EUROPEAN_HALF_LINES.has(value);
}
function europeanHandicapLine(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && Number.isInteger(value * 2);
}
function historicalFieldAvailable(context: MatchAnalysisContext, field: HistoricalEvidenceField): boolean {
  if (!context || typeof context !== "object") return false;
  const home = context.homeHistory?.teamProfile;
  const away = context.awayHistory?.teamProfile;
  const evidence = context.evidence;
  switch (field) {
    case "full_time_goals": return evidence?.fullTimeGoals === true && Boolean(home && away);
    case "first_half_goals": return evidence?.firstHalfGoals === true;
    case "second_half_goals": return evidence?.secondHalfGoals === true;
    case "expected_goals": return evidence?.expectedGoals === true;
    case "home_away_split":
      return Boolean(home?.home && away?.away &&
        Number.isInteger(home.home.matches) && home.home.matches >= 2 &&
        Number.isInteger(away.away.matches) && away.away.matches >= 2);
    case "league_baseline":
      return Boolean(home?.competition === context.fixture?.competition &&
        away?.competition === context.fixture?.competition &&
        home.leagueBaseline && away.leagueBaseline &&
        Number.isFinite(home.leagueBaseline.matches) && home.leagueBaseline.matches > 0 &&
        Number.isFinite(away.leagueBaseline.matches) && away.leagueBaseline.matches > 0 &&
        typeof home.leagueBaseline.goalsPerMatch === "number" &&
        Number.isFinite(home.leagueBaseline.goalsPerMatch) && home.leagueBaseline.goalsPerMatch >= 0 &&
        typeof away.leagueBaseline.goalsPerMatch === "number" &&
        Number.isFinite(away.leagueBaseline.goalsPerMatch) && away.leagueBaseline.goalsPerMatch >= 0);
    case "league_first_half_baseline":
      return Boolean(home?.competition === context.fixture?.competition &&
        away?.competition === context.fixture?.competition &&
        Number.isInteger(home?.leagueBaseline?.firstHalfMatches) && (home?.leagueBaseline?.firstHalfMatches ?? 0) > 0 &&
        Number.isInteger(away?.leagueBaseline?.firstHalfMatches) && (away?.leagueBaseline?.firstHalfMatches ?? 0) > 0 &&
        typeof home?.leagueBaseline?.firstHalfGoalsPerMatch === "number" &&
        Number.isFinite(home.leagueBaseline.firstHalfGoalsPerMatch) && home.leagueBaseline.firstHalfGoalsPerMatch >= 0 &&
        typeof away?.leagueBaseline?.firstHalfGoalsPerMatch === "number" &&
        Number.isFinite(away.leagueBaseline.firstHalfGoalsPerMatch) && away.leagueBaseline.firstHalfGoalsPerMatch >= 0);
    case "opponent_strength":
      return Boolean(
        home?.overall && away?.overall &&
        Number.isFinite(home.overall.matches) && home.overall.matches > 0 &&
        Number.isInteger(home.overall.opponentStrengthMatches) &&
        home.overall.opponentStrengthMatches === home.overall.matches &&
        Number.isFinite(away.overall.matches) && away.overall.matches > 0 &&
        Number.isInteger(away.overall.opponentStrengthMatches) &&
        away.overall.opponentStrengthMatches === away.overall.matches &&
        Number.isFinite(home.overall.averageOpponentStrength) &&
        home.overall.averageOpponentStrength! >= 0 && home.overall.averageOpponentStrength! <= 100 &&
        Number.isFinite(away.overall.averageOpponentStrength) &&
        away.overall.averageOpponentStrength! >= 0 && away.overall.averageOpponentStrength! <= 100);
    case "league_second_half_baseline":
      return Boolean(home?.competition === context.fixture?.competition &&
        away?.competition === context.fixture?.competition &&
        Number.isInteger(home?.leagueBaseline?.secondHalfMatches) && (home?.leagueBaseline?.secondHalfMatches ?? 0) > 0 &&
        Number.isInteger(away?.leagueBaseline?.secondHalfMatches) && (away?.leagueBaseline?.secondHalfMatches ?? 0) > 0 &&
        typeof home?.leagueBaseline?.secondHalfGoalsPerMatch === "number" &&
        Number.isFinite(home.leagueBaseline.secondHalfGoalsPerMatch) && home.leagueBaseline.secondHalfGoalsPerMatch >= 0 &&
        typeof away?.leagueBaseline?.secondHalfGoalsPerMatch === "number" &&
        Number.isFinite(away.leagueBaseline.secondHalfGoalsPerMatch) && away.leagueBaseline.secondHalfGoalsPerMatch >= 0);
  }
}
function verifiedNesineSelection(market: CanonicalMarket, selectionId: string): CanonicalSelection | undefined {
  if (!market || !Array.isArray(market.selections) ||
      (market.selectionTemplates !== undefined && !Array.isArray(market.selectionTemplates))) return undefined;
  const candidates = [...market.selections, ...(market.selectionTemplates ?? [])];
  const matches = candidates.filter(selection => selection && typeof selection.id === "string" && selection.id === selectionId);
  if (matches.length !== 1) return undefined;
  const selection = matches[0]!;
  return selection.verification === "verified" &&
    Array.isArray(selection.evidence) &&
    selection.evidence.some(evidence => evidence?.bookmaker === "nesine")
    ? selection : undefined;
}

/** Evaluates every distinct Nesine outcome/line independently; never collapses a market to one quote. */
export function evaluateMarketReadiness(
  context: MatchAnalysisContext,
  catalog: readonly CanonicalMarket[],
  requirements: readonly MarketEvidenceRequirement[],
  quotes: readonly NesineMarketQuote[],
): MarketReadiness[] {
  if (!Array.isArray(catalog)) return [];
  const safeCatalog = catalog.filter((market): market is CanonicalMarket =>
    market !== null && typeof market === "object" &&
    typeof market.id === "string" && market.id.trim().length > 0);
  const safeRequirements: readonly MarketEvidenceRequirement[] =
    Array.isArray(requirements) ? requirements : [];
  const safeQuotes: readonly NesineMarketQuote[] =
    Array.isArray(quotes) ? quotes : [];

  const requirementCounts = new Map<string, number>();
  for (const requirement of safeRequirements) {
    if (requirement && typeof requirement.marketId === "string") {
      requirementCounts.set(requirement.marketId, (requirementCounts.get(requirement.marketId) ?? 0) + 1);
    }
  }
  const quoteByMarket = new Map<string, NesineMarketQuote[]>();
  for (const quote of safeQuotes) {
    if (!quote || typeof quote.marketId !== "string") continue;
    const rows = quoteByMarket.get(quote.marketId) ?? [];
    rows.push(quote);
    quoteByMarket.set(quote.marketId, rows);
  }

  const results: MarketReadiness[] = [];
  for (const market of safeCatalog) {
    const requirementRows = safeRequirements.filter(item => item?.marketId === market.id);
    if (requirementCounts.get(market.id) !== 1 || requirementRows.length !== 1) {
      results.push({ marketId: market.id, status: "invalid_requirement", reason: "market_requirement_missing_or_ambiguous", missingHistoricalEvidence: [], missingMackolikStatisticKeys: [] });
      continue;
    }
    const requirement = requirementRows[0]!;
    const validRequirement = Array.isArray(requirement.historical) &&
      requirement.historical.every(field => ["full_time_goals","first_half_goals","second_half_goals","expected_goals","home_away_split","league_baseline","league_first_half_baseline","league_second_half_baseline","opponent_strength"].includes(field)) &&
      Array.isArray(requirement.mackolikStatisticKeys) &&
      requirement.mackolikStatisticKeys.every(key => typeof key === "string" && key.trim().length > 0) &&
      new Set(requirement.historical).size === requirement.historical.length &&
      new Set(requirement.mackolikStatisticKeys.map(key => key.trim().toLocaleLowerCase("tr-TR"))).size === requirement.mackolikStatisticKeys.length &&
      ((requirement.mackolikStatisticKeys.length === 0 &&
        (requirement.minimumStatisticCount === undefined || requirement.minimumStatisticCount === 0)) ||
        ["match", "first_half", "second_half"].includes(requirement.mackolikStatisticPeriod ?? "")) &&
      (requirement.minimumStatisticCount === undefined ||
        (Number.isInteger(requirement.minimumStatisticCount) && requirement.minimumStatisticCount >= 0 &&
          requirement.minimumStatisticCount <= requirement.mackolikStatisticKeys.length)) &&
      (requirement.allowedLines === undefined ||
        (Array.isArray(requirement.allowedLines) && requirement.allowedLines.length > 0 &&
          requirement.allowedLines.every(line => europeanHalfLine(line)) &&
          new Set(requirement.allowedLines).size === requirement.allowedLines.length));
    if (!validRequirement) {
      results.push({ marketId: market.id, status: "invalid_requirement", reason: "market_requirement_malformed", missingHistoricalEvidence: [], missingMackolikStatisticKeys: [] });
      continue;
    }
    if (!market || typeof market.id !== "string" || market.verification !== "verified" ||
        !Array.isArray(market.evidence) || !market.evidence.some(evidence => evidence?.bookmaker === "nesine")) {
      results.push({ marketId: market.id, status: "unavailable", reason: "nesine_market_semantics_not_verified", missingHistoricalEvidence: [], missingMackolikStatisticKeys: [] });
      continue;
    }
    const marketQuotes = quoteByMarket.get(market.id) ?? [];
    if (marketQuotes.length === 0) {
      results.push({ marketId: market.id, status: "unavailable", reason: "nesine_quote_missing", missingHistoricalEvidence: [], missingMackolikStatisticKeys: [] });
      continue;
    }

    const missingHistoricalEvidence = requirement.historical.filter(field => !historicalFieldAvailable(context, field));
    const validPeriods = ["match", "first_half", "second_half"];
    const availableStats = new Set(
      context?.mackolikStatistics?.accepted === true && Array.isArray(context.mackolikStatistics.statistics)
        ? context.mackolikStatistics.statistics
            .filter(item => item && typeof item.key === "string" && item.key.trim().length > 0 &&
              typeof item.value === "number" && Number.isFinite(item.value) && item.value >= 0 &&
              validPeriods.includes(item.period))
            .map(item => item.period + "::" + item.key.trim().toLocaleLowerCase("tr-TR"))
        : [],
    );
    const requiredPeriod = requirement.mackolikStatisticPeriod;
    const missingMackolikStatisticKeys = requirement.mackolikStatisticKeys.filter(key =>
      !availableStats.has(requiredPeriod + "::" + key.trim().toLocaleLowerCase("tr-TR")),
    );
    const requiredCount = requirement.minimumStatisticCount ?? requirement.mackolikStatisticKeys.length;
    // Count only explicitly reviewed keys; unrelated provider statistics cannot unlock a market.
    const availableCountInRequiredPeriod = requiredPeriod
      ? requirement.mackolikStatisticKeys.filter(key =>
          availableStats.has(requiredPeriod + "::" + key.trim().toLocaleLowerCase("tr-TR")),
        ).length
      : 0;
    const countInsufficient = availableCountInRequiredPeriod < requiredCount;
    const statisticEvidenceMissing = requirement.minimumStatisticCount === undefined
      ? missingMackolikStatisticKeys.length > 0
      : countInsufficient;

    const quoteIdentity = (quote: NesineMarketQuote): string => {
      const selectionId = typeof quote.selectionId === "string" ? quote.selectionId : "";
      const lineKey = quote.line === undefined ? "no-line" : String(quote.line);
      const thresholdKey = quote.threshold === undefined ? "no-threshold" : String(quote.threshold);
      const halvesKey = quote.firstHalfLine === undefined && quote.secondHalfLine === undefined
        ? "no-halves" : String(quote.firstHalfLine) + "/" + String(quote.secondHalfLine);
      return selectionId + "|" + lineKey + "|" + thresholdKey + "|" + halvesKey;
    };
    const quoteIdentityCounts = new Map<string, number>();
    for (const quote of marketQuotes) {
      const identity = quoteIdentity(quote);
      quoteIdentityCounts.set(identity, (quoteIdentityCounts.get(identity) ?? 0) + 1);
    }
    for (const quote of marketQuotes) {
      const selectionId = typeof quote.selectionId === "string" ? quote.selectionId : "";
      const duplicate = (quoteIdentityCounts.get(quoteIdentity(quote)) ?? 0) > 1;
      const lineValid = market.selectionModel === "both_halves_over_under"
        ? quote.line === undefined
        : market.linePolicy === "european_half"
          ? europeanHalfLine(quote.line) &&
            (requirement.allowedLines === undefined || requirement.allowedLines.includes(quote.line))
          : market.linePolicy === "european_handicap"
            ? europeanHandicapLine(quote.line) &&
              (selectionId !== "X" || Number.isInteger(quote.line))
            : quote.line === undefined;
      const halfLinesValid = market.selectionModel === "both_halves_over_under"
        ? europeanHalfLine(quote.firstHalfLine) && europeanHalfLine(quote.secondHalfLine) &&
          (requirement.allowedLines === undefined ||
            (requirement.allowedLines.includes(quote.firstHalfLine) &&
             requirement.allowedLines.includes(quote.secondHalfLine))) &&
          quote.line === undefined && quote.threshold === undefined
        : quote.firstHalfLine === undefined && quote.secondHalfLine === undefined;
      const thresholdValid = market.selectionModel === undefined ||
        market.selectionModel === "over_under_line" ||
        market.selectionModel === "player_selection" ||
        market.selectionModel === "both_halves_over_under"
        ? quote.threshold === undefined
        : market.thresholdPolicy === "integer_at_least"
          ? Number.isSafeInteger(quote.threshold) && quote.threshold! >= 0
          : market.thresholdPolicy === "percentage_point"
            ? Number.isInteger(quote.threshold) && quote.threshold! >= 0 && quote.threshold! <= 100
            : false;
      const selectionValid = Boolean(selectionId && verifiedNesineSelection(market, selectionId));
      const quoteValid = quote.bookmaker === "nesine" && quote.available === true &&
        quote.mappingVerified === true && lineValid && halfLinesValid && thresholdValid && selectionValid && !duplicate;
      if (!quoteValid) {
        results.push({
          marketId: market.id, ...(selectionId ? { selectionId } : {}),
          status: "unavailable",
          reason: duplicate ? "duplicate_selection_line_quote" :
            !selectionValid ? "nesine_selection_mapping_not_verified" :
            !lineValid ? "unsupported_or_missing_european_line" : "nesine_quote_unavailable_or_unverified",
          missingHistoricalEvidence: [], missingMackolikStatisticKeys: [],
          ...(quote.line === undefined ? {} : { line: quote.line }),
          ...(quote.threshold === undefined ? {} : { threshold: quote.threshold }),
          ...(quote.firstHalfLine === undefined ? {} : { firstHalfLine: quote.firstHalfLine }),
          ...(quote.secondHalfLine === undefined ? {} : { secondHalfLine: quote.secondHalfLine }),
        });
        continue;
      }
      if (missingHistoricalEvidence.length || statisticEvidenceMissing) {
        results.push({
          marketId: market.id, selectionId, status: "insufficient_data",
          reason: "required_evidence_missing", ...(typeof quote.decimalOdds === "number" ? { decimalOdds: quote.decimalOdds } : {}), missingHistoricalEvidence,
          missingMackolikStatisticKeys, ...(quote.line === undefined ? {} : { line: quote.line }),
          ...(quote.threshold === undefined ? {} : { threshold: quote.threshold }),
          ...(quote.firstHalfLine === undefined ? {} : { firstHalfLine: quote.firstHalfLine }),
          ...(quote.secondHalfLine === undefined ? {} : { secondHalfLine: quote.secondHalfLine }),
        });
      } else {
        results.push({
          marketId: market.id, selectionId, status: "ready",
          reason: "all_declared_evidence_available", ...(typeof quote.decimalOdds === "number" ? { decimalOdds: quote.decimalOdds } : {}), missingHistoricalEvidence: [],
          missingMackolikStatisticKeys, ...(quote.line === undefined ? {} : { line: quote.line }),
          ...(quote.threshold === undefined ? {} : { threshold: quote.threshold }),
          ...(quote.firstHalfLine === undefined ? {} : { firstHalfLine: quote.firstHalfLine }),
          ...(quote.secondHalfLine === undefined ? {} : { secondHalfLine: quote.secondHalfLine }),
        });
      }
    }
  }
  return results;
}
