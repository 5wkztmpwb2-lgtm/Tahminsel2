export type Venue = "home" | "away";
export interface HistoricalTeamMatch {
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
  /** Optional precomputed opponent-strength rating on a 0–100 scale. */
  homeOpponentStrength?: number;
  awayOpponentStrength?: number;
}
export interface TeamSplitMetrics {
  matches: number;
  goalsForPerMatch: number | null;
  goalsAgainstPerMatch: number | null;
  firstHalfGoalsForPerMatch: number | null;
  secondHalfGoalsForPerMatch: number | null;
  xgForPerMatch: number | null;
  averageOpponentStrength: number | null;
}
export interface TeamHistoricalProfile {
  team: string;
  competition: string;
  overall: TeamSplitMetrics;
  home: TeamSplitMetrics;
  away: TeamSplitMetrics;
  evidenceMatchIds: string[];
}
export interface LeagueBaseline {
  competition: string;
  matches: number;
  goalsPerMatch: number | null;
  firstHalfGoalsPerMatch: number | null;
  secondHalfGoalsPerMatch: number | null;
}
export interface HistoricalAnalysisResult {
  status: "ready" | "insufficient_data" | "invalid_data";
  reason: string;
  teamProfile?: TeamHistoricalProfile;
  leagueBaseline?: LeagueBaseline;
}

function normalized(value: string): string {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("tr-TR").replace(/ı/g, "i").trim().replace(/\s+/g, " ");
}
function finiteNonNegative(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}
function validMatch(match: HistoricalTeamMatch, asOfMs: number): boolean {
  return Boolean(match.matchId?.trim() && match.competition?.trim() &&
    match.homeTeam?.trim() && match.awayTeam?.trim() &&
    Number.isFinite(Date.parse(match.kickoff)) &&
    finiteNonNegative(match.homeGoals) && finiteNonNegative(match.awayGoals) &&
    Number.isInteger(match.homeGoals) && Number.isInteger(match.awayGoals) &&
    (match.homeFirstHalfGoals === undefined || (finiteNonNegative(match.homeFirstHalfGoals) &&
      Number.isInteger(match.homeFirstHalfGoals) && match.homeFirstHalfGoals <= match.homeGoals)) &&
    (match.awayFirstHalfGoals === undefined || (finiteNonNegative(match.awayFirstHalfGoals) &&
      Number.isInteger(match.awayFirstHalfGoals) && match.awayFirstHalfGoals <= match.awayGoals)) &&
    (match.homeXg === undefined || finiteNonNegative(match.homeXg)) &&
    (match.awayXg === undefined || finiteNonNegative(match.awayXg)) &&
    (match.homeOpponentStrength === undefined || (finiteNonNegative(match.homeOpponentStrength) && match.homeOpponentStrength <= 100)) &&
    (match.awayOpponentStrength === undefined || (finiteNonNegative(match.awayOpponentStrength) && match.awayOpponentStrength <= 100)));
}
function average(values: number[]): number | null {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}
function splitMetrics(rows: Array<{ gf:number; ga:number; fh?:number; sh?:number; xg?:number; opponent?:number }>): TeamSplitMetrics {
  return {
    matches: rows.length,
    goalsForPerMatch: average(rows.map(x => x.gf)),
    goalsAgainstPerMatch: average(rows.map(x => x.ga)),
    firstHalfGoalsForPerMatch: average(rows.flatMap(x => x.fh === undefined ? [] : [x.fh])),
    secondHalfGoalsForPerMatch: average(rows.flatMap(x => x.sh === undefined ? [] : [x.sh])),
    xgForPerMatch: average(rows.flatMap(x => x.xg === undefined ? [] : [x.xg])),
    averageOpponentStrength: average(rows.flatMap(x => x.opponent === undefined ? [] : [x.opponent])),
  };
}

