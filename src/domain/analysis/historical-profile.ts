export interface HistoricalTeamMatch {
  status: "completed";
  matchId: string;
  competition: string;
  kickoff: string;
  homeTeam: string;
  awayTeam: string;
  homeGoals: number;
  awayGoals: number;
  homeFirstHalfGoals?: number;
  awayFirstHalfGoals?: number;
  homeXg?: number;
  awayXg?: number;
  /** Optional externally computed 0–100 rating; never derived by this module. */
  homeOpponentStrength?: number;
  awayOpponentStrength?: number;
}
export interface TeamSplitMetrics {
  matches: number;
  goalsForPerMatch: number | null;
  goalsAgainstPerMatch: number | null;
  firstHalfGoalsForPerMatch: number | null;
  firstHalfGoalsAgainstPerMatch: number | null;
  /** Included matches with a recorded half-time score for this team. */
  firstHalfMatches: number;
  secondHalfGoalsForPerMatch: number | null;
  secondHalfGoalsAgainstPerMatch: number | null;
  /** Included matches from which second-half goals can be calculated. */
  secondHalfMatches: number;
  xgForPerMatch: number | null;
  /** Number of included matches with a recorded xG value. */
  xgMatches: number;
  averageOpponentStrength: number | null;
  /** Number of included matches with a recorded opponent-strength rating. */
  opponentStrengthMatches: number;
}
export interface TeamHistoricalProfile {
  team: string;
  competition: string;
  overall: TeamSplitMetrics;
  home: TeamSplitMetrics;
  away: TeamSplitMetrics;
  leagueBaseline?: LeagueBaseline;
  evidenceMatchIds: string[];
}
export interface LeagueBaseline {
  competition: string;
  matches: number;
  goalsPerMatch: number | null;
  firstHalfGoalsPerMatch: number | null;
  /** Competition matches with complete half-time scores. */
  firstHalfMatches: number;
  secondHalfGoalsPerMatch: number | null;
  /** Competition matches contributing a second-half goal total. */
  secondHalfMatches: number;
}
export interface HistoricalAnalysisResult {
  status: "ready" | "insufficient_data" | "invalid_data";
  reason: string;
  teamProfile?: TeamHistoricalProfile;
  leagueBaseline?: LeagueBaseline;
}
export interface HistoricalProfileOptions {
  minimumMatches?: number;
  maximumMatches?: number;
  asOf?: Date;
}

function normalized(value: string): string {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("tr-TR").replace(/ı/g, "i").trim().replace(/\s+/g, " ");
}
function finiteNonNegative(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}
function validMatch(match: HistoricalTeamMatch, asOfMs: number): boolean {
  if (!match || match.status !== "completed" ||
      typeof match.matchId !== "string" || !match.matchId.trim() ||
      typeof match.competition !== "string" || !match.competition.trim() ||
      typeof match.homeTeam !== "string" || !match.homeTeam.trim() ||
      typeof match.awayTeam !== "string" || !match.awayTeam.trim() ||
      normalized(match.homeTeam) === normalized(match.awayTeam)) return false;
  const kickoffMs = Date.parse(match.kickoff);
  return Number.isFinite(kickoffMs) && kickoffMs <= asOfMs &&
    finiteNonNegative(match.homeGoals) && Number.isInteger(match.homeGoals) &&
    finiteNonNegative(match.awayGoals) && Number.isInteger(match.awayGoals) &&
    (match.homeFirstHalfGoals === undefined ||
      (finiteNonNegative(match.homeFirstHalfGoals) && Number.isInteger(match.homeFirstHalfGoals) && match.homeFirstHalfGoals <= match.homeGoals)) &&
    (match.awayFirstHalfGoals === undefined ||
      (finiteNonNegative(match.awayFirstHalfGoals) && Number.isInteger(match.awayFirstHalfGoals) && match.awayFirstHalfGoals <= match.awayGoals)) &&
    (match.homeXg === undefined || finiteNonNegative(match.homeXg)) &&
    (match.awayXg === undefined || finiteNonNegative(match.awayXg)) &&
    (match.homeOpponentStrength === undefined ||
      (finiteNonNegative(match.homeOpponentStrength) && match.homeOpponentStrength <= 100)) &&
    (match.awayOpponentStrength === undefined ||
      (finiteNonNegative(match.awayOpponentStrength) && match.awayOpponentStrength <= 100));
}
function average(values: number[]): number | null {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}
type Row = { gf:number; ga:number; fh?:number; fha?:number; sh?:number; sha?:number; xg?:number; opponent?:number };
function splitMetrics(rows: Row[]): TeamSplitMetrics {
  return {
    matches: rows.length,
    goalsForPerMatch: average(rows.map(x => x.gf)),
    goalsAgainstPerMatch: average(rows.map(x => x.ga)),
    firstHalfGoalsForPerMatch: average(rows.flatMap(x => x.fh === undefined ? [] : [x.fh])),
    firstHalfGoalsAgainstPerMatch: average(rows.flatMap(x => x.fha === undefined ? [] : [x.fha])),
    firstHalfMatches: rows.filter(x => x.fh !== undefined).length,
    secondHalfGoalsForPerMatch: average(rows.flatMap(x => x.sh === undefined ? [] : [x.sh])),
    secondHalfGoalsAgainstPerMatch: average(rows.flatMap(x => x.sha === undefined ? [] : [x.sha])),
    secondHalfMatches: rows.filter(x => x.sh !== undefined).length,
    xgForPerMatch: average(rows.flatMap(x => x.xg === undefined ? [] : [x.xg])),
    xgMatches: rows.filter(x => x.xg !== undefined).length,
    averageOpponentStrength: average(rows.flatMap(x => x.opponent === undefined ? [] : [x.opponent])),
    opponentStrengthMatches: rows.filter(x => x.opponent !== undefined).length,
  };
}

