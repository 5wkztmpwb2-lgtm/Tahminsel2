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
  /** Why nothing was returned, e.g. "http_403", "no_statistics_in_page", "network_error". */
  detail?: string;
}

export interface MackolikLookupDiagnostics {
  requestedDate: string;
  feedRows: number;
  parsedRows: number;
  sameHomeTeamRows: number;
  sameAwayTeamRows: number;
  sameTeamsEitherOrderRows: number;
  exactHomeAwayRows: number;
  nesineCompetition?: string;
  mackolikCompetition?: string;
  nesineKickoff?: string;
  mackolikKickoff?: string;
  verificationReason?: string;
  kickoffDifferenceMinutes?: number;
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
  | { status: "rejected"; reason: "fixture_identity_rejected" | "statistics_not_public" | "statistics_invalid" | "identity_changed"; matchId?: string; diagnostics?: MackolikLookupDiagnostics }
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
  const checks = candidates.map(candidate => ({
    candidate,
    result: verifyManualMatchSelection(nesine, candidate, options),
  }));
  const verified = checks.filter(check => check.result.status === "verified");
  const diagnostics = source.getLastLookupDiagnostics?.() ?? undefined;
  if (diagnostics && candidates.length === 1) {
    const check = checks[0];
    diagnostics.nesineCompetition = nesine.competition;
    diagnostics.mackolikCompetition = check.candidate.competition;
    diagnostics.nesineKickoff = nesine.kickoff;
    diagnostics.mackolikKickoff = check.candidate.kickoff;
    diagnostics.verificationReason = check.result.reason;
    if (check.result.kickoffDifferenceMs !== undefined) {
      diagnostics.kickoffDifferenceMinutes = Math.round(check.result.kickoffDifferenceMs / 60000 * 100) / 100;
    }
  }

  if (verified.length === 0) return { status: "not_found", reason: "no_matching_public_fixture", ...(diagnostics ? { diagnostics } : {}) };
  if (verified.length !== 1) return { status: "ambiguous", reason: "multiple_matching_fixtures" };

  const initiallyVerified = verified[0];
  const matchId = initiallyVerified.candidate.matchId.trim();
  const response = await source.fetchStatistics(matchId);
  if (response.publiclyAccessible !== true) {
    return { status: "rejected", reason: "statistics_not_public", matchId, ...(diagnostics ? { diagnostics } : {}) };
  }

  const currentFixture = await source.fetchFixture(matchId);
  if (!currentFixture) return { status: "rejected", reason: "identity_changed", matchId, ...(diagnostics ? { diagnostics } : {}) };

  const accepted = acceptSelectedMatchStatistics(
    nesine,
    initiallyVerified.candidate,
    initiallyVerified.result,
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
      matchId,
      ...(diagnostics ? { diagnostics } : {}),
    };
  }

  return { status: "ready", matchId: accepted.matchId, statistics: accepted.statistics, acceptance: accepted };
}
