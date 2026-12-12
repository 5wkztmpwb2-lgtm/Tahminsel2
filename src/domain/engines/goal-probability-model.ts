import type { GoalsAndResultEvidence } from "./expert-bots.js";

export interface GoalProbabilityModel {
  status: "ready" | "partial" | "blocked";
  reason: string;
  expectedGoals: { home: number; away: number; total: number };
  fullTime: { goalRanges: Record<"0-1" | "2-3" | "4-5" | "6-plus", number>; teamGoals: { home: { over: Record<"0.5" | "1.5" | "2.5" | "3.5", number>; under: Record<"0.5" | "1.5" | "2.5" | "3.5", number>; cleanSheet: { yes: number; no: number } }; away: { over: Record<"0.5" | "1.5" | "2.5" | "3.5", number>; under: Record<"0.5" | "1.5" | "2.5" | "3.5", number>; cleanSheet: { yes: number; no: number } } }; homeWin: number; draw: number; awayWin: number; bttsYes: number; bttsNo: number; over: Record<"0.5" | "1.5" | "2.5" | "3.5", number>; under: Record<"0.5" | "1.5" | "2.5" | "3.5", number> };
  firstHalf: { teamGoals: { home: { over: Record<"0.5" | "1.5" | "2.5" | "3.5", number>; under: Record<"0.5" | "1.5" | "2.5" | "3.5", number>; cleanSheet: { yes: number; no: number } }; away: { over: Record<"0.5" | "1.5" | "2.5" | "3.5", number>; under: Record<"0.5" | "1.5" | "2.5" | "3.5", number>; cleanSheet: { yes: number; no: number } } }; expectedGoals: number; homeWin: number; draw: number; awayWin: number; bttsYes: number; bttsNo: number; over: Record<"0.5" | "1.5" | "2.5" | "3.5", number>; under: Record<"0.5" | "1.5" | "2.5" | "3.5", number> } | null;
  secondHalf: { teamGoals: { home: { over: Record<"0.5" | "1.5" | "2.5" | "3.5", number>; under: Record<"0.5" | "1.5" | "2.5" | "3.5", number>; cleanSheet: { yes: number; no: number } }; away: { over: Record<"0.5" | "1.5" | "2.5" | "3.5", number>; under: Record<"0.5" | "1.5" | "2.5" | "3.5", number>; cleanSheet: { yes: number; no: number } } }; expectedGoals: number; homeWin: number; draw: number; awayWin: number; bttsYes: number; bttsNo: number; over: Record<"0.5" | "1.5" | "2.5" | "3.5", number>; under: Record<"0.5" | "1.5" | "2.5" | "3.5", number> } | null;
  halfTimeFullTime: Record<"1-1" | "1-X" | "1-2" | "X-1" | "X-X" | "X-2" | "2-1" | "2-X" | "2-2", number> | null;
  bothHalvesBtts: Record<"yes-yes" | "yes-no" | "no-no" | "no-yes", number> | null;
  homeScoresBothHalves: { yes: number; no: number } | null;
  awayScoresBothHalves: { yes: number; no: number } | null;
  firstHalfScores: Record<"score-1-0" | "score-2-0" | "score-2-1" | "score-0-0" | "score-1-1" | "score-2-2" | "score-0-1" | "score-0-2" | "score-1-2" | "other", number> | null;
  firstHalfResultAndBtts: Record<"1-yes" | "1-no" | "X-yes" | "X-no" | "2-yes" | "2-no", number> | null;
  fullTimeResultAndBtts: Record<"1-yes" | "1-no" | "X-yes" | "X-no" | "2-yes" | "2-no", number> | null;
  fullTimeResultAndTotalGoals: Record<"1-under" | "X-under" | "2-under" | "1-over" | "X-over" | "2-over", Record<"0.5" | "1.5" | "2.5" | "3.5", number>> | null;
  fullTimeGoalsAndBtts: Record<"under-yes" | "over-yes" | "under-no" | "over-no", Record<"0.5" | "1.5" | "2.5" | "3.5", number>> | null;
  firstHalfResultAndTotalGoals: Record<"1-under" | "X-under" | "2-under" | "1-over" | "X-over" | "2-over", Record<"0.5" | "1.5" | "2.5" | "3.5", number>> | null;
  diagnostics: { homeSample: number; awaySample: number; method: "poisson_independent_goals"; maximumScoreEvaluated: number };
}
type GoalLine = "0.5" | "1.5" | "2.5" | "3.5";
const LINES: GoalLine[] = ["0.5", "1.5", "2.5", "3.5"];
const MAX_GOALS = 12;
const zeroLines = (): Record<GoalLine, number> => ({ "0.5": 0, "1.5": 0, "2.5": 0, "3.5": 0 });
const validRate = (v: number | null): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 8;
const round = (v: number): number => Math.round(Math.max(0, Math.min(1, v)) * 10000) / 10000;
function poisson(lambda: number): number[] {
  const p = [Math.exp(-lambda)];
  for (let k = 1; k <= MAX_GOALS; k++) p.push(p[k - 1]! * lambda / k);
  const total = p.reduce((a, b) => a + b, 0);
  return p.map(x => x / total);
}
function totalOver(home: number[], away: number[], line: GoalLine): number {
  let result = 0;
  for (let h = 0; h < home.length; h++) for (let a = 0; a < away.length; a++)
    if (h + a > Number(line)) result += home[h]! * away[a]!;
  return round(result);
}
function singleOver(lambda: number, line: GoalLine): number {
  return round(poisson(lambda).reduce((sum, p, goals) => sum + (goals > Number(line) ? p : 0), 0));
}
function invert(over: Record<GoalLine, number>): Record<GoalLine, number> {
  return Object.fromEntries(LINES.map(line => [line, round(1 - over[line])])) as Record<GoalLine, number>;
}
function blocked(reason: string, hs: number, as: number): GoalProbabilityModel {
  return {
    status: "blocked", reason, expectedGoals: { home: 0, away: 0, total: 0 },
    fullTime: { goalRanges: { "0-1":0,"2-3":0,"4-5":0,"6-plus":0 }, teamGoals: { home: { over: zeroLines(), under: zeroLines(), cleanSheet: { yes: 0, no: 0 } }, away: { over: zeroLines(), under: zeroLines(), cleanSheet: { yes: 0, no: 0 } } }, homeWin: 0, draw: 0, awayWin: 0, bttsYes: 0, bttsNo: 0, over: zeroLines(), under: zeroLines() },
    firstHalf: null, secondHalf: null, halfTimeFullTime: null, bothHalvesBtts: null, homeScoresBothHalves: null, awayScoresBothHalves: null, firstHalfResultAndTotalGoals: null, firstHalfResultAndBtts: null, fullTimeResultAndBtts: null, fullTimeResultAndTotalGoals: null, fullTimeGoalsAndBtts: null, firstHalfScores: null,
    diagnostics: { homeSample: hs, awaySample: as, method: "poisson_independent_goals", maximumScoreEvaluated: MAX_GOALS },
  };
}

