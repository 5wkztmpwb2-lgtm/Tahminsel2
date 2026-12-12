export interface MatchFixtureIdentity {
  homeTeam: string;
  awayTeam: string;
  competition: string;
  kickoff: string;
}

/** Uninterpreted public bulletin market data. Codes are deliberately not translated into betting meanings. */
export interface NesineRawMarketOutcome {
  selectionCode?: string | number;
  decimalOdds?: number;
  available: boolean;
}
export interface NesineRawMarketSnapshot {
  sourceMarketRowId?: string | number;
  sourceMarketNumber?: string | number;
  sourceMarketValue?: string | number;
  marketTypeId?: string | number;
  marketBaseStatus?: string | number;
  sourceOverUnderValue?: string | number;
  marketStatus?: string | number;
  marketStartAt?: string | number;
  marketEndAt?: string | number;
  marketType?: string | number;
  marketSubType?: string | number;
  variantType?: string | number;
  outcomes: NesineRawMarketOutcome[];
}

export interface NesineFixture extends MatchFixtureIdentity {
  nesineMatchId?: string;
  /** Raw rows from the public bulletin, preserved without semantic interpretation. */
  rawMarkets?: NesineRawMarketSnapshot[];
}

export interface MackolikFixture extends MatchFixtureIdentity {
  /** Maçkolik feed row[0], the provider fixture identifier. */
  matchId: string;
  /** Feed row[14] is the İddaa code, not the Maçkolik fixture identifier. */
  iddaaCode?: string;
}

export type MatchIdentityStatus = "verified" | "rejected" | "ambiguous";

export type MatchIdentityReason =
  | "identity_verified"
  | "manual_selection_not_confirmed"
  | "missing_nesine_team"
  | "missing_mackolik_team"
  | "missing_competition"
  | "missing_kickoff"
  | "missing_mackolik_match_id"
  | "teams_not_distinct"
  | "home_team_mismatch"
  | "away_team_mismatch"
  | "competition_mismatch"
  | "kickoff_outside_tolerance"
  | "verified_identity_changed";

export interface MatchIdentityResult {
  status: MatchIdentityStatus;
  reason: MatchIdentityReason;
  verifiedMatchId?: string;
  kickoffDifferenceMs?: number;
}

export interface MatchIdentityOptions {
  /** Maximum absolute kickoff difference. Defaults to five minutes. */
  kickoffToleranceMs?: number;
  /** Legacy explicit Maçkolik-page selection. */
  manualSelectionConfirmed?: boolean;
  /** True only when the user explicitly clicks/selects this Nesine fixture. */
  nesineSelectionConfirmed?: boolean;
}

const DEFAULT_KICKOFF_TOLERANCE_MS = 5 * 60 * 1000;
