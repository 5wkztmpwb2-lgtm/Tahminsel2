import type { HistoricalTeamMatch, HistoricalProfileOptions } from "../domain/analysis/historical-profile.js";
import type { NesineFixture } from "../domain/matches/match-identity.js";
import type { NesineCodeMappingReviewRecord } from "../domain/bets/nesine-code-mapping.js";
import { createMackolikPublicMatchSource } from "../domain/matches/mackolik-public-source.js";
import { createNesinePublicFixtureSource } from "../domain/matches/nesine-public-fixture-source.js";
import { createTahminselApiHandler } from "./tahminsel-api-handler.js";

export interface TahminselRuntimeOptions {
  authorize: (request: Request) => boolean | Promise<boolean>;
  /** Read existing historical rows; this factory never backfills or mutates storage. */
  loadHistoricalMatches: (fixture: NesineFixture) => Promise<HistoricalTeamMatch[]>;
  historyOptions?: HistoricalProfileOptions;
  loadCornerProfile?: (fixture: NesineFixture, matches: HistoricalTeamMatch[]) => Promise<{ profile: import("../domain/bot-picks/bot-picks.js").CornerProfile | null; diagnostics: string; cards?: import("../domain/bot-picks/bot-picks.js").CornerProfile | null; shots?: import("../domain/bot-picks/bot-picks.js").CornerProfile | null; shotsOnTarget?: import("../domain/bot-picks/bot-picks.js").CornerProfile | null; offsides?: import("../domain/bot-picks/bot-picks.js").CornerProfile | null }>;
  codeMappingReviews?: readonly NesineCodeMappingReviewRecord[];
  fetchImpl?: typeof fetch;
  now?: () => Date;
}

/**
 * Wires the public Nesine bulletin, request-scoped Maçkolik source, and API
 * router together. Storage/auth remain injected so the host can use its
 * chosen private storage provider and session mechanism without hardcoded secrets.
 */
export function createTahminselRuntime(options: TahminselRuntimeOptions) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? (() => new Date());
  const nesine = createNesinePublicFixtureSource({
    fetchImpl,
    now: () => now().getTime(),
  });

  return createTahminselApiHandler({
    authorize: options.authorize,
    loadUpcomingFixtures: nesine.loadUpcomingFixtures,
    createMackolikSource: () => createMackolikPublicMatchSource({
      fetchImpl,
      now,
    }),
    loadHistoricalMatches: options.loadHistoricalMatches,
    historyOptions: options.historyOptions,
    loadCornerProfile: options.loadCornerProfile,
    codeMappingReviews: options.codeMappingReviews,
    now,
  });
}
