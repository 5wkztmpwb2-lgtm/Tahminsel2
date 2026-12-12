import { describe, expect, it } from "vitest";
import { calculateGoalProbabilities } from "../src/domain/engines/goal-probability-model.js";
import type { GoalsAndResultEvidence } from "../src/domain/engines/expert-bots.js";

const evidence: GoalsAndResultEvidence = {
  home: { matches: 8, goalsFor: 1.75, goalsAgainst: 0.875, firstHalfGoalsFor: 0.75, firstHalfGoalsAgainst: 0.25, secondHalfGoalsFor: 1, secondHalfGoalsAgainst: 0.625, xgFor: 1.6 },
  away: { matches: 8, goalsFor: 1.125, goalsAgainst: 1.5, firstHalfGoalsFor: 0.375, firstHalfGoalsAgainst: 0.625, secondHalfGoalsFor: 0.75, secondHalfGoalsAgainst: 0.875, xgFor: 1.1 },
  league: { goalsPerMatch: 2.7, firstHalfGoalsPerMatch: 1.1, secondHalfGoalsPerMatch: 1.6, matches: 100 },
};

describe("independent Poisson goal probability model", () => {
  it("calculates coherent full-time and half-time probabilities", () => {
    const result = calculateGoalProbabilities(evidence);
    expect(result.status).toBe("ready");
    expect(result.expectedGoals.total).toBeCloseTo(result.expectedGoals.home + result.expectedGoals.away, 2);
    expect(result.fullTime.homeWin + result.fullTime.draw + result.fullTime.awayWin).toBeCloseTo(1, 3);
    expect(result.fullTime.bttsYes + result.fullTime.bttsNo).toBe(1);
    expect(result.fullTime.teamGoals.home.cleanSheet.yes + result.fullTime.teamGoals.home.cleanSheet.no).toBe(1);
    expect(result.fullTime.teamGoals.away.over["0.5"]).toBeGreaterThan(0);
    expect(Object.values(result.fullTime.goalRanges).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 3);
    expect(result.fullTime.goalRanges["6-plus"]).toBeGreaterThan(0);
    expect(result.fullTime.over["2.5"] + result.fullTime.under["2.5"]).toBe(1);
    expect(result.firstHalf?.over["0.5"]).toBeGreaterThan(0);
    expect(result.secondHalf?.under["1.5"]).toBeGreaterThan(0);
  });

  it("keeps full-time estimates but withholds half markets when half data is missing", () => {
    const incomplete = {
      ...evidence,
      home: { ...evidence.home!, firstHalfGoalsFor: null, firstHalfGoalsAgainst: null, secondHalfGoalsFor: null, secondHalfGoalsAgainst: null },
      away: { ...evidence.away!, firstHalfGoalsFor: null, secondHalfGoalsFor: null },
    };
    const result = calculateGoalProbabilities(incomplete);
    expect(result.status).toBe("partial");
    expect(result.fullTime.homeWin).toBeGreaterThan(0);
    expect(result.firstHalf).toBeNull();
    expect(result.secondHalf).toBeNull();
  });

  it("blends home and away venue samples into expected goals when both have at least two matches", () => {
    const venueEvidence = {
      ...evidence,
      homeVenue: { matches: 4, goalsFor: 2.5, goalsAgainst: 0.5 },
      awayVenue: { matches: 4, goalsFor: 0.5, goalsAgainst: 2 },
    };
    const withVenue = calculateGoalProbabilities(venueEvidence);
    const withoutVenue = calculateGoalProbabilities(evidence);
    expect(withVenue.expectedGoals.home).not.toBe(withoutVenue.expectedGoals.home);
    expect(withVenue.expectedGoals.away).not.toBe(withoutVenue.expectedGoals.away);
  });

  it("shrinks team goal rates toward a bounded league scoring prior", () => {
    const withoutLeague = calculateGoalProbabilities({ ...evidence, league: null });
    const withLowScoringLeague = calculateGoalProbabilities({
      ...evidence,
      league: { goalsPerMatch: 1.2, firstHalfGoalsPerMatch: 0.5, secondHalfGoalsPerMatch: 0.7, matches: 80 },
    });
    expect(withLowScoringLeague.expectedGoals.home).toBeLessThan(withoutLeague.expectedGoals.home);
    expect(withLowScoringLeague.expectedGoals.away).toBeLessThan(withoutLeague.expectedGoals.away);
  });

  it("uses xG only when it covers every match in both team samples", () => {
    const complete = calculateGoalProbabilities({
      ...evidence,
      home: { ...evidence.home!, xgMatches: 8, xgFor: 2.4 },
      away: { ...evidence.away!, xgMatches: 8, xgFor: 0.6 },
    });
    const partial = calculateGoalProbabilities({
      ...evidence,
      home: { ...evidence.home!, xgMatches: 2, xgFor: 2.4 },
      away: { ...evidence.away!, xgMatches: 8, xgFor: 0.6 },
    });
    const noXg = calculateGoalProbabilities(evidence);
    expect(complete.expectedGoals.home).not.toBe(noXg.expectedGoals.home);
    expect(partial.expectedGoals.home).toBe(noXg.expectedGoals.home);
  });

  it("produces coherent half results, both-halves BTTS and HTFT joint probabilities", () => {
    const result = calculateGoalProbabilities(evidence);
    expect(result.firstHalf).not.toBeNull();
    expect(result.secondHalf).not.toBeNull();
    expect(result.halfTimeFullTime).not.toBeNull();
    expect(result.bothHalvesBtts).not.toBeNull();
    expect(result.firstHalfScores).not.toBeNull();
    expect(Object.values(result.firstHalfScores ?? {}).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 3);
    expect(Object.values(result.halfTimeFullTime ?? {}).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 3);
    expect(Object.values(result.bothHalvesBtts ?? {}).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 3);
    expect((result.firstHalf?.homeWin ?? 0) + (result.firstHalf?.draw ?? 0) + (result.firstHalf?.awayWin ?? 0)).toBeCloseTo(1, 3);
  });

  it("keeps first-half markets available when second-half history is missing", () => {
    const result = calculateGoalProbabilities({
      ...evidence,
      home: { ...evidence.home!, secondHalfGoalsFor: null },
      away: { ...evidence.away!, secondHalfGoalsFor: null },
    });
    expect(result.firstHalf).not.toBeNull();
    expect(result.firstHalfScores).not.toBeNull();
    expect(result.firstHalfResultAndBtts).not.toBeNull();
    expect(result.firstHalfResultAndTotalGoals).not.toBeNull();
    expect(result.secondHalf).toBeNull();
    expect(result.halfTimeFullTime).toBeNull();
  });

  it("keeps every joint full-time market distribution exhaustive on European lines", () => {
    const result = calculateGoalProbabilities(evidence);
    expect(Object.values(result.fullTimeResultAndBtts ?? {}).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 3);
    for (const line of ["0.5", "1.5", "2.5", "3.5"] as const) {
      expect(Object.values(result.fullTimeResultAndTotalGoals ?? {}).reduce((sum, row) => sum + row[line], 0)).toBeCloseTo(1, 3);
      expect(Object.values(result.fullTimeGoalsAndBtts ?? {}).reduce((sum, row) => sum + row[line], 0)).toBeCloseTo(1, 3);
    }
    expect(result.firstHalfResultAndBtts).not.toBeNull();
    expect(Object.values(result.firstHalfResultAndBtts ?? {}).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 3);
    for (const line of ["0.5", "1.5", "2.5", "3.5"] as const) {
      expect(Object.values(result.firstHalfResultAndTotalGoals ?? {}).reduce((sum, row) => sum + row[line], 0)).toBeCloseTo(1, 3);
    }
  });

  it("blocks small samples rather than producing a prediction", () => {
    const small = { ...evidence, home: { ...evidence.home!, matches: 2 } };
    expect(calculateGoalProbabilities(small).status).toBe("blocked");
  });
});