/** Baseline independent-Poisson probabilities; not yet calibrated into betting edges. */
export function calculateGoalProbabilities(evidence: GoalsAndResultEvidence): GoalProbabilityModel {
  const home = evidence?.home, away = evidence?.away;
  const hs = home?.matches ?? 0, as = away?.matches ?? 0;
  if (!home || !away || hs < 3 || as < 3) return blocked("minimum_three_match_team_samples_required", hs, as);
  if (![home.goalsFor, home.goalsAgainst, away.goalsFor, away.goalsAgainst].every(validRate))
    return blocked("complete_finite_goal_rates_required", hs, as);
  const homeAttackRate = home.xgMatches !== undefined && home.xgMatches >= hs && validRate(home.xgFor) ? (home.goalsFor! + home.xgFor!) / 2 : home.goalsFor!;
  const awayAttackRate = away.xgMatches !== undefined && away.xgMatches >= as && validRate(away.xgFor) ? (away.goalsFor! + away.xgFor!) / 2 : away.goalsFor!;
  const rawHomeRate = (homeAttackRate! + away.goalsAgainst!) / 2;
  const rawAwayRate = (awayAttackRate! + home.goalsAgainst!) / 2;
  const leaguePriorAvailable = Boolean(evidence.league && evidence.league.matches > 0 && validRate(evidence.league.goalsPerMatch));
  const leaguePriorMatches = leaguePriorAvailable ? Math.min(3, evidence.league!.matches) : 0;
  const leagueTeamGoalRate = leaguePriorAvailable ? evidence.league!.goalsPerMatch! / 2 : 0;
  const shrinkToLeague = (rate: number, sample: number) => leaguePriorMatches > 0
    ? (rate * sample + leagueTeamGoalRate * leaguePriorMatches) / (sample + leaguePriorMatches)
    : rate;
  const overallHomeRate = shrinkToLeague(rawHomeRate, hs);
  const overallAwayRate = shrinkToLeague(rawAwayRate, as);
  const homeVenue = evidence.homeVenue;
  const awayVenue = evidence.awayVenue;
  const homeVenueReady = Boolean(homeVenue && homeVenue.matches >= 2 && validRate(homeVenue.goalsFor) && validRate(awayVenue?.goalsAgainst ?? null));
  const awayVenueReady = Boolean(awayVenue && awayVenue.matches >= 2 && validRate(awayVenue.goalsFor) && validRate(homeVenue?.goalsAgainst ?? null));
  const lh = homeVenueReady ? (overallHomeRate + (homeVenue!.goalsFor! + awayVenue!.goalsAgainst!) / 2) / 2 : overallHomeRate;
  const la = awayVenueReady ? (overallAwayRate + (awayVenue!.goalsFor! + homeVenue!.goalsAgainst!) / 2) / 2 : overallAwayRate;
  if (![lh, la].every(v => Number.isFinite(v) && v > 0 && v <= 6))
    return blocked("expected_goal_rate_out_of_model_bounds", hs, as);
  const hd = poisson(lh), ad = poisson(la);
  let hw = 0, dr = 0, aw = 0, btts = 0;
  const fullTimeResultBtts = { "1-yes":0,"1-no":0,"X-yes":0,"X-no":0,"2-yes":0,"2-no":0 } as NonNullable<GoalProbabilityModel["fullTimeResultAndBtts"]>;
  const fullTimeResultGoals = { "1-under":zeroLines(),"X-under":zeroLines(),"2-under":zeroLines(),"1-over":zeroLines(),"X-over":zeroLines(),"2-over":zeroLines() } as NonNullable<GoalProbabilityModel["fullTimeResultAndTotalGoals"]>;
  const fullTimeGoalsBtts = { "under-yes":zeroLines(),"over-yes":zeroLines(),"under-no":zeroLines(),"over-no":zeroLines() } as NonNullable<GoalProbabilityModel["fullTimeGoalsAndBtts"]>;
  const goalRanges = { "0-1":0,"2-3":0,"4-5":0,"6-plus":0 };
  for (let h = 0; h < hd.length; h++) for (let a = 0; a < ad.length; a++) {
    const p = hd[h]! * ad[a]!;
    if (h > a) hw += p; else if (h === a) dr += p; else aw += p;
    if (h > 0 && a > 0) btts += p;
    const resultKey = h > a ? "1" : h === a ? "X" : "2";
    const bttsKey = h > 0 && a > 0 ? "yes" : "no";
    fullTimeResultBtts[(resultKey + "-" + bttsKey) as keyof typeof fullTimeResultBtts] += p;
    for (const line of LINES) {
      const side = h + a > Number(line) ? "over" : "under";
      fullTimeResultGoals[(resultKey + "-" + side) as keyof typeof fullTimeResultGoals][line] += p;
    }
    for (const line of LINES) {
      const totalSide = h + a > Number(line) ? "over" : "under";
      fullTimeGoalsBtts[(totalSide + "-" + bttsKey) as keyof typeof fullTimeGoalsBtts][line] += p;
    }
    const totalGoals=h+a; const bucket=totalGoals<=1?"0-1":totalGoals<=3?"2-3":totalGoals<=5?"4-5":"6-plus"; goalRanges[bucket]+=p;
  }
  const teamGoalResult = (scoringLambda: number, concedingLambda: number) => { const over = Object.fromEntries(LINES.map(line => [line, singleOver(scoringLambda, line)])) as Record<GoalLine, number>; const yes = round(Math.exp(-concedingLambda)); return { over, under: invert(over), cleanSheet: { yes, no: round(1-yes) } }; };
  const fullHomeTeamGoals = teamGoalResult(lh, la);
  const fullAwayTeamGoals = teamGoalResult(la, lh);
  const fullOver = Object.fromEntries(LINES.map(line => [line, totalOver(hd, ad, line)])) as Record<GoalLine, number>;
  // Each side's half-goal expectation blends its own scoring with the opponent's
  // conceded rate for that half; attack-only sums ignore defensive strength.
  const firstValues = [home.firstHalfGoalsFor, home.firstHalfGoalsAgainst, away.firstHalfGoalsFor, away.firstHalfGoalsAgainst];
  const secondValues = [home.secondHalfGoalsFor, home.secondHalfGoalsAgainst, away.secondHalfGoalsFor, away.secondHalfGoalsAgainst];
  const firstHomeLambda = firstValues.every(validRate) ? (home.firstHalfGoalsFor! + away.firstHalfGoalsAgainst!) / 2 : null;
  const firstAwayLambda = firstValues.every(validRate) ? (away.firstHalfGoalsFor! + home.firstHalfGoalsAgainst!) / 2 : null;
  const secondHomeLambda = secondValues.every(validRate) ? (home.secondHalfGoalsFor! + away.secondHalfGoalsAgainst!) / 2 : null;
  const secondAwayLambda = secondValues.every(validRate) ? (away.secondHalfGoalsFor! + home.secondHalfGoalsAgainst!) / 2 : null;
  const firstLambda = firstHomeLambda !== null && firstAwayLambda !== null ? firstHomeLambda + firstAwayLambda : null;
  const secondLambda = secondHomeLambda !== null && secondAwayLambda !== null ? secondHomeLambda + secondAwayLambda : null;
  const firstValid = firstLambda !== null && firstLambda <= 6;
  const secondValid = secondLambda !== null && secondLambda <= 6;
  const halfResult = (lambda: number, homeLambda: number, awayLambda: number) => {
    const homeDist = poisson(homeLambda), awayDist = poisson(awayLambda);
    let homeWin = 0, draw = 0, awayWin = 0, bttsYes = 0;
    for (let h = 0; h < homeDist.length; h++) for (let a = 0; a < awayDist.length; a++) {
      const p = homeDist[h]! * awayDist[a]!;
      if (h > a) homeWin += p; else if (h === a) draw += p; else awayWin += p;
      if (h > 0 && a > 0) bttsYes += p;
    }
    const over = Object.fromEntries(LINES.map(line => [line, singleOver(lambda, line)])) as Record<GoalLine, number>;
    const homeTeamGoals = teamGoalResult(homeLambda, awayLambda); const awayTeamGoals = teamGoalResult(awayLambda, homeLambda);
    return { teamGoals: { home: homeTeamGoals, away: awayTeamGoals }, expectedGoals: Math.round(lambda * 100) / 100, homeWin: round(homeWin), draw: round(draw), awayWin: round(awayWin), bttsYes: round(bttsYes), bttsNo: round(1 - bttsYes), over, under: invert(over) };
  };
  const halvesReady = firstValid && secondValid;
  const firstHome = firstHomeLambda;
  const firstAway = firstAwayLambda;
  const secondHome = secondHomeLambda;
  const secondAway = secondAwayLambda;
  let halfTimeFullTime: GoalProbabilityModel["halfTimeFullTime"] = null;
  let bothHalvesBtts: GoalProbabilityModel["bothHalvesBtts"] = null;
  let homeScoresBothHalves: GoalProbabilityModel["homeScoresBothHalves"] = null;
  let awayScoresBothHalves: GoalProbabilityModel["awayScoresBothHalves"] = null;
  let firstHalfResultAndTotalGoals: GoalProbabilityModel["firstHalfResultAndTotalGoals"] = null;
  let firstHalfResultAndBtts: GoalProbabilityModel["firstHalfResultAndBtts"] = null;
  let firstHalfScores: GoalProbabilityModel["firstHalfScores"] = null;
  // First-half-only markets must not depend on second-half evidence being present.
  if (firstHome !== null && firstAway !== null && firstValid) {
    const fhOnly = poisson(firstHome), faOnly = poisson(firstAway);
    const scores = { "score-1-0":0,"score-2-0":0,"score-2-1":0,"score-0-0":0,"score-1-1":0,"score-2-2":0,"score-0-1":0,"score-0-2":0,"score-1-2":0,"other":0 } as NonNullable<GoalProbabilityModel["firstHalfScores"]>;
    const resultBtts = { "1-yes":0,"1-no":0,"X-yes":0,"X-no":0,"2-yes":0,"2-no":0 } as NonNullable<GoalProbabilityModel["firstHalfResultAndBtts"]>;
    const combo = { "1-under":zeroLines(),"X-under":zeroLines(),"2-under":zeroLines(),"1-over":zeroLines(),"X-over":zeroLines(),"2-over":zeroLines() } as NonNullable<GoalProbabilityModel["firstHalfResultAndTotalGoals"]>;
    for (let h=0;h<fhOnly.length;h++) for (let a=0;a<faOnly.length;a++) {
      const p=fhOnly[h]!*faOnly[a]!;
      const score=`score-${h}-${a}`;
      if (score in scores && score !== "other") scores[score as keyof typeof scores] += p; else scores.other += p;
      const result=h>a?"1":h===a?"X":"2";
      const btts=h>0&&a>0?"yes":"no";
      resultBtts[(result+"-"+btts) as keyof typeof resultBtts] += p;
      for (const line of LINES) {
        const side=h+a>Number(line)?"over":"under";
        combo[(result+"-"+side) as keyof typeof combo][line] += p;
      }
    }
    firstHalfScores=Object.fromEntries(Object.entries(scores).map(([k,v])=>[k,round(v)])) as typeof scores;
    firstHalfResultAndBtts=Object.fromEntries(Object.entries(resultBtts).map(([k,v])=>[k,round(v)])) as typeof resultBtts;
    firstHalfResultAndTotalGoals=Object.fromEntries(Object.entries(combo).map(([k,v])=>[k,Object.fromEntries(LINES.map(line=>[line,round(v[line])]))])) as typeof combo;
  }
  if (firstHome !== null && firstAway !== null && secondHome !== null && secondAway !== null && firstValid && secondValid) {
    const fh = poisson(firstHome), fa = poisson(firstAway), sh = poisson(secondHome), sa = poisson(secondAway);
    const htft = { "1-1":0,"1-X":0,"1-2":0,"X-1":0,"X-X":0,"X-2":0,"2-1":0,"2-X":0,"2-2":0 } as NonNullable<GoalProbabilityModel["halfTimeFullTime"]>;
    const both = { "yes-yes":0,"yes-no":0,"no-no":0,"no-yes":0 } as NonNullable<GoalProbabilityModel["bothHalvesBtts"]>;
    for (let h1=0; h1<fh.length; h1++) for (let a1=0; a1<fa.length; a1++) for (let h2=0; h2<sh.length; h2++) for (let a2=0; a2<sa.length; a2++) {
      const p=fh[h1]!*fa[a1]!*sh[h2]!*sa[a2]!;
      const ht=h1>a1?"1":h1===a1?"X":"2";
      const ft=h1+h2>a1+a2?"1":h1+h2===a1+a2?"X":"2";
      htft[(ht+"-"+ft) as keyof typeof htft] += p;
      const first=h1>0&&a1>0, second=h2>0&&a2>0;
      both[(first?(second?"yes-yes":"yes-no"):(second?"no-yes":"no-no")) as keyof typeof both] += p;
    }
    halfTimeFullTime = Object.fromEntries(Object.entries(htft).map(([k,v])=>[k,round(v)])) as typeof htft;
    bothHalvesBtts = Object.fromEntries(Object.entries(both).map(([k,v])=>[k,round(v)])) as typeof both;
    homeScoresBothHalves = { yes: round((1-fh[0]!)*(1-sh[0]!)), no: round(1-(1-fh[0]!)*(1-sh[0]!)) };
    awayScoresBothHalves = { yes: round((1-fa[0]!)*(1-sa[0]!)), no: round(1-(1-fa[0]!)*(1-sa[0]!)) };
  }
  return {
    status: halvesReady ? "ready" : "partial",
    reason: halvesReady ? "independent_poisson_baseline_calculated" : "full_time_only_half_goal_evidence_missing",
    expectedGoals: { home: Math.round(lh * 100) / 100, away: Math.round(la * 100) / 100, total: Math.round((lh + la) * 100) / 100 },
    fullTime: { teamGoals: { home: fullHomeTeamGoals, away: fullAwayTeamGoals }, goalRanges: Object.fromEntries(Object.entries(goalRanges).map(([k,v])=>[k,round(v)])) as typeof goalRanges, homeWin: round(hw), draw: round(dr), awayWin: round(aw), bttsYes: round(btts), bttsNo: round(1 - btts), over: fullOver, under: invert(fullOver) },
    fullTimeResultAndBtts: Object.fromEntries(Object.entries(fullTimeResultBtts).map(([k,v]) => [k, round(v)])) as typeof fullTimeResultBtts,
    fullTimeResultAndTotalGoals: Object.fromEntries(Object.entries(fullTimeResultGoals).map(([k,v]) => [k, Object.fromEntries(LINES.map(line => [line, round(v[line])]))])) as typeof fullTimeResultGoals,
    fullTimeGoalsAndBtts: Object.fromEntries(Object.entries(fullTimeGoalsBtts).map(([k,v]) => [k, Object.fromEntries(LINES.map(line => [line, round(v[line])]))])) as typeof fullTimeGoalsBtts,
    firstHalf: firstValid ? halfResult(firstLambda!, firstHome!, firstAway!) : null,
    secondHalf: secondValid ? halfResult(secondLambda!, secondHome!, secondAway!) : null,
    halfTimeFullTime, bothHalvesBtts, homeScoresBothHalves, awayScoresBothHalves, firstHalfResultAndTotalGoals, firstHalfResultAndBtts, firstHalfScores,
    diagnostics: { homeSample: hs, awaySample: as, method: "poisson_independent_goals", maximumScoreEvaluated: MAX_GOALS },
  };
}
