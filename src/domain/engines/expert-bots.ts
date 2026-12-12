import { evaluateMarketPredictions, type MarketPredictionResult } from "./market-prediction-engine.js";
import { calculateGoalProbabilities, type GoalProbabilityModel } from "./goal-probability-model.js";
import type { MatchAnalysisContext } from "../analysis/match-analysis-context.js";
import type { MarketReadiness } from "../analysis/market-readiness.js";
import { selectPredictionEligibleOutcomes } from "../analysis/prediction-readiness-gate.js";

export type ExpertBotStatus = "ready" | "partial" | "blocked";

export interface ExpertBotResult<T> {
  bot: "goals_and_result" | "match_statistics" | "team_performance";
  status: ExpertBotStatus;
  reason: string;
  evidence: T;
}

export interface GoalsAndResultEvidence {
  home: {
    matches: number;
    goalsFor: number | null;
    goalsAgainst: number | null;
    firstHalfGoalsFor: number | null;
    firstHalfGoalsAgainst: number | null;
    secondHalfGoalsFor: number | null;
    secondHalfGoalsAgainst: number | null;
    xgFor: number | null;
    xgMatches?: number;
  } | null;
  away: {
    matches: number;
    goalsFor: number | null;
    goalsAgainst: number | null;
    firstHalfGoalsFor: number | null;
    firstHalfGoalsAgainst: number | null;
    secondHalfGoalsFor: number | null;
    secondHalfGoalsAgainst: number | null;
    xgFor: number | null;
    xgMatches?: number;
  } | null;
  homeVenue?: { matches: number; goalsFor: number | null; goalsAgainst: number | null } | null;
  awayVenue?: { matches: number; goalsFor: number | null; goalsAgainst: number | null } | null;
  league: {
    goalsPerMatch: number | null;
    firstHalfGoalsPerMatch: number | null;
    secondHalfGoalsPerMatch: number | null;
    matches: number;
  } | null;
}

export interface MatchStatisticsEvidence {
  matchId: string | null;
  statistics: Array<{ key: string; period: "match" | "first_half" | "second_half"; value: number }>;
}

export interface TeamPerformanceEvidence {
  homeVenue: {
    matches: number;
    goalsFor: number | null;
    goalsAgainst: number | null;
    opponentStrength: number | null;
    opponentStrengthMatches: number;
  } | null;
  awayVenue: {
    matches: number;
    goalsFor: number | null;
    goalsAgainst: number | null;
    opponentStrength: number | null;
    opponentStrengthMatches: number;
  } | null;
}

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function runGoalsAndResultBot(context: MatchAnalysisContext): ExpertBotResult<GoalsAndResultEvidence> {
  const home = context?.homeHistory?.teamProfile;
  const away = context?.awayHistory?.teamProfile;
  const ready = context?.status === "ready" && Boolean(home && away);
  const evidence: GoalsAndResultEvidence = {
    home: home ? {
      matches: home.overall.matches,
      goalsFor: numberOrNull(home.overall.goalsForPerMatch),
      goalsAgainst: numberOrNull(home.overall.goalsAgainstPerMatch),
      firstHalfGoalsFor: numberOrNull(home.overall.firstHalfGoalsForPerMatch),
      firstHalfGoalsAgainst: numberOrNull(home.overall.firstHalfGoalsAgainstPerMatch),
      secondHalfGoalsFor: numberOrNull(home.overall.secondHalfGoalsForPerMatch),
      secondHalfGoalsAgainst: numberOrNull(home.overall.secondHalfGoalsAgainstPerMatch),
      xgFor: numberOrNull(home.overall.xgForPerMatch),
      xgMatches: home.overall.xgMatches,
    } : null,
    away: away ? {
      matches: away.overall.matches,
      goalsFor: numberOrNull(away.overall.goalsForPerMatch),
      goalsAgainst: numberOrNull(away.overall.goalsAgainstPerMatch),
      firstHalfGoalsFor: numberOrNull(away.overall.firstHalfGoalsForPerMatch),
      firstHalfGoalsAgainst: numberOrNull(away.overall.firstHalfGoalsAgainstPerMatch),
      secondHalfGoalsFor: numberOrNull(away.overall.secondHalfGoalsForPerMatch),
      secondHalfGoalsAgainst: numberOrNull(away.overall.secondHalfGoalsAgainstPerMatch),
      xgFor: numberOrNull(away.overall.xgForPerMatch),
      xgMatches: away.overall.xgMatches,
    } : null,
    homeVenue: home?.home ? { matches: home.home.matches, goalsFor: numberOrNull(home.home.goalsForPerMatch), goalsAgainst: numberOrNull(home.home.goalsAgainstPerMatch) } : null,
    awayVenue: away?.away ? { matches: away.away.matches, goalsFor: numberOrNull(away.away.goalsForPerMatch), goalsAgainst: numberOrNull(away.away.goalsAgainstPerMatch) } : null,
    league: home?.leagueBaseline ? {
      goalsPerMatch: numberOrNull(home.leagueBaseline.goalsPerMatch),
      firstHalfGoalsPerMatch: numberOrNull(home.leagueBaseline.firstHalfGoalsPerMatch),
      secondHalfGoalsPerMatch: numberOrNull(home.leagueBaseline.secondHalfGoalsPerMatch),
      matches: home.leagueBaseline.matches,
    } : null,
  };
  return {
    bot: "goals_and_result",
    status: ready ? "ready" : home || away ? "partial" : "blocked",
    reason: ready ? "both_team_goal_profiles_loaded" : "both_team_goal_profiles_required",
    evidence,
  };
}

