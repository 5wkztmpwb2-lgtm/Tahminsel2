import { normalize, sameTeam } from "./mackolik-feed-history.js";
import type { HistoricalTeamMatch } from "../analysis/historical-profile.js";
import type { TeamMatchStat, TeamRecentStats } from "./api-football-source.js";

/**
 * Free, key-less match statistics from football-data.co.uk's public CSV files (corners, shots, cards per match)
 * for the major European leagues. Files are downloaded once per few hours and kept in memory.
 */
export const FOOTBALL_DATA_LEAGUES = [
  "E0", "E1", "E2", "E3", "EC", "SC0", "SC1", "SC2", "SC3", "D1", "D2", "I1", "I2", "SP1", "SP2", "F1", "F2", "N1", "B1", "P1", "T1", "G1",
] as const;

interface CsvMatch {
  league: string;
  date: number;
  home: string;
  away: string;
  home_: Record<string, number>;
  away_: Record<string, number>;
  goals: { home: number; away: number; homeHt?: number; awayHt?: number };
}

export interface FootballDataOptions {
  fetchImpl?: typeof fetch;
  now?: () => number;
  leagues?: readonly string[];
  perTeam?: number;
  baseUrl?: string;
}

const TTL_MS = 4 * 60 * 60 * 1000;

export function seasonCode(nowMs: number): string {
  const d = new Date(nowMs);
  const start = d.getUTCMonth() >= 6 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  const yy = (y: number) => String(y % 100).padStart(2, "0");
  return yy(start) + yy(start + 1);
}

function parseDate(text: string): number {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(text.trim());
  if (!m) return NaN;
  const year = Number(m[3]) < 100 ? 2000 + Number(m[3]) : Number(m[3]);
  return Date.UTC(year, Number(m[2]) - 1, Number(m[1]));
}

export function parseFootballDataCsv(league: string, csv: string): CsvMatch[] {
  const lines = csv.replace(/^\uFEFF/, "").trim().split(/\r?\n/);
  const head = (lines.shift() ?? "").split(",");
  const col = (k: string) => head.indexOf(k);
  const idx = { date: col("Date"), home: col("HomeTeam"), away: col("AwayTeam"), fthg: col("FTHG"), ftag: col("FTAG") };
  if (Object.values(idx).some(i => i < 0)) return [];
  const stat = (cells: string[], key: string) => {
    const i = col(key);
    const raw = i >= 0 ? cells[i] : undefined;
    return raw === undefined || raw === "" || !Number.isFinite(Number(raw)) ? undefined : Number(raw);
  };
  const pairs: Array<[string, string, string]> = [
    ["corners", "HC", "AC"], ["shots", "HS", "AS"], ["shotsOnTarget", "HST", "AST"], ["yellow", "HY", "AY"], ["red", "HR", "AR"], ["fouls", "HF", "AF"],
  ];
  const out: CsvMatch[] = [];
  for (const line of lines) {
    const cells = line.split(",");
    const date = parseDate(cells[idx.date] ?? "");
    if (!Number.isFinite(date) || !cells[idx.home] || !cells[idx.away] || cells[idx.fthg] === "") continue;
    const home_: Record<string, number> = {}, away_: Record<string, number> = {};
    for (const [key, h, a] of pairs) {
      const hv = stat(cells, h), av = stat(cells, a);
      if (hv !== undefined && av !== undefined) { home_[key] = hv; away_[key] = av; }
    }
    const goals = { home: Number(cells[idx.fthg]), away: Number(cells[idx.ftag]), homeHt: stat(cells, "HTHG"), awayHt: stat(cells, "HTAG") };
    if (!Number.isFinite(goals.home) || !Number.isFinite(goals.away)) continue;
    out.push({ league, date, home: cells[idx.home]!, away: cells[idx.away]!, home_, away_, goals });
  }
  return out;
}

