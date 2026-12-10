import type { MarketReadiness } from "../analysis/market-readiness.js";
import type { GoalProbabilityModel } from "./goal-probability-model.js";

export interface MarketPrediction {
  marketId: string;
  selectionId: string;
  line?: number;
  decimalOdds: number;
  modelProbability: number;
  impliedProbability: number;
  edge: number;
  expectedReturnPerUnit: number;
  assessment: "positive_edge" | "no_positive_edge";
}
export interface MarketPredictionResult {
  predictions: MarketPrediction[];
  withheld: Array<{ marketId: string; selectionId?: string; reason: string }>;
}
type GoalLine = "0.5" | "1.5" | "2.5" | "3.5";

function probabilityFor(item: MarketReadiness, model: GoalProbabilityModel): number | null {
  const id = item.selectionId;
  if (!id) return null;
  switch (item.marketId) {
    case "match-result":
      return id === "1" ? model.fullTime.homeWin : id === "X" ? model.fullTime.draw : id === "2" ? model.fullTime.awayWin : null;
    case "double-chance":
      return id === "1x" ? model.fullTime.homeWin + model.fullTime.draw
        : id === "x2" ? model.fullTime.draw + model.fullTime.awayWin
        : id === "12" ? model.fullTime.homeWin + model.fullTime.awayWin : null;
    case "total-goals-range":
      return model.fullTime.goalRanges[id as keyof typeof model.fullTime.goalRanges] ?? null;
    case "both-teams-to-score":
      return id === "yes" ? model.fullTime.bttsYes : id === "no" ? model.fullTime.bttsNo : null;
    case "which-team-scores": {
      const homeScores = model.fullTime.teamGoals.home.over["0.5"];
      const awayScores = model.fullTime.teamGoals.away.over["0.5"];
      const homeConcedesZero = model.fullTime.teamGoals.home.cleanSheet.yes;
      const awayConcedesZero = model.fullTime.teamGoals.away.cleanSheet.yes;
      const both = model.fullTime.bttsYes;
      // Independent-Poisson score model: team scoring and opponent clean-sheet
      // events are independent by construction.
      return id === "home-only" ? homeScores * homeConcedesZero
        : id === "away-only" ? awayScores * awayConcedesZero
        : id === "both" ? both
        : id === "none" ? homeConcedesZero * awayConcedesZero : null;
    }
    case "first-half-score":
      return model.firstHalfScores?.[id as keyof NonNullable<GoalProbabilityModel["firstHalfScores"]>] ?? null;
    case "first-half-result":
      return model.firstHalf ? (id === "1" ? model.firstHalf.homeWin : id === "X" ? model.firstHalf.draw : id === "2" ? model.firstHalf.awayWin : null) : null;
    case "first-half-result-and-btts":
      return model.firstHalfResultAndBtts?.[id as keyof NonNullable<GoalProbabilityModel["firstHalfResultAndBtts"]>] ?? null;
    case "match-result-and-btts":
      return model.fullTimeResultAndBtts?.[id as keyof NonNullable<GoalProbabilityModel["fullTimeResultAndBtts"]>] ?? null;
    case "match-result-and-total-goals": {
      if (item.line === undefined || !["0.5", "1.5", "2.5", "3.5"].includes(String(item.line))) return null;
      const key = id as keyof NonNullable<GoalProbabilityModel["fullTimeResultAndTotalGoals"]>;
      return model.fullTimeResultAndTotalGoals?.[key]?.[String(item.line) as GoalLine] ?? null;
    }
    case "total-goals-over-under-and-btts": {
      if (item.line === undefined || !["0.5", "1.5", "2.5", "3.5"].includes(String(item.line))) return null;
      const key = id as keyof NonNullable<GoalProbabilityModel["fullTimeGoalsAndBtts"]>;
      return model.fullTimeGoalsAndBtts?.[key]?.[String(item.line) as GoalLine] ?? null;
    }
    case "first-half-result-and-total-goals": {
      if (!model.firstHalfResultAndTotalGoals || item.line === undefined || !["0.5", "1.5", "2.5", "3.5"].includes(String(item.line))) return null;
      const key = id as keyof NonNullable<GoalProbabilityModel["firstHalfResultAndTotalGoals"]>;
      return model.firstHalfResultAndTotalGoals[key]?.[String(item.line) as GoalLine] ?? null;
    }
    case "first-half-btts":
      return model.firstHalf ? (id === "yes" ? model.firstHalf.bttsYes : id === "no" ? model.firstHalf.bttsNo : null) : null;
    case "second-half-btts":
      return model.secondHalf ? (id === "yes" ? model.secondHalf.bttsYes : id === "no" ? model.secondHalf.bttsNo : null) : null;
    case "both-halves-btts":
      return model.bothHalvesBtts?.[id as keyof NonNullable<GoalProbabilityModel["bothHalvesBtts"]>] ?? null;
    case "half-time-full-time":
      return model.halfTimeFullTime?.[id as keyof NonNullable<GoalProbabilityModel["halfTimeFullTime"]>] ?? null;
    case "home-team-scores-both-halves":
      return model.homeScoresBothHalves?.[id as "yes" | "no"] ?? null;
    case "away-team-scores-both-halves":
      return model.awayScoresBothHalves?.[id as "yes" | "no"] ?? null;
    case "home-team-total-goals-over-under":
    case "away-team-total-goals-over-under":
    case "home-team-first-half-goals-over-under":
    case "away-team-first-half-goals-over-under":
    case "home-full_time-goals-over-under":
    case "away-full_time-goals-over-under":
    case "home-second_half-goals-over-under":
    case "away-second_half-goals-over-under": {
      if (item.line === undefined || !["0.5", "1.5", "2.5", "3.5"].includes(String(item.line))) return null;
      const line = String(item.line) as GoalLine;
      const period = item.marketId.includes("first-half") || item.marketId.includes("first_half")
        ? model.firstHalf
        : item.marketId.includes("second_half") ? model.secondHalf : model.fullTime;
      if (!period) return null;
      const side = item.marketId.startsWith("home-") ? period.teamGoals.home : period.teamGoals.away;
      return id === "over" ? side.over[line] : id === "under" ? side.under[line] : null;
    }
    case "home-first_half-clean-sheet":
    case "home-second_half-clean-sheet":
    case "home-full_time-clean-sheet":
    case "away-first_half-clean-sheet":
    case "away-second_half-clean-sheet":
    case "away-full_time-clean-sheet": {
      const period = item.marketId.includes("first_half") ? model.firstHalf
        : item.marketId.includes("second_half") ? model.secondHalf : model.fullTime;
      if (!period || (id !== "yes" && id !== "no")) return null;
      const side = item.marketId.startsWith("home-") ? period.teamGoals.home : period.teamGoals.away;
      return side.cleanSheet[id];
    }
    case "total-goals-over-under":
    case "first-half-goals-over-under":
    case "second-half-goals-over-under": {
      if (item.line === undefined || !["0.5", "1.5", "2.5", "3.5"].includes(String(item.line))) return null;
      const line = String(item.line) as GoalLine;
      const period = item.marketId === "total-goals-over-under" ? model.fullTime
        : item.marketId === "first-half-goals-over-under" ? model.firstHalf : model.secondHalf;
      if (!period) return null;
      return id === "over" ? period.over[line] : id === "under" ? period.under[line] : null;
    }
    default:
      return null;
  }
}

