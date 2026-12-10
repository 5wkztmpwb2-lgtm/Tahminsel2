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
    case "both-teams-to-score":
      return id === "yes" ? model.fullTime.bttsYes : id === "no" ? model.fullTime.bttsNo : null;
    case "total-goals-over-under": {
      if (item.line === undefined || !["0.5", "1.5", "2.5", "3.5"].includes(String(item.line))) return null;
      const line = String(item.line) as GoalLine;
      return id === "over" ? model.fullTime.over[line] : id === "under" ? model.fullTime.under[line] : null;
    }
    case "first-half-goals-over-under": {
      if (!model.firstHalf || item.line === undefined || !["0.5", "1.5", "2.5", "3.5"].includes(String(item.line))) return null;
      const line = String(item.line) as GoalLine;
      return id === "over" ? model.firstHalf.over[line] : id === "under" ? model.firstHalf.under[line] : null;
    }
    case "second-half-goals-over-under": {
      if (!model.secondHalf || item.line === undefined || !["0.5", "1.5", "2.5", "3.5"].includes(String(item.line))) return null;
      const line = String(item.line) as GoalLine;
      return id === "over" ? model.secondHalf.over[line] : id === "under" ? model.secondHalf.under[line] : null;
    }
    default:
      return null;
  }
}

/**
 * Prices only explicitly supported canonical outcomes. Unknown market semantics,
 * missing source odds, and non-ready evidence never become recommendations.
 */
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
      marketId: item.marketId,
      selectionId: item.selectionId,
      ...(item.line === undefined ? {} : { line: item.line }),
      decimalOdds: item.decimalOdds,
      modelProbability: probability,
      impliedProbability,
      edge,
      expectedReturnPerUnit: probability * item.decimalOdds - 1,
      assessment: edge > 0 ? "positive_edge" : "no_positive_edge",
    });
  }
  return { predictions, withheld };
}
