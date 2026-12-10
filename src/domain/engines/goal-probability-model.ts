import type { GoalsAndResultEvidence } from "./expert-bots.js";

export interface GoalProbabilityModel {
  status: "ready" | "blocked";
  reason: string;
  expectedGoals: { home: number; away: number; total: number };
  fullTime: { homeWin: number; draw: number; awayWin: number; bttsYes: number; bttsNo: number; over: Record<"0.5" | "1.5" | "2.5" | "3.5", number>; under: Record<"0.5" | "1.5" | "2.5" | "3.5", number> };
  firstHalf: { expectedGoals: number; over: Record<"0.5" | "1.5" | "2.5" | "3.5", number>; under: Record<"0.5" | "1.5" | "2.5" | "3.5", number> };
  secondHalf: { expectedGoals: number; over: Record<"0.5" | "1.5" | "2.5" | "3.5", number>; under: Record<"0.5" | "1.5" | "2.5" | "3.5", number> };
  diagnostics: { homeSample: number; awaySample: number; method: "poisson_independent_goals"; maximumScoreEvaluated: number };
}

type GoalLine = "0.5" | "1.5" | "2.5" | "3.5";
const GOAL_LINES: GoalLine[] = ["0.5", "1.5", "2.5", "3.5"];
const MAX_GOALS = 12;

function validRate(value: number | null): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 8;
}
function poisson(lambda: number): number[] {
  const probabilities = [Math.exp(-lambda)];
  for (let goals = 1; goals <= MAX_GOALS; goals++) probabilities.push(probabilities[goals - 1]! * lambda / goals);
  const sum = probabilities.reduce((total, value) => total + value, 0);
  return probabilities.map(value => value / sum);
}
function roundProbability(value: number): number { return Math.round(Math.max(0, Math.min(1, value)) * 10000) / 10000; }
function overProbability(home: number[], away: number[], line: GoalLine): number {
  const threshold = Number(line);
  let probability = 0;
  for (let h = 0; h < home.length; h++) for (let a = 0; a < away.length; a++) if (h + a > threshold) probability += home[h]! * away[a]!;
  return roundProbability(probability);
}
function halfOverProbability(lambda: number, line: GoalLine): number {
  const distribution = poisson(lambda);
  return roundProbability(distribution.reduce((sum, probability, goals) => sum + (goals > Number(line) ? probability : 0), 0));
}
function blocked(reason: string, homeSample = 0, awaySample = 0): GoalProbabilityModel {
  return { status: "blocked", reason, expectedGoals: { home: 0, away: 0, total: 0 },
    fullTime: { homeWin: 0, draw: 0, awayWin: 0, bttsYes: 0, bttsNo: 0, over: { "0.5": 0, "1.5": 0, "2.5": 0, "3.5": 0 }, under: { "0.5": 0, "1.5": 0, "2.5": 0, "3.5": 0 } },
    firstHalf: { expectedGoals: 0, over: { "0.5": 0, "1.5": 0, "2.5": 0, "3.5": 0 }, under: { "0.5": 0, "1.5": 0, "2.5": 0, "3.5": 0 } },
    secondHalf: { expectedGoals: 0, over: { "0.5": 0, "1.5": 0, "2.5": 0, "3.5": 0 }, under: { "0.5": 0, "1.5": 0, "2.5": 0, "3.5": 0 } },
    diagnostics: { homeSample, awaySample, method: "poisson_independent_goals", maximumScoreEvaluated: MAX_GOALS } };
}

/** Evidence-backed independent-Poisson baseline. These are model probabilities, not calibrated betting edges. */
export function calculateGoalProbabilities(evidence: GoalsAndResultEvidence): GoalProbabilityModel {
  const home = evidence?.home;
  const away = evidence?.away;
  const homeSample = home?.matches ?? 0;
  const awaySample = away?.matches ?? 0;
  if (!home || !away || homeSample < 3 || awaySample < 3) return blocked("minimum_three_match_team_samples_required", homeSample, awaySample);
  if (![home.goalsFor, home.goalsAgainst, away.goalsFor, away.goalsAgainst].every(validRate)) return blocked("complete_finite_goal_rates_required", homeSample, awaySample);
  const lambdaHome = (home.goalsFor + away.goalsAgainst) / 2;
  const lambdaAway = (away.goalsFor + home.goalsAgainst) / 2;
  if (![lambdaHome, lambdaAway].every(value => Number.isFinite(value) && value > 0 && value <= 6)) return blocked("expected_goal_rate_out_of_model_bounds", homeSample, awaySample);
  const homeDist = poisson(lambdaHome);
  const awayDist = poisson(lambdaAway);
  let homeWin = 0, draw = 0, awayWin = 0, bttsYes = 0;
  for (let h = 0; h < homeDist.length; h++) for (let a = 0; a < awayDist.length; a++) {
    const p = homeDist[h]! * awayDist[a]!;
    if (h > a) homeWin += p; else if (h === a) draw += p; else awayWin += p;
    if (h > 0 && a > 0) bttsYes += p;
  }
  const fullOver = Object.fromEntries(GOAL_LINES.map(line => [line, overProbability(homeDist, awayDist, line)])) as Record<GoalLine, number>;
  const firstHome = home.firstHalfGoalsFor, firstAway = away.firstHalfGoalsFor;
  const secondHome = home.secondHalfGoalsFor, secondAway = away.secondHalfGoalsFor;
  if (![firstHome, firstAway, secondHome, secondAway].every(validRate)) return blocked("complete_first_and_second_half_goal_rates_required", homeSample, awaySample);
  const firstLambda = firstHome + firstAway;
  const secondLambda = secondHome + secondAway;
  if (![firstLambda, secondLambda].every(value => Number.isFinite(value) && value >= 0 && value <= 6)) return blocked("half_expected_goal_rate_out_of_model_bounds", homeSample, awaySample);
  const firstOver = Object.fromEntries(GOAL_LINES.map(line => [line, halfOverProbability(firstLambda, line)])) as Record<GoalLine, number>;
  const secondOver = Object.fromEntries(GOAL_LINES.map(line => [line, halfOverProbability(secondLambda, line)])) as Record<GoalLine, number>;
  const invert = (over: Record<GoalLine, number>) => Object.fromEntries(GOAL_LINES.map(line => [line, roundProbability(1 - over[line])])) as Record<GoalLine, number>;
  return { status: "ready", reason: "independent_poisson_baseline_calculated",
    expectedGoals: { home: Math.round(lambdaHome * 100) / 100, away: Math.round(lambdaAway * 100) / 100, total: Math.round((lambdaHome + lambdaAway) * 100) / 100 },
    fullTime: { homeWin: roundProbability(homeWin), draw: roundProbability(draw), awayWin: roundProbability(awayWin), bttsYes: roundProbability(bttsYes), bttsNo: roundProbability(1 - bttsYes), over: fullOver, under: invert(fullOver) },
    firstHalf: { expectedGoals: Math.round(firstLambda * 100) / 100, over: firstOver, under: invert(firstOver) },
    secondHalf: { expectedGoals: Math.round(secondLambda * 100) / 100, over: secondOver, under: invert(secondOver) },
    diagnostics: { homeSample, awaySample, method: "poisson_independent_goals", maximumScoreEvaluated: MAX_GOALS } };
}
