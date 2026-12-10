import type { MarketEvidenceRequirement } from "./market-readiness.js";

/**
 * Conservative, explicit historical-data contracts for goal markets.
 * Statistical markets are deliberately absent until their exact Maçkolik
 * statistic keys and period semantics are verified from the selected match.
 * Absence means the market-readiness gate blocks the market.
 */
const GOAL_MARKET_REQUIREMENTS: Readonly<Record<string, readonly string[]>> = {
  // Match-result markets use completed-score history, venue splits and
  // fully-covered opponent-strength observations before they can be assessed.
  "match-result": ["full_time_goals", "home_away_split", "opponent_strength"],
  "double-chance": ["full_time_goals", "home_away_split", "opponent_strength"],
  "draw-no-bet": ["full_time_goals", "home_away_split", "opponent_strength"],
  "handicap-match-result": ["full_time_goals", "home_away_split", "opponent_strength"],
  "second-half-result": ["second_half_goals", "home_away_split", "opponent_strength"],
  "first-half-double-chance": ["first_half_goals", "home_away_split", "opponent_strength"],
  "second-half-double-chance": ["second_half_goals", "home_away_split", "opponent_strength"],
  "first-half-score": ["first_half_goals", "league_first_half_baseline"],
  "match-score": ["full_time_goals", "league_baseline"],
  "winning-margin": ["full_time_goals", "home_away_split", "opponent_strength"],
  "match-result-and-total-goals": ["full_time_goals", "league_baseline", "opponent_strength"],
  "match-result-and-btts": ["full_time_goals", "home_away_split", "opponent_strength"],
  "which-team-scores": ["full_time_goals", "home_away_split"],
  "home-team-win-to-nil": ["full_time_goals", "home_away_split", "opponent_strength"],
  "away-team-win-to-nil": ["full_time_goals", "home_away_split", "opponent_strength"],
  "team-to-qualify": ["full_time_goals", "opponent_strength"],
  "extra-time-result": ["full_time_goals", "opponent_strength"],
  "penalty-shootout-winner": ["full_time_goals", "opponent_strength"],

  "both-teams-to-score": ["full_time_goals", "home_away_split"],
  "first-half-btts": ["first_half_goals"],
  "second-half-btts": ["second_half_goals"],
  "both-halves-btts": ["first_half_goals", "second_half_goals"],
  "home-team-scores-both-halves": ["first_half_goals", "second_half_goals", "home_away_split"],
  "away-team-scores-both-halves": ["first_half_goals", "second_half_goals", "home_away_split"],
  "total-goals-over-under": ["full_time_goals", "league_baseline"],
  "total-goals-range": ["full_time_goals", "league_baseline"],
  "first-half-goals-over-under": ["first_half_goals", "league_first_half_baseline"],
  "second-half-goals-over-under": ["second_half_goals", "league_second_half_baseline"],
  "first-half-result-and-total-goals": ["first_half_goals", "league_first_half_baseline"],
  "home-second_half-goals-over-under": ["second_half_goals", "home_away_split"],
  "away-second_half-goals-over-under": ["second_half_goals", "home_away_split"],
  "home-full_time-goals-over-under": ["full_time_goals", "home_away_split"],
  "away-full_time-goals-over-under": ["full_time_goals", "home_away_split"],
  "home-first_half-goal-band": ["first_half_goals", "home_away_split"],
  "home-second_half-goal-band": ["second_half_goals", "home_away_split"],
  "home-full_time-goal-band": ["full_time_goals", "home_away_split"],
  "away-first_half-goal-band": ["first_half_goals", "home_away_split"],
  "away-second_half-goal-band": ["second_half_goals", "home_away_split"],
  "away-full_time-goal-band": ["full_time_goals", "home_away_split"],
  "home-first_half-to-score": ["first_half_goals", "home_away_split"],
  "home-first_half-clean-sheet": ["first_half_goals", "home_away_split"],
  "home-second_half-to-score": ["second_half_goals", "home_away_split"],
  "home-second_half-clean-sheet": ["second_half_goals", "home_away_split"],
  "home-full_time-to-score": ["full_time_goals", "home_away_split"],
  "home-full_time-clean-sheet": ["full_time_goals", "home_away_split"],
  "away-first_half-to-score": ["first_half_goals", "home_away_split"],
  "away-first_half-clean-sheet": ["first_half_goals", "home_away_split"],
  "away-second_half-to-score": ["second_half_goals", "home_away_split"],
  "away-second_half-clean-sheet": ["second_half_goals", "home_away_split"],
  "away-full_time-to-score": ["full_time_goals", "home_away_split"],
  "away-full_time-clean-sheet": ["full_time_goals", "home_away_split"],
  "match-result-and-total-goals": ["full_time_goals", "league_baseline", "opponent_strength"],
  "match-result-and-btts": ["full_time_goals", "home_away_split", "opponent_strength"],
  "total-goals-over-under-and-btts": ["full_time_goals", "league_baseline"],
  "which-team-scores": ["full_time_goals", "home_away_split"],
  "most-goals-half": ["first_half_goals", "second_half_goals"],
  "home-team-most-goals-half": ["first_half_goals", "second_half_goals", "home_away_split"],
  "away-team-most-goals-half": ["first_half_goals", "second_half_goals", "home_away_split"],
  "home-team-wins-both-halves": ["first_half_goals", "second_half_goals", "home_away_split", "opponent_strength"],
  "away-team-wins-both-halves": ["first_half_goals", "second_half_goals", "home_away_split", "opponent_strength"],
  "home-team-wins-a-half": ["first_half_goals", "second_half_goals", "home_away_split", "opponent_strength"],
  "away-team-wins-a-half": ["first_half_goals", "second_half_goals", "home_away_split", "opponent_strength"],
};

/** Exact total-goal Alt/Üst markets with the user's restricted European line set. */
function isRestrictedGoalLineMarket(marketId: string): boolean {
  return new Set([
    "total-goals-over-under",
    "first-half-goals-over-under",
    "second-half-goals-over-under",
    "home-full_time-goals-over-under",
    "away-full_time-goals-over-under",
    "home-team-total-goals-over-under",
    "away-team-total-goals-over-under",
    "home-team-first-half-goals-over-under",
    "away-team-first-half-goals-over-under",
  ]).has(marketId);
}

/** Returns requirements only for explicitly reviewed goal-market IDs. */
export function getHistoricalGoalMarketRequirements(
  marketIds: readonly string[],
): MarketEvidenceRequirement[] {
  const seen = new Set<string>();
  const result: MarketEvidenceRequirement[] = [];
  for (const marketId of marketIds) {
    if (typeof marketId !== "string" || seen.has(marketId)) continue;
    seen.add(marketId);
    const fields = GOAL_MARKET_REQUIREMENTS[marketId];
    if (!fields) continue;
    result.push({
      marketId,
      historical: [...fields] as MarketEvidenceRequirement["historical"],
      mackolikStatisticKeys: [],
      ...(isRestrictedGoalLineMarket(marketId) ? { allowedLines: [0.5, 1.5, 2.5, 3.5] } : {}),
    });
  }
  return result;
}

/** Exact IDs with a reviewed historical-only evidence contract. */
export const HISTORICAL_GOAL_MARKET_IDS: readonly string[] =
  Object.freeze(Object.keys(GOAL_MARKET_REQUIREMENTS));
