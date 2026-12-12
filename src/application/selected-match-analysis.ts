import type { HistoricalTeamMatch, HistoricalProfileOptions } from "../domain/analysis/historical-profile.js";
import { buildMatchAnalysisContext, type MatchAnalysisContext } from "../domain/analysis/match-analysis-context.js";
import { runTahminsel2ExpertBots, type Tahminsel2ExpertBotRun } from "../domain/engines/expert-bots.js";
import type { NesineFixture } from "../domain/matches/match-identity.js";
import { processTahminsel2NesineRawMarkets } from "../domain/bets/tahminsel2-nesine-pipeline.js";
import type { NesineCodeMappingReviewRecord } from "../domain/bets/nesine-code-mapping.js";
import {
  loadStatisticsForClickedNesineMatch,
  type MackolikPublicMatchSource,
  type SelectedMatchStatisticsResult,
} from "../domain/matches/selected-match-statistics.js";

export interface SelectedMatchAnalysisRun {
  statistics: SelectedMatchStatisticsResult;
  context: MatchAnalysisContext;
  expertBots: Tahminsel2ExpertBotRun;\n  marketPipeline: ReturnType<typeof processTahminsel2NesineRawMarkets>;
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
  // Specialist bots now run on the exact same validated context returned to the app.
  // Market predictions remain empty until real Nesine market quotes/catalog are wired;
  // never synthesize odds or unlock outcomes from fixture-only data.
  const expertBots = runTahminsel2ExpertBots(context, []);
  return { statistics, context, expertBots };
}