function distance(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j += 1) dp[0]![j] = j;
  for (let i = 1; i <= a.length; i += 1) for (let j = 1; j <= b.length; j += 1) {
    dp[i]![j] = Math.min(dp[i - 1]![j]! + 1, dp[i]![j - 1]! + 1, dp[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
  }
  return dp[a.length]![b.length]!;
}

/** Finds the CSV spelling of a team (e.g. "Espanol" for Nesine's "Espanyol"); null when absent or ambiguous. */
/** Spellings Nesine uses that no generic rule can map to football-data's names (found by checking the live fixture list). */
const CSV_ALIASES: Record<string, string[]> = {
  "nottingham f": ["Nott'm Forest"], "man utd": ["Man United"], "man city": ["Man City"], "g furth": ["Greuther Furth"],
  "v entella": ["Virtus Entella", "Entella"], "n madeira": ["Nacional"], "m gladbach": ["M'gladbach"], "b monchengladbach": ["M'gladbach"],
  "atl madrid": ["Ath Madrid"], "ath bilbao": ["Ath Bilbao"], "r sociedad": ["Sociedad"], "betis": ["Betis"],
};

export function findCsvTeamName(query: string, names: Iterable<string>): string | null {
  const q = normalize(query);
  const all = [...new Set(names)];
  for (const alias of CSV_ALIASES[q] ?? []) {
    const hit = all.find(n => normalize(n) === normalize(alias));
    if (hit) return hit;
  }
  const strict = all.filter(n => sameTeam(normalize(n), q));
  if (strict.length === 1) return strict[0]!;
  const exact = strict.find(n => normalize(n) === q);
  if (exact) return exact;
  if (strict.length > 1) return null;
  const compact = q.replace(/ /g, "");
  if (compact.length < 6) return null;
  const close = all.filter(n => { const c = normalize(n).replace(/ /g, ""); return c.length >= 6 && distance(c, compact) <= 2; });
  return close.length === 1 ? close[0]! : null;
}

export interface MatchStatLine {
  /** Which finished match was matched, for display: "Home – Away · dd.mm.yyyy". */
  matchedAs?: string;
  offsidesHome?: number; offsidesAway?: number;
  cornersHome: number; cornersAway: number; shotsHome: number; shotsAway: number;
  shotsOnTargetHome?: number; shotsOnTargetAway?: number;
  yellowHome?: number; yellowAway?: number; redHome?: number; redAway?: number;
}

export function createFootballDataSource(options: FootballDataOptions = {}) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? Date.now;
  const leagues = options.leagues ?? FOOTBALL_DATA_LEAGUES;
  const perTeam = options.perTeam ?? 5;
  const baseUrl = options.baseUrl ?? "https://www.football-data.co.uk/mmz4281";
  let cache: { at: number; matches: CsvMatch[]; failed: number } | null = null;
  let loading: Promise<{ at: number; matches: CsvMatch[]; failed: number }> | null = null;

  async function load(): Promise<{ at: number; matches: CsvMatch[]; failed: number }> {
    if (cache && now() - cache.at < TTL_MS) return cache;
    if (loading) return loading;
    loading = (async () => {
      const season = seasonCode(now());
      let failed = 0;
      const files = await Promise.all(leagues.map(async code => {
        try {
          const res = await fetchImpl(baseUrl + "/" + season + "/" + code + ".csv", { signal: AbortSignal.timeout(15_000) });
          if (!res.ok) { failed += 1; return []; }
          return parseFootballDataCsv(code, await res.text());
        } catch { failed += 1; return []; }
      }));
      cache = { at: now(), matches: files.flat(), failed };
      return cache;
    })().finally(() => { loading = null; });
    return loading;
  }

  async function recentStats(teamName: string): Promise<TeamRecentStats> {
    const data = await load();
    const notes: string[] = [];
    if (!data.matches.length) return { rows: [], notes: ["csv_alinamadi"] };
    const names = new Set<string>();
    for (const m of data.matches) { names.add(m.home); names.add(m.away); }
    const csvName = findCsvTeamName(teamName, names);
    if (!csvName) return { rows: [], notes: ["csv_takim_yok"] };
    const rows: TeamMatchStat[] = data.matches
      .filter(m => m.home === csvName || m.away === csvName)
      .sort((a, b) => b.date - a.date)
      .slice(0, perTeam)
      .flatMap(m => {
        const isHome = m.home === csvName;
        const own = isHome ? m.home_ : m.away_, opp = isHome ? m.away_ : m.home_;
        if (own.corners === undefined || own.shots === undefined) return [];
        return [{ fixtureId: m.date, kickoff: new Date(m.date).toISOString(), for: own, against: opp }];
      });
    if (!rows.length) notes.push("csv_istatistik_yok");
    return { rows, notes };
  }

  /** Finished-match statistics (corners, cards, shots) for settling coupons; null when the match is not in the CSV files (yet). */
  async function findMatchStats(homeTeam: string, awayTeam: string, kickoffMs: number): Promise<MatchStatLine | null> {
    const data = await load();
    const names = new Set<string>();
    for (const m of data.matches) { names.add(m.home); names.add(m.away); }
    const home = findCsvTeamName(homeTeam, names), away = findCsvTeamName(awayTeam, names);
    if (!home || !away) return null;
    const hit = data.matches.find(m => m.home === home && m.away === away && Math.abs(m.date - kickoffMs) <= 2 * 86_400_000);
    if (!hit || hit.home_.corners === undefined || hit.home_.shots === undefined) return null;
    const h = hit.home_, a = hit.away_;
    const d = new Date(hit.date);
    return {
      matchedAs: hit.home + " – " + hit.away + " · " + String(d.getUTCDate()).padStart(2, "0") + "." + String(d.getUTCMonth() + 1).padStart(2, "0") + "." + d.getUTCFullYear(),
      cornersHome: h.corners!, cornersAway: a.corners!, shotsHome: h.shots!, shotsAway: a.shots!,
      ...(h.shotsOnTarget !== undefined && a.shotsOnTarget !== undefined ? { shotsOnTargetHome: h.shotsOnTarget, shotsOnTargetAway: a.shotsOnTarget } : {}),
      ...(h.yellow !== undefined && a.yellow !== undefined ? { yellowHome: h.yellow, yellowAway: a.yellow, redHome: h.red ?? 0, redAway: a.red ?? 0 } : {}),
    };
  }

  /** Rows carry the clicked fixture's competition name: the goal model only compares matches of the same competition label. */
  /** Last finished matches (with goals and half-time goals) of the two clicked teams, written with the clicked teams' own spelling. */
  async function recentGoalMatches(homeTeam: string, awayTeam: string, competition: string, perTeamLimit = 12): Promise<HistoricalTeamMatch[]> {
    const data = await load();
    const names = new Set<string>();
    for (const m of data.matches) { names.add(m.home); names.add(m.away); }
    const wanted = [[homeTeam, findCsvTeamName(homeTeam, names)], [awayTeam, findCsvTeamName(awayTeam, names)]] as const;
    const seen = new Set<string>();
    const out: HistoricalTeamMatch[] = [];
    for (const [label, csvName] of wanted) {
      if (!csvName) continue;
      const rows = data.matches.filter(m => m.home === csvName || m.away === csvName).sort((a, b) => b.date - a.date).slice(0, perTeamLimit);
      for (const m of rows) {
        const id = "fd-" + m.league + "-" + m.date + "-" + m.home + "-" + m.away;
        if (seen.has(id)) continue;
        seen.add(id);
        const rename = (name: string) => (name === wanted[0][1] ? homeTeam : name === wanted[1][1] ? awayTeam : name);
        out.push({
          status: "completed", matchId: id, competition, kickoff: new Date(m.date).toISOString(),
          homeTeam: rename(m.home), awayTeam: rename(m.away), homeGoals: m.goals.home, awayGoals: m.goals.away,
          ...(m.goals.homeHt !== undefined && m.goals.awayHt !== undefined ? { homeFirstHalfGoals: m.goals.homeHt, awayFirstHalfGoals: m.goals.awayHt } : {}),
        });
      }
    }
    return out;
  }

  return { recentStats, findMatchStats, recentGoalMatches, remainingRequests: () => null as number | null };
}

