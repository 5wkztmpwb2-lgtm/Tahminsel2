import {
  buildHistoricalTeamProfile,
  type HistoricalAnalysisResult,
  type HistoricalProfileOptions,
  type HistoricalTeamMatch,
} from "./historical-profile.js";
import type {
  StatisticsAcceptanceResult,
} from "../matches/statistics-acceptance.js";

export interface UpcomingAnalysisFixture {
  matchId: string;
  competition: string;
  kickoff: string;
  homeTeam: string;
  awayTeam: string;
}
export interface AnalysisEvidenceAvailability {
  fullTimeGoals: boolean;
  firstHalfGoals: boolean;
  secondHalfGoals: boolean;
  expectedGoals: boolean;
  mackolikMatchStatistics: boolean;
}
export interface MatchAnalysisContext {
  status: "ready" | "partial" | "insufficient_data" | "invalid_fixture";
  reason: string;
  fixture: UpcomingAnalysisFixture;
  homeHistory: HistoricalAnalysisResult;
  awayHistory: HistoricalAnalysisResult;
  evidence: AnalysisEvidenceAvailability;
  mackolikStatistics: StatisticsAcceptanceResult | null;
}

/**
 * Joins already-validated history and already-accepted selected-match stats.
 * This is an analysis-input assembler, not a predictor and not a data fetcher.
 * No market probability or recommendation is produced here.
 */
export function buildMatchAnalysisContext(
  fixture: UpcomingAnalysisFixture,
  historicalMatches: HistoricalTeamMatch[],
  mackolikStatistics: StatisticsAcceptanceResult | null = null,
  historyOptions: HistoricalProfileOptions = {},
): MatchAnalysisContext {
  const validFixture = Boolean(
    fixture && typeof fixture.matchId === "string" && fixture.matchId.trim() &&
    typeof fixture.competition === "string" && fixture.competition.trim() &&
    typeof fixture.homeTeam === "string" && fixture.homeTeam.trim() &&
    typeof fixture.awayTeam === "string" && fixture.awayTeam.trim() &&
    fixture.homeTeam.trim().toLocaleLowerCase("tr-TR") !== fixture.awayTeam.trim().toLocaleLowerCase("tr-TR") &&
    Number.isFinite(Date.parse(fixture.kickoff)) &&
    Date.parse(fixture.kickoff) > (historyOptions.asOf ?? new Date()).getTime()
  );
  const unavailable: AnalysisEvidenceAvailability = {
    fullTimeGoals: false,
    firstHalfGoals: false,
    secondHalfGoals: false,
    expectedGoals: false,
    mackolikMatchStatistics: false,
  };
  if (!validFixture) {
    const invalid: HistoricalAnalysisResult = { status: "invalid_data", reason: "invalid_upcoming_fixture" };
    return {
      status: "invalid_fixture",
      reason: "invalid_upcoming_fixture",
      fixture,
      homeHistory: invalid,
      awayHistory: invalid,
      evidence: unavailable,
      mackolikStatistics: null,
    };
  }

  const homeHistory = buildHistoricalTeamProfile(
    historicalMatches, fixture.homeTeam, fixture.competition, historyOptions,
  );
  const awayHistory = buildHistoricalTeamProfile(
    historicalMatches, fixture.awayTeam, fixture.competition, historyOptions,
  );
  const homeReady = homeHistory.status === "ready";
  const awayReady = awayHistory.status === "ready";
  const histories = [homeHistory, awayHistory].filter(x => x.status === "ready");
  // Match-level goal evidence requires a valid historical profile for BOTH sides.
  // A one-sided sample must never unlock markets for the missing opponent.
  const bothHistoriesReady = homeReady && awayReady;
  const fullTimeGoals = bothHistoriesReady &&
    histories.every(x => (x.teamProfile?.overall.matches ?? 0) > 0);
  const firstHalfGoals = bothHistoriesReady &&
    histories.every(x => Boolean(x.teamProfile &&
      x.teamProfile.overall.firstHalfMatches === x.teamProfile.overall.matches &&
      x.teamProfile.overall.matches > 0 &&
      x.teamProfile.overall.firstHalfGoalsForPerMatch !== null));
  const secondHalfGoals = bothHistoriesReady &&
    histories.every(x => Boolean(x.teamProfile &&
      x.teamProfile.overall.secondHalfMatches === x.teamProfile.overall.matches &&
      x.teamProfile.overall.matches > 0 &&
      x.teamProfile.overall.secondHalfGoalsForPerMatch !== null));
  // xG is usable as a team-level signal only when every match in the sampled
  // profile has xG; a one-match subset must not masquerade as full coverage.
  const sampledHistoryIds = new Set(histories.flatMap(x => x.teamProfile?.evidenceMatchIds ?? []));
  const completeMatchXg = sampledHistoryIds.size > 0 &&
    historicalMatches.filter(match => sampledHistoryIds.has(match.matchId))
      .every(match => typeof match.homeXg === "number" && typeof match.awayXg === "number");
  const expectedGoals = bothHistoriesReady && completeMatchXg &&
    histories.every(x => Boolean(x.teamProfile &&
      x.teamProfile.overall.xgMatches === x.teamProfile.overall.matches &&
      x.teamProfile.overall.matches > 0 && x.teamProfile.overall.xgForPerMatch !== null));
  const statisticRows = mackolikStatistics?.statistics;
  const validStatisticPeriods = ["match", "first_half", "second_half"];
  const validStatisticRows = Array.isArray(statisticRows) && statisticRows.length > 0 &&
    statisticRows.every(item => item && typeof item.key === "string" && item.key.trim().length > 0 &&
      typeof item.value === "number" && Number.isFinite(item.value) && item.value >= 0 &&
      validStatisticPeriods.includes(item.period));
  const statisticIdentities = validStatisticRows
    ? statisticRows.map(item => item.period + "::" + item.key.trim().toLocaleLowerCase("tr-TR"))
    : [];
  const acceptedStats = mackolikStatistics?.accepted === true &&
    typeof mackolikStatistics.matchId === "string" && mackolikStatistics.matchId.trim().length > 0 &&
    validStatisticRows && new Set(statisticIdentities).size === statisticIdentities.length;
  const evidence = {
    fullTimeGoals,
    firstHalfGoals,
    secondHalfGoals,
    expectedGoals,
    mackolikMatchStatistics: acceptedStats,
  };
  const complete = homeReady && awayReady;
  const anyEvidence = homeReady || awayReady || fullTimeGoals || firstHalfGoals || secondHalfGoals || expectedGoals || acceptedStats;
  return {
    status: complete ? "ready" : anyEvidence ? "partial" : "insufficient_data",
    reason: complete ? "both_team_histories_available" :
      anyEvidence ? "one_or_more_evidence_sources_missing" : "insufficient_historical_evidence",
    fixture,
    homeHistory,
    awayHistory,
    evidence,
    mackolikStatistics: acceptedStats ? mackolikStatistics : null,
  };
}
