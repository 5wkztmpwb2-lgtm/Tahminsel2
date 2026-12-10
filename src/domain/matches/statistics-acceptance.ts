import {
  recheckVerifiedMatchIdentity,
  type MackolikFixture,
  type MatchIdentityOptions,
  type MatchIdentityResult,
  type NesineFixture,
} from "./match-identity.js";

export interface MackolikStatistic {
  key: string;
  value: number;
  period: "match" | "first_half" | "second_half";
}

export interface SelectedMatchStatistics {
  matchId: string;
  fixture: MackolikFixture;
  /** Legacy flag for a user-opened Maçkolik page. */
  manuallySelected?: boolean;
  /** True when the user initiated this lookup by clicking the Nesine fixture. */
  selectedFromNesine?: boolean;
  /** Caller attests the data came from publicly accessible Maçkolik content. */
  publiclyAccessible: boolean;
  statistics: MackolikStatistic[];
}

export type StatisticsAcceptanceReason =
  | "statistics_accepted"
  | "identity_not_verified"
  | "manual_selection_required"
  | "public_source_required"
  | "match_id_mismatch"
  | "fixture_identity_mismatch"
  | "invalid_statistics";

export interface StatisticsAcceptanceResult {
  accepted: boolean;
  reason: StatisticsAcceptanceReason;
  matchId?: string;
  statistics?: MackolikStatistic[];
}

function validStatistic(item: MackolikStatistic): boolean {
  return typeof item === "object" && item !== null &&
    typeof item.key === "string" && item.key.trim().length > 0 &&
    typeof item.value === "number" && Number.isFinite(item.value) && item.value >= 0 &&
    ["match", "first_half", "second_half"].includes(item.period);
}

/**
 * Validates already-obtained, user-selected public Maçkolik statistics.
 * This function performs no network requests, scraping, or provider access.
 * Statistics are returned only after the stored match identity is rechecked.
 */
export function acceptSelectedMatchStatistics(
  originalNesine: NesineFixture,
  originallyVerifiedMackolik: MackolikFixture,
  identityProof: MatchIdentityResult,
  currentNesine: NesineFixture,
  payload: SelectedMatchStatistics,
  options: MatchIdentityOptions,
): StatisticsAcceptanceResult {
  if (!identityProof || identityProof.status !== "verified" ||
      typeof identityProof.verifiedMatchId !== "string" || !identityProof.verifiedMatchId.trim()) {
    return { accepted: false, reason: "identity_not_verified" };
  }
  if (!payload || typeof payload !== "object" || (payload.manuallySelected !== true && payload.selectedFromNesine !== true)) {
    return { accepted: false, reason: "manual_selection_required" };
  }
  if (payload.publiclyAccessible !== true) return { accepted: false, reason: "public_source_required" };
  if (typeof payload.matchId !== "string" || !payload.fixture ||
      typeof payload.fixture.matchId !== "string" ||
      payload.matchId.trim() !== identityProof.verifiedMatchId ||
      payload.fixture.matchId.trim() !== identityProof.verifiedMatchId) {
    return { accepted: false, reason: "match_id_mismatch" };
  }

  if (!originalNesine || typeof originalNesine !== "object" ||
      !currentNesine || typeof currentNesine !== "object" ||
      !originallyVerifiedMackolik || typeof originallyVerifiedMackolik !== "object" ||
      !options || typeof options !== "object") {
    return { accepted: false, reason: "fixture_identity_mismatch" };
  }

  const nesineUnchanged = currentNesine.homeTeam === originalNesine.homeTeam &&
    currentNesine.awayTeam === originalNesine.awayTeam &&
    currentNesine.competition === originalNesine.competition &&
    currentNesine.kickoff === originalNesine.kickoff &&
    currentNesine.nesineMatchId === originalNesine.nesineMatchId;
  if (!nesineUnchanged) return { accepted: false, reason: "fixture_identity_mismatch" };

  const recheck = recheckVerifiedMatchIdentity(
    originalNesine,
    originallyVerifiedMackolik,
    payload.fixture,
    options,
  );
  if (recheck.status !== "verified" || recheck.verifiedMatchId !== identityProof.verifiedMatchId) {
    return { accepted: false, reason: "fixture_identity_mismatch" };
  }
  if (!Array.isArray(payload.statistics) || payload.statistics.length === 0 ||
      !payload.statistics.every(validStatistic)) {
    return { accepted: false, reason: "invalid_statistics" };
  }
  const statisticKeys = payload.statistics.map(item =>
    [item.period, item.key.trim().toLocaleLowerCase("tr-TR")].join("::"));
  if (new Set(statisticKeys).size !== statisticKeys.length) {
    return { accepted: false, reason: "invalid_statistics" };
  }

  return {
    accepted: true,
    reason: "statistics_accepted",
    matchId: identityProof.verifiedMatchId,
    // Return canonical trimmed keys so downstream evidence matching sees the same identity
    // that duplicate validation checked.
    statistics: payload.statistics.map(item => ({ ...item, key: item.key.trim() })),
  };
}
