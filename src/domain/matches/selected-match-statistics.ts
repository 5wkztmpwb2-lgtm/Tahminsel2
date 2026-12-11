import {
  verifyManualMatchSelection,
  type MackolikFixture,
  type MatchIdentityOptions,
  type NesineFixture,
} from "./match-identity.js";
import {
  acceptSelectedMatchStatistics,
  type MackolikStatistic,
} from "./statistics-acceptance.js";

export interface PublicStatisticsResponse {
  publiclyAccessible: boolean;
  statistics: MackolikStatistic[];
}

export interface MackolikLookupDiagnostics {
  requestedDate: string;
  feedRows: number;
  parsedRows: number;
  sameHomeTeamRows: number;
  sameAwayTeamRows: number;
  sameTeamsEitherOrderRows: number;
  exactHomeAwayRows: number;
}

/**
 * Adapter boundary for publicly accessible Maçkolik content.
 * Implementations must not use private endpoints, bypass access controls,
 * or fetch fixtures in bulk. Each call is scoped to one clicked Nesine match.
 */
export interface MackolikPublicMatchSource {
  findFixturesForSelectedNesineMatch(fixture: NesineFixture): Promise<MackolikFixture[]>;
  fetchFixture(matchId: string): Promise<MackolikFixture | null>;
  fetchStatistics(matchId: string): Promise<PublicStatisticsResponse>;
  getLastLookupDiagnostics?(): MackolikLookupDiagnostics | null;
}

export type SelectedMatchStatisticsResult =
  | { status: "selection_required"; reason: "nesine_match_not_selected" }
  | { status: "not_found"; reason: "no_matching_public_fixture"; diagnostics?: MackolikLookupDiagnostics }
  | { status: "ambiguous"; reason: "multiple_matching_fixtures" }
  | { status: "rejected"; reason: "fixture_identity_rejected" | "statistics_not_public" | "statistics_invalid" | "identity_changed" }
  | { status: "ready"; matchId: string; statistics: MackolikStatistic[]; acceptance: import("./statistics-acceptance.js").StatisticsAcceptanceResult };

/**
 * Called by the Nesine match-card click handler. This performs one scoped
 * Maçkolik lookup, verifies teams/competition/kickoff, retrieves public stats,
 * then re-fetches the fixture and rechecks identity before returning data.
 */
export async function loadStatisticsForClickedNesineMatch(
  nesine: NesineFixture,
  selectedByUser: boolean,
  source: MackolikPublicMatchSource,
  kickoffToleranceMs = 5 * 60 * 1000,
): Promise<SelectedMatchStatisticsResult> {
  if (selectedByUser !== true) {
    return { status: "selection_required", reason: "nesine_match_not_selected" };
  }

  const options: MatchIdentityOptions = {
    nesineSelectionConfirmed: true,
    kickoffToleranceMs,
  };

  const candidates = await source.findFixturesForSelectedNesineMatch(nesine);
  const verified = candidates.filter(candidate =>
    verifyManualMatchSelection(nesine, candidate, options).status === "verified",
  );

  if (verified.length === 0) return { status: "not_found", reason: "no_matching_public_fixture", ...(source.getLastLookupDiagnostics?.() ? { diagnostics: source.getLastLookupDiagnostics?.() ?? undefined } : {}) };
  if (verified.length !== 1) return { status: "ambiguous", reason: "multiple_matching_fixtures" };

  const initiallyVerified = verified[0];
  const matchId = initiallyVerified.matchId.trim();
  const response = await source.fetchStatistics(matchId);
  if (response.publiclyAccessible !== true) {
    return { status: "rejected", reason: "statistics_not_public" };
  }

  const currentFixture = await source.fetchFixture(matchId);
  if (!currentFixture) return { status: "rejected", reason: "identity_changed" };

  const accepted = acceptSelectedMatchStatistics(
    nesine,
    initiallyVerified,
    {
      status: "verified",
      reason: "identity_verified",
      verifiedMatchId: matchId,
    },
    nesine,
    {
      matchId,
      fixture: currentFixture,
      selectedFromNesine: true,
      publiclyAccessible: response.publiclyAccessible,
      statistics: response.statistics,
    },
    options,
  );

  if (!accepted.accepted || !accepted.matchId || !accepted.statistics) {
    return {
      status: "rejected",
      reason: accepted.reason === "fixture_identity_mismatch" ? "identity_changed" : "statistics_invalid",
    };
  }

  return { status: "ready", matchId: accepted.matchId, statistics: accepted.statistics, acceptance: accepted };
}