/**
 * Builds an evidence-only historical profile. Missing half/xG/opponent-strength
 * observations remain null; they are never inferred or fabricated.
 */
export function buildHistoricalTeamProfile(
  matches: HistoricalTeamMatch[],
  team: string,
  competition: string,
  minimumMatches = 3,
): HistoricalAnalysisResult {
  if (!team.trim() || !competition.trim() || !Number.isInteger(minimumMatches) || minimumMatches < 1 ||\n      !Number.isInteger(maximumMatches) || maximumMatches < minimumMatches ||\n      !(asOf instanceof Date) || !Number.isFinite(asOf.getTime())) {
    return { status: "invalid_data", reason: "invalid_query" };
  }
  if (!Array.isArray(matches) || matches.some(match => !validMatch(match))) {
    return { status: "invalid_data", reason: "invalid_or_incomplete_match_record" };
  }
  const teamKey = normalized(team);
  const competitionKey = normalized(competition);
  const leagueRows = matches.filter(m => normalized(m.competition) === competitionKey);
  const teamRows = leagueRows.filter(m =>
    normalized(m.homeTeam) === teamKey || normalized(m.awayTeam) === teamKey);
  if (teamRows.length < minimumMatches) {
    return { status: "insufficient_data", reason: "team_sample_below_minimum" };
  }

  const overallRows = teamRows.map(m => {
    const home = normalized(m.homeTeam) === teamKey;
    const gf = home ? m.homeGoals : m.awayGoals;
    const ga = home ? m.awayGoals : m.homeGoals;
    const fh = home ? m.homeFirstHalfGoals : m.awayFirstHalfGoals;
    const xg = home ? m.homeXg : m.awayXg;
    const opponent = home ? m.homeOpponentStrength : m.awayOpponentStrength;
    return { gf, ga, fh, sh: fh === undefined ? undefined : gf - fh, xg, opponent };
  });
  const homeRows = teamRows.filter(m => normalized(m.homeTeam) === teamKey)
    .map(m => ({ gf:m.homeGoals, ga:m.awayGoals, fh:m.homeFirstHalfGoals,
      sh:m.homeFirstHalfGoals === undefined ? undefined : m.homeGoals-m.homeFirstHalfGoals,
      xg:m.homeXg, opponent:m.homeOpponentStrength }));
  const awayRows = teamRows.filter(m => normalized(m.awayTeam) === teamKey)
    .map(m => ({ gf:m.awayGoals, ga:m.homeGoals, fh:m.awayFirstHalfGoals,
      sh:m.awayFirstHalfGoals === undefined ? undefined : m.awayGoals-m.awayFirstHalfGoals,
      xg:m.awayXg, opponent:m.awayOpponentStrength }));

  const leagueGoals = leagueRows.map(m => m.homeGoals + m.awayGoals);
  const leagueFirstHalf = leagueRows.flatMap(m =>
    m.homeFirstHalfGoals === undefined || m.awayFirstHalfGoals === undefined
      ? [] : [m.homeFirstHalfGoals + m.awayFirstHalfGoals]);
  const leagueSecondHalf = leagueRows.flatMap(m =>
    m.homeFirstHalfGoals === undefined || m.awayFirstHalfGoals === undefined
      ? [] : [m.homeGoals + m.awayGoals - m.homeFirstHalfGoals - m.awayFirstHalfGoals]);

  return {
    status: "ready",
    reason: "historical_evidence_available",
    teamProfile: {
      team, competition,
      overall: splitMetrics(overallRows),
      home: splitMetrics(homeRows),
      away: splitMetrics(awayRows),
      evidenceMatchIds: teamRows.map(m => m.matchId),
    },
    leagueBaseline: {
      competition, matches: leagueRows.length,
      goalsPerMatch: average(leagueGoals),
      firstHalfGoalsPerMatch: average(leagueFirstHalf),
      secondHalfGoalsPerMatch: average(leagueSecondHalf),
    },
  };
}