/** Uses the first source that returns enough matches for a team. */
export function combineStatSources(sources: Array<{ name: string; source: { recentStats: (team: string) => Promise<TeamRecentStats>; remainingRequests: () => number | null; findMatchStats?: (home: string, away: string, kickoffMs: number) => Promise<MatchStatLine | null> } }>) {
  return {
    /** First source that knows the match wins. Offsides exist only in API-Football, so when they are wanted and missing the next source adds them. */
    async findMatchStats(home: string, away: string, kickoffMs: number, wantOffsides = false): Promise<MatchStatLine | null> {
      let found: MatchStatLine | null = null;
      for (const { source } of sources) {
        if (found && (!wantOffsides || found.offsidesHome !== undefined)) break;
        const next: MatchStatLine | null | undefined = await source.findMatchStats?.(home, away, kickoffMs);
        if (!next) continue;
        if (!found) { found = next; continue; }
        if (next.offsidesHome !== undefined && next.offsidesAway !== undefined) found = { ...found, offsidesHome: next.offsidesHome, offsidesAway: next.offsidesAway };
      }
      return found;
    },
    async recentStats(team: string): Promise<TeamRecentStats> {
      const notes: string[] = [];
      let best: TeamRecentStats = { rows: [], notes };
      for (const { name, source } of sources) {
        const result = await source.recentStats(team);
        notes.push(...result.notes.map(n => name + ":" + n));
        if (result.rows.length > best.rows.length) best = { rows: result.rows, notes };
        if (result.rows.length >= 3) break;
      }
      return { rows: best.rows, notes };
    },
    remainingRequests: () => sources.map(s => s.source.remainingRequests()).find(v => v !== null) ?? null,
  };
}
