import type { HistoricalTeamMatch, HistoricalProfileOptions } from "../domain/analysis/historical-profile.js";
import { buildMatchAnalysisContext, type MatchAnalysisContext } from "../domain/analysis/match-analysis-context.js";
import type { NesineFixture } from "../domain/matches/match-identity.js";
import {
  loadStatisticsForClickedNesineMatch,
  type MackolikPublicMatchSource,
  type SelectedMatchStatisticsResult,
} from "../domain/matches/selected-match-statistics.js";

export interface SelectedMatchAnalysisRun {
  statistics: SelectedMatchStatisticsResult;
  context: MatchAnalysisContext;
}

/**
 * Application-layer entry point for a Nesine match-card onClick handler.
 * Call only in response to the user's explicit match selection. It performs
 * the selected-only Maçkolik lookup, then forwards accepted evidence into the
 * analysis context. Missing/rejected stats remain unavailable, never mocked.
 */
export async function runAnalysisForClickedNesineMatch(
  fixture: NesineFixture,
  source: MackolikPublicMatchSource,
  historicalMatches: HistoricalTeamMatch[],
  historyOptions: HistoricalProfileOptions = {},
): Promise<SelectedMatchAnalysisRun> {
  const statistics = await loadStatisticsForClickedNesineMatch(fixture, true, source);
  const acceptedEvidence = statistics.status === "ready" ? statistics.acceptance : null;
  const context = buildMatchAnalysisContext(
    {
      matchId: fixture.nesineMatchId ?? "",
      competition: fixture.competition,
      kickoff: fixture.kickoff,
      homeTeam: fixture.homeTeam,
      awayTeam: fixture.awayTeam,
    },
    historicalMatches,
    acceptedEvidence,
    historyOptions,
  );
  return { statistics, context };
}