export function runMatchStatisticsBot(context: MatchAnalysisContext): ExpertBotResult<MatchStatisticsEvidence> {
  const stats = context?.mackolikStatistics;
  const accepted = stats?.accepted === true;
  const rows = accepted && Array.isArray(stats.statistics)
    ? stats.statistics
        .filter(row => row && typeof row.key === "string" && row.key.trim().length > 0 &&
          typeof row.value === "number" && Number.isFinite(row.value) && row.value >= 0 &&
          ["match", "first_half", "second_half"].includes(row.period))
        .map(row => ({ key: row.key.trim(), period: row.period, value: row.value }))
    : [];
  const unique = new Set(rows.map(row => row.period + "::" + row.key.toLocaleLowerCase("tr-TR")));
  const valid = accepted && rows.length > 0 && unique.size === rows.length &&
    typeof stats?.matchId === "string" &&
    stats.matchId.trim().length > 0;
  return {
    bot: "match_statistics",
    status: valid ? "ready" : "blocked",
    reason: valid ? "verified_selected_match_statistics_loaded" : "verified_selected_match_statistics_required",
    evidence: {
      matchId: valid ? stats!.matchId! : null,
      statistics: valid ? rows : [],
    },
  };
}

export function runTeamPerformanceBot(context: MatchAnalysisContext): ExpertBotResult<TeamPerformanceEvidence> {
  const home = context?.homeHistory?.teamProfile;
  const away = context?.awayHistory?.teamProfile;
  const homeVenue = home?.home;
  const awayVenue = away?.away;
  const ready = Boolean(homeVenue && awayVenue && homeVenue.matches >= 2 && awayVenue.matches >= 2);
  const evidence: TeamPerformanceEvidence = {
    homeVenue: homeVenue ? {
      matches: homeVenue.matches,
      goalsFor: numberOrNull(homeVenue.goalsForPerMatch),
      goalsAgainst: numberOrNull(homeVenue.goalsAgainstPerMatch),
      opponentStrength: numberOrNull(homeVenue.averageOpponentStrength),
      opponentStrengthMatches: homeVenue.opponentStrengthMatches,
    } : null,
    awayVenue: awayVenue ? {
      matches: awayVenue.matches,
      goalsFor: numberOrNull(awayVenue.goalsForPerMatch),
      goalsAgainst: numberOrNull(awayVenue.goalsAgainstPerMatch),
      opponentStrength: numberOrNull(awayVenue.averageOpponentStrength),
      opponentStrengthMatches: awayVenue.opponentStrengthMatches,
    } : null,
  };
  return {
    bot: "team_performance",
    status: ready ? "ready" : homeVenue || awayVenue ? "partial" : "blocked",
    reason: ready ? "home_and_away_venue_samples_loaded" : "minimum_home_and_away_samples_required",
    evidence,
  };
}

export interface Tahminsel2ExpertBotRun {
  fixtureId: string;
  goalsAndResult: ExpertBotResult<GoalsAndResultEvidence>;
  matchStatistics: ExpertBotResult<MatchStatisticsEvidence>;
  teamPerformance: ExpertBotResult<TeamPerformanceEvidence>;
  eligibleMarketOutcomes: MarketReadiness[];
  goalProbabilities: GoalProbabilityModel;
  marketPredictions: MarketPredictionResult;
  status: "ready" | "partial" | "blocked";
}

/**
 * Executes all specialist readers against one assembled fixture context.
 * Produces an initial independent-Poisson goal baseline from validated history.
 * Only verified market outcomes cross the readiness gate; unsupported market
 * semantics and missing source prices are withheld rather than guessed.
 */
export function runTahminsel2ExpertBots(
  context: MatchAnalysisContext,
  readiness: readonly MarketReadiness[],
): Tahminsel2ExpertBotRun {
  const goalsAndResult = runGoalsAndResultBot(context);
  const matchStatistics = runMatchStatisticsBot(context);
  const teamPerformance = runTeamPerformanceBot(context);
  const eligibleMarketOutcomes = selectPredictionEligibleOutcomes(readiness);
  const goalProbabilities = calculateGoalProbabilities(goalsAndResult.evidence);
  const marketPredictions = evaluateMarketPredictions(eligibleMarketOutcomes, goalProbabilities);
  const status = context?.status === "invalid_fixture" || context?.status === "insufficient_data"
    ? "blocked"
    : goalsAndResult.status === "blocked" || goalProbabilities.status === "blocked"
      ? "blocked"
      : goalsAndResult.status === "ready" && goalProbabilities.status === "ready" && marketPredictions.predictions.length > 0
        ? "ready" : "partial";
  return {
    fixtureId: typeof context?.fixture?.matchId === "string" ? context.fixture.matchId : "",
    goalsAndResult,
    matchStatistics,
    teamPerformance,
    eligibleMarketOutcomes,
    goalProbabilities,
    marketPredictions,
    status,
  };
}