/** Exact canonical IDs only; no fuzzy market-name inference or bookmaker-price synthesis. */
export function evaluateMarketPredictions(
  readiness: readonly MarketReadiness[],
  model: GoalProbabilityModel,
): MarketPredictionResult {
  const predictions: MarketPrediction[] = [];
  const withheld: MarketPredictionResult["withheld"] = [];
  for (const item of readiness) {
    if (!item || item.status !== "ready" || !item.selectionId) continue;
    if (typeof item.decimalOdds !== "number" || !Number.isFinite(item.decimalOdds) || item.decimalOdds <= 1) {
      withheld.push({ marketId: item.marketId, selectionId: item.selectionId, reason: "verified_nesine_decimal_odds_missing" });
      continue;
    }
    const probability = probabilityFor(item, model);
    if (probability === null || !Number.isFinite(probability) || probability < 0 || probability > 1) {
      withheld.push({ marketId: item.marketId, selectionId: item.selectionId, reason: "market_semantics_not_supported_by_current_model" });
      continue;
    }
    const impliedProbability = 1 / item.decimalOdds;
    const edge = probability - impliedProbability;
    predictions.push({
      marketId: item.marketId, selectionId: item.selectionId,
      ...(item.line === undefined ? {} : { line: item.line }),
      decimalOdds: item.decimalOdds, modelProbability: probability,
      impliedProbability, edge, expectedReturnPerUnit: probability * item.decimalOdds - 1,
      assessment: edge > 0 ? "positive_edge" : "no_positive_edge",
    });
  }
  return { predictions, withheld };
}