/** Calculates only evidence-backed metrics from completed historical fixtures. */
export function buildHistoricalTeamProfile(
  matches: HistoricalTeamMatch[],
  team: string,
  competition: string,
  options: HistoricalProfileOptions = {},
): HistoricalAnalysisResult {
  const minimumMatches = options.minimumMatches ?? 3;
  const maximumMatches = options.maximumMatches ?? 10;
  const asOf = options.asOf ?? new Date();
  if (typeof team !== "string" || !team.trim() ||
      typeof competition !== "string" || !competition.trim() ||
      !Number.isInteger(minimumMatches) || minimumMatches < 1 ||
      !Number.isInteger(maximumMatches) || maximumMatches < minimumMatches ||
      !(asOf instanceof Date) || !Number.isFinite(asOf.getTime())) {
    return { status: "invalid_data", reason: "invalid_query" };
  }
  if (!Array.isArray(matches) || matches.some(match => !validMatch(match, asOf.getTime()))) {
    return { status: "invalid_data", reason: "invalid_or_incomplete_match_record" };
  }
  const ids = matches.map(match => match.matchId.trim());
  if (new Set(ids).size !== ids.length) {
    return { status: "invalid_data", reason: "duplicate_match_id" };
  }

  const teamKey = normalized(team);
  const competitionKey = normalized(competition);
  const leagueRows = matches.filter(m => normalized(m.competition) === competitionKey);
  const teamRows = leagueRows
    .filter(m => normalized(m.homeTeam) === teamKey || normalized(m.awayTeam) === teamKey)
    .sort((a, b) => Date.parse(b.kickoff) - Date.parse(a.kickoff))
    .slice(0, maximumMatches);
  if (teamRows.length < minimumMatches) {
    return { status: "insufficient_data", reason: "team_sample_below_minimum" };
  }

  const overallRows: Row[] = teamRows.map(m => {
    const home = normalized(m.homeTeam) === teamKey;
    const gf = home ? m.homeGoals : m.awayGoals;
    const fh = home ? m.homeFirstHalfGoals : m.awayFirstHalfGoals;
    return {
      gf, ga: home ? m.awayGoals : m.homeGoals, fh,
      fha: home ? m.awayFirstHalfGoals : m.homeFirstHalfGoals,
      sh: fh === undefined ? undefined : gf - fh,
      sha: (home ? m.awayFirstHalfGoals : m.homeFirstHalfGoals) === undefined ? undefined :
        (home ? m.awayGoals - m.awayFirstHalfGoals! : m.homeGoals - m.homeFirstHalfGoals!),
      xg: home ? m.homeXg : m.awayXg,
      opponent: home ? m.homeOpponentStrength : m.awayOpponentStrength,
    };
  });
  const homeRows: Row[] = teamRows.filter(m => normalized(m.homeTeam) === teamKey).map(m => ({
    gf:m.homeGoals, ga:m.awayGoals, fh:m.homeFirstHalfGoals, fha:m.awayFirstHalfGoals,
    sh:m.homeFirstHalfGoals === undefined ? undefined : m.homeGoals-m.homeFirstHalfGoals,
    sha:m.awayFirstHalfGoals === undefined ? undefined : m.awayGoals-m.awayFirstHalfGoals,
    xg:m.homeXg, opponent:m.homeOpponentStrength,
  }));
  const awayRows: Row[] = teamRows.filter(m => normalized(m.awayTeam) === teamKey).map(m => ({
    gf:m.awayGoals, ga:m.homeGoals, fh:m.awayFirstHalfGoals, fha:m.homeFirstHalfGoals,
    sh:m.awayFirstHalfGoals === undefined ? undefined : m.awayGoals-m.awayFirstHalfGoals,
    sha:m.homeFirstHalfGoals === undefined ? undefined : m.homeGoals-m.homeFirstHalfGoals,
    xg:m.awayXg, opponent:m.awayOpponentStrength,
  }));

  const leagueFirstHalf = leagueRows.flatMap(m =>
    m.homeFirstHalfGoals === undefined || m.awayFirstHalfGoals === undefined
      ? [] : [m.homeFirstHalfGoals + m.awayFirstHalfGoals]);
  const leagueSecondHalf = leagueRows.flatMap(m =>
    m.homeFirstHalfGoals === undefined || m.awayFirstHalfGoals === undefined
      ? [] : [m.homeGoals + m.awayGoals - m.homeFirstHalfGoals - m.awayFirstHalfGoals]);

  const leagueBaseline: LeagueBaseline = {
    competition, matches: leagueRows.length,
    goalsPerMatch: average(leagueRows.map(m => m.homeGoals + m.awayGoals)),
    firstHalfGoalsPerMatch: average(leagueFirstHalf),
    firstHalfMatches: leagueFirstHalf.length,
    secondHalfGoalsPerMatch: average(leagueSecondHalf),
    secondHalfMatches: leagueSecondHalf.length,
  };
  return {
    status: "ready",
    reason: "historical_evidence_available",
    teamProfile: {
      team, competition,
      overall: splitMetrics(overallRows),
      home: splitMetrics(homeRows),
      away: splitMetrics(awayRows),
      leagueBaseline,
      evidenceMatchIds: teamRows.map(m => m.matchId),
    },
    leagueBaseline,
  };
}
