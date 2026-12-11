export interface MatchFixtureIdentity {
  homeTeam: string;
  awayTeam: string;
  competition: string;
  kickoff: string;
}

export interface NesineFixture extends MatchFixtureIdentity {
  nesineMatchId?: string;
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

function normalizeTeamLabel(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.normalize("NFKD")
    .replace(/[\\u0300-\\u036f]/g, "")
    .toLocaleLowerCase("tr-TR").replace(/ı/g, "i")
    .replace(/\\b(football club|sociedad anonima deportiva|fc|cf|ud|cd|sad|afc)\\b/g, " ")
    .replace(/\\bdeportivo alaves\\b/g, "alaves")
    .replace(/[^a-z0-9]+/g, " ").trim().replace(/\\s+/g, " ");
}

function normalizeCompetitionLabel(value: unknown): string {
  if (typeof value !== "string") return "";
  const normalized = value.normalize("NFKD").replace(/[\\u0300-\\u036f]/g, "")
    .toLocaleLowerCase("tr-TR").replace(/ı/g, "i")
    .replace(/[^a-z0-9]+/g, " ").trim().replace(/\\s+/g, " ");
  const aliases: Array<[RegExp, string]> = [
    [/^(ispanya )?la ?liga$|^spain la ?liga$|^laliga$/, "spain la liga"],
    [/^(italya |italy )?serie a$/, "italy serie a"],
    [/^(almanya |germany )?bundesliga$/, "germany bundesliga"],
    [/^(fransa |france )?ligue 1$/, "france ligue 1"],
    [/^(turkiye |turkey )?super lig$/, "turkey super lig"],
    [/^(ingiltere |england )?premier league$|^ingiltere premier lig$/, "england premier league"],
  ];
  return aliases.find(([pattern]) => pattern.test(normalized))?.[1] ?? normalized;
}

function normalizeLabel(value: unknown): string {
  return normalizeTeamLabel(value);
}

function parseKickoff(value: unknown): number | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function rejected(reason: MatchIdentityReason): MatchIdentityResult {
  return { status: "rejected", reason };
}

/**
 * Pure, fail-closed identity check. It does not search, fetch, or scrape
 * Maçkolik. A user click on the Nesine fixture authorizes this one-match lookup;\n * bulk discovery is never authorized by this flag.
 */
export function verifyManualMatchSelection(
  nesine: NesineFixture,
  mackolik: MackolikFixture,
  options: MatchIdentityOptions,
): MatchIdentityResult {
  if (!nesine || typeof nesine !== "object" || !mackolik || typeof mackolik !== "object") {
    return rejected("missing_kickoff");
  }
  if (!options || typeof options !== "object" || (options.manualSelectionConfirmed !== true && options.nesineSelectionConfirmed !== true)) {
    return { status: "ambiguous", reason: "manual_selection_not_confirmed" };
  }

  const homeN = normalizeLabel(nesine.homeTeam ?? "");
  const awayN = normalizeLabel(nesine.awayTeam ?? "");
  const homeM = normalizeLabel(mackolik.homeTeam ?? "");
  const awayM = normalizeLabel(mackolik.awayTeam ?? "");

  if (!homeN || !awayN) return rejected("missing_nesine_team");
  if (!homeM || !awayM) return rejected("missing_mackolik_team");
  if (homeN === awayN || homeM === awayM) return rejected("teams_not_distinct");
  if (!normalizeLabel(nesine.competition ?? "") || !normalizeLabel(mackolik.competition ?? "")) {
    return rejected("missing_competition");
  }
  if (typeof nesine.kickoff !== "string" || !nesine.kickoff.trim() ||
      typeof mackolik.kickoff !== "string" || !mackolik.kickoff.trim()) {
    return rejected("missing_kickoff");
  }

  const matchId = typeof mackolik.matchId === "string" ? mackolik.matchId.trim() : "";
  if (!matchId) return rejected("missing_mackolik_match_id");

  if (homeN !== homeM) return rejected("home_team_mismatch");
  if (awayN !== awayM) return rejected("away_team_mismatch");
  if (normalizeCompetitionLabel(nesine.competition) !== normalizeCompetitionLabel(mackolik.competition)) {
    return rejected("competition_mismatch");
  }

  const nesineKickoff = parseKickoff(nesine.kickoff);
  const mackolikKickoff = parseKickoff(mackolik.kickoff);
  if (nesineKickoff === null || mackolikKickoff === null) return rejected("missing_kickoff");

  const kickoffDifferenceMs = Math.abs(nesineKickoff - mackolikKickoff);
  const tolerance = options.kickoffToleranceMs ?? DEFAULT_KICKOFF_TOLERANCE_MS;
  if (typeof tolerance !== "number" || !Number.isFinite(tolerance) || tolerance < 0 || kickoffDifferenceMs > tolerance) {
    return { ...rejected("kickoff_outside_tolerance"), kickoffDifferenceMs };
  }

  return {
    status: "verified",
    reason: "identity_verified",
    verifiedMatchId: matchId,
    kickoffDifferenceMs,
  };
}

/**
 * Re-checks the identity immediately before statistics are attached.
 * A failed check never returns a Maçkolik ID.
 */
export function recheckVerifiedMatchIdentity(
  originalNesine: NesineFixture,
  verifiedMackolik: MackolikFixture,
  currentMackolik: MackolikFixture,
  options: MatchIdentityOptions,
): MatchIdentityResult {
  const originalCheck = verifyManualMatchSelection(originalNesine, verifiedMackolik, options);
  if (originalCheck.status !== "verified") return originalCheck;

  const currentCheck = verifyManualMatchSelection(originalNesine, currentMackolik, options);
  if (currentCheck.status !== "verified" ||
      currentCheck.verifiedMatchId !== originalCheck.verifiedMatchId) {
    return rejected("verified_identity_changed");
  }

  return currentCheck;
}
