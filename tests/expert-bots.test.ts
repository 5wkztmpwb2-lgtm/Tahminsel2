import { describe, expect, it } from "vitest";
import {
  runGoalsAndResultBot,
  runMatchStatisticsBot,
  runTeamPerformanceBot,
  runTahminsel2ExpertBots,
} from "../src/domain/engines/expert-bots.js";
import type { MatchAnalysisContext } from "../src/domain/analysis/match-analysis-context.js";

const context = {
  status: "ready",
  reason: "fixture_ready",
  fixture: {
    matchId: "nesine-100",
    competition: "Test League",
    kickoff: "2099-01-01T18:00:00Z",
    homeTeam: "Home",
    awayTeam: "Away",
  },
  homeHistory: {
    status: "ready",
    reason: "history",
    teamProfile: {
      team: "Home", competition: "Test League", evidenceMatchIds: ["h1", "h2", "h3"],
      overall: {
        matches: 3, goalsForPerMatch: 1.7, goalsAgainstPerMatch: 0.7,
        firstHalfGoalsForPerMatch: 0.7, firstHalfGoalsAgainstPerMatch: 0.4, secondHalfGoalsForPerMatch: 1, secondHalfGoalsAgainstPerMatch: 0.3,
        firstHalfMatches: 3, secondHalfMatches: 3, xgForPerMatch: 1.5,
        xgMatches: 3, averageOpponentStrength: 62, opponentStrengthMatches: 3,
      },
      home: {
        matches: 2, goalsForPerMatch: 2, goalsAgainstPerMatch: 0.5,
        firstHalfGoalsForPerMatch: 1, firstHalfGoalsAgainstPerMatch: 0.5, secondHalfGoalsForPerMatch: 1, secondHalfGoalsAgainstPerMatch: 0.2,
        firstHalfMatches: 2, secondHalfMatches: 2, xgForPerMatch: 1.8,
        xgMatches: 2, averageOpponentStrength: 65, opponentStrengthMatches: 2,
      },
      away: {
        matches: 1, goalsForPerMatch: 1, goalsAgainstPerMatch: 1,
        firstHalfGoalsForPerMatch: 0, firstHalfGoalsAgainstPerMatch: 1, secondHalfGoalsForPerMatch: 1, secondHalfGoalsAgainstPerMatch: 0,
        firstHalfMatches: 1, secondHalfMatches: 1, xgForPerMatch: 1,
        xgMatches: 1, averageOpponentStrength: 55, opponentStrengthMatches: 1,
      },
      leagueBaseline: {
        competition: "Test League", matches: 20, goalsPerMatch: 2.6,
        firstHalfGoalsPerMatch: 1.1, firstHalfMatches: 20,
        secondHalfGoalsPerMatch: 1.5, secondHalfMatches: 20,
      },
    },
  },
  awayHistory: {
    status: "ready",
    reason: "history",
    teamProfile: {
      team: "Away", competition: "Test League", evidenceMatchIds: ["a1", "a2", "a3"],
      overall: {
        matches: 3, goalsForPerMatch: 1, goalsAgainstPerMatch: 1.3,
        firstHalfGoalsForPerMatch: 0.3, firstHalfGoalsAgainstPerMatch: 0.6, secondHalfGoalsForPerMatch: 0.7, secondHalfGoalsAgainstPerMatch: 0.7,
        firstHalfMatches: 3, secondHalfMatches: 3, xgForPerMatch: 0.9,
        xgMatches: 3, averageOpponentStrength: 58, opponentStrengthMatches: 3,
      },
      home: {
        matches: 1, goalsForPerMatch: 2, goalsAgainstPerMatch: 1,
        firstHalfGoalsForPerMatch: 1, firstHalfGoalsAgainstPerMatch: 0.5, secondHalfGoalsForPerMatch: 1, secondHalfGoalsAgainstPerMatch: 0.2,
        firstHalfMatches: 1, secondHalfMatches: 1, xgForPerMatch: 1.2,
        xgMatches: 1, averageOpponentStrength: 60, opponentStrengthMatches: 1,
      },
      away: {
        matches: 2, goalsForPerMatch: 0.5, goalsAgainstPerMatch: 1.5,
        firstHalfGoalsForPerMatch: 0.5, firstHalfGoalsAgainstPerMatch: 0.8, secondHalfGoalsForPerMatch: 0, secondHalfGoalsAgainstPerMatch: 1,
        firstHalfMatches: 2, secondHalfMatches: 2, xgForPerMatch: 0.7,
        xgMatches: 2, averageOpponentStrength: 57, opponentStrengthMatches: 2,
      },
      leagueBaseline: {
        competition: "Test League", matches: 20, goalsPerMatch: 2.6,
        firstHalfGoalsPerMatch: 1.1, firstHalfMatches: 20,
        secondHalfGoalsPerMatch: 1.5, secondHalfMatches: 20,
      },
    },
  },
  evidence: {
    fullTimeGoals: true, firstHalfGoals: true, secondHalfGoals: true,
    expectedGoals: true, mackolikMatchStatistics: true,
  },
  mackolikStatistics: {
    accepted: true, reason: "statistics_accepted", matchId: "mackolik-900",
    statistics: [
      { key: "shots", value: 12, period: "match" },
      { key: "shots_on_target", value: 5, period: "match" },
      { key: "corners", value: 6, period: "match" },
    ],
  },
} as unknown as MatchAnalysisContext;

describe("Tahminsel2 expert bots", () => {
  it("reads the two team goal profiles and league baselines", () => {
    const result = runGoalsAndResultBot(context);
    expect(result.status).toBe("ready");
    expect(result.evidence.home?.goalsFor).toBe(1.7);
    expect(result.evidence.away?.goalsAgainst).toBe(1.3);
    expect(result.evidence.league?.goalsPerMatch).toBe(2.6);
  });

  it("reads only accepted Maçkolik statistics for the selected match", () => {
    const result = runMatchStatisticsBot(context);
    expect(result.status).toBe("ready");
    expect(result.evidence.matchId).toBe("mackolik-900");
    expect(result.evidence.statistics.map(row => row.key)).toEqual(["shots", "shots_on_target", "corners"]);
  });

  it("reads home/away venue splits separately", () => {
    const result = runTeamPerformanceBot(context);
    expect(result.status).toBe("ready");
    expect(result.evidence.homeVenue?.matches).toBe(2);
    expect(result.evidence.awayVenue?.matches).toBe(2);
  });

  it("does not turn blocked market evidence into eligible picks", () => {
    const result = runTahminsel2ExpertBots(context, [
      {
        marketId: "total-goals-over-under", selectionId: "over",
        status: "insufficient_data", reason: "missing_history",
        missingHistoricalEvidence: ["full_time_goals"],
        missingMackolikStatisticKeys: [],
      },
    ]);
    expect(result.eligibleMarketOutcomes).toEqual([]);
    expect(result.status).toBe("partial");
  });

  it("blocks statistics bot when Maçkolik acceptance is absent", () => {
    const noStats = { ...context, mackolikStatistics: null } as unknown as MatchAnalysisContext;
    expect(runMatchStatisticsBot(noStats).status).toBe("blocked");
  });
});
