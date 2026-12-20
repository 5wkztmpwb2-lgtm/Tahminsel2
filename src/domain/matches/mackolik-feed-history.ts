import type { HistoricalTeamMatch } from "../analysis/historical-profile.js";
import type { NesineFixture } from "./match-identity.js";
import { parseMackolikFinishedScore } from "./mackolik-public-source.js";

const FEED_URL = "https://vd.mackolik.com/livedata";
const REQUEST_TIMEOUT_MS = 12_000;
const DEFAULT_DAYS = 84;
const STEP_DAYS = 7;
const ENOUGH_MATCHES = 6;
const ENOUGH_PER_VENUE = 3;
const CONCURRENCY = 7;
const MAX_LOAD_MS = 15_000; // stop early and use what is loaded (days stay cached, so the next click starts further ahead); must stay below the 20 s analysis deadline
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;

interface FinishedRow {
  matchId: string;
  homeTeam: string;
  awayTeam: string;
  league: string;
  country: string;
  kickoff: string;
  homeGoals: number;
  awayGoals: number;
  homeFirstHalfGoals: number;
  awayFirstHalfGoals: number;
}

export interface FeedHistoryOptions {
  fetchImpl?: typeof fetch;
  now?: () => Date;
  days?: number;
}

export function normalize(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .toLocaleLowerCase("tr-TR").replace(/ı/g, "i")
    .replace(/\b(football club|fc|cf|ud|cd|sad|afc|fk|sk)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}

/** Does the compact abbreviation (e.g. "psg") spell out the words, taking either a whole word or just its first letter each time? */
function abbreviates(abbr: string, words: string[]): boolean {
  const go = (i: number, pos: number): boolean => {
    if (i === words.length) return pos === abbr.length;
    const w = words[i]!;
    if (abbr[pos] === w[0] && go(i + 1, pos + 1)) return true;
    return abbr.startsWith(w, pos) && go(i + 1, pos + w.length);
  };
  return go(0, 0);
}

/**
 * A team name matches when all words of the shorter name appear in the longer one, when each of its words is
 * the start of one of the longer name's words ("Man City" / "Manchester City"), or when it is an abbreviation
 * of it ("PSG" / "Paris Saint Germain" / "Paris SG").
 */
const SQUAD_TOKENS = new Set(["u16", "u17", "u18", "u19", "u20", "u21", "u23", "b", "ii", "iii", "2", "reserves", "yedek", "kadin", "women", "w", "youth"]);
/** Youth, reserve and women's sides share a club's name but are different teams. */
const squadOf = (name: string) => {
  const words = name.split(" ");
  // "B." as an initial ("B. Dortmund") is not a reserve side; only a trailing marker is.
  return words.filter((t, i) => SQUAD_TOKENS.has(t) && (t.length > 1 ? true : i === words.length - 1 && words.length > 1)).sort().join(" ");
};

export function sameTeam(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  if (squadOf(a) !== squadOf(b)) return false;
  const x = a.split(" "), y = b.split(" ");
  const [small, large] = x.length <= y.length ? [x, y] : [y, x];
  const largeSet = new Set(large);
  if (small.every(word => largeSet.has(word))) return true;
  const minPrefix = small.length === 1 ? 5 : 1;
  const exact = small.filter(word => largeSet.has(word)).length;
  if ((small.length === 1 || exact >= 1) && small.every(word => largeSet.has(word) || (word.length >= minPrefix && large.some(l => l.startsWith(word))))) return true;
  if (small.length === 1 && small[0]!.length >= 2 && small[0]!.length <= 5 && large.length >= 2) {
    return abbreviates(small[0]!, large);
  }
  return false;
}

function istanbulDate(ms: number): string {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Istanbul", day: "2-digit", month: "2-digit", year: "numeric" })
    .formatToParts(new Date(ms));
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? "";
  return get("day") + "/" + get("month") + "/" + get("year");
}

function rowKickoff(date: unknown, time: unknown): string | null {
  const d = String(date ?? "").match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  const t = String(time ?? "").match(/^(\d{1,2}):(\d{2})$/);
  if (!d || !t) return null;
  const parsed = new Date(d[3] + "-" + d[2] + "-" + d[1] + "T" + t[1]!.padStart(2, "0") + ":" + t[2] + ":00+03:00");
  return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : null;
}

function reduceRows(rows: unknown[]): FinishedRow[] {
  const out: FinishedRow[] = [];
  for (const row of rows) {
    const score = parseMackolikFinishedScore(row);
    if (!score || !Array.isArray(row)) continue;
    const group = Array.isArray(row[36]) ? row[36] as unknown[] : [];
    const kickoff = rowKickoff(row[35], row[16]);
    const matchId = String(row[0] ?? "").trim();
    const homeTeam = String(row[2] ?? "").trim();
    const awayTeam = String(row[4] ?? "").trim();
    const league = String(group[3] ?? "").trim();
    if (!kickoff || !matchId || !homeTeam || !awayTeam || !league) continue;
    out.push({
      matchId, homeTeam, awayTeam, league, country: String(group[1] ?? "").trim(), kickoff,
      homeGoals: score.homeFullTime, awayGoals: score.awayFullTime,
      homeFirstHalfGoals: score.homeFirstHalf, awayFirstHalfGoals: score.awayFirstHalf,
    });
  }
  return out;
}

/**
 * Builds a team's recent history from Maçkolik's public daily result feed (the
 * statistics pages are not reachable from servers). Per clicked match it reads the
 * last N days' feeds, keeps only finished rows in memory (cached for a few hours),
 * and returns the finished matches of the clicked match's league. Nothing is stored.
 */
export function createFeedHistoryLoader(options: FeedHistoryOptions = {}) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? (() => new Date());
  const days = options.days ?? DEFAULT_DAYS;
  const cache = new Map<string, { at: number; rows: Promise<FinishedRow[]> }>();
  /** Original Maçkolik team names per match id (needed to build the statistics page URL). */
  const originalNames = new Map<string, { homeTeam: string; awayTeam: string }>();

  function rowsForDate(date: string): Promise<FinishedRow[]> {
    const hit = cache.get(date);
    if (hit && now().getTime() - hit.at < CACHE_TTL_MS) return hit.rows;
    const request = (async () => {
      const response = await fetchImpl(FEED_URL + "?date=" + encodeURIComponent(date) + "&_=" + now().getTime(), {
        headers: { Accept: "application/json", "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8" },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!response.ok) throw new Error("feed_http_" + response.status);
      const payload = await response.json() as { m?: unknown[] };
      return reduceRows(Array.isArray(payload?.m) ? payload.m : []);
    })();
    cache.set(date, { at: now().getTime(), rows: request });
    request.catch(() => { if (cache.get(date)?.rows === request) cache.delete(date); });
    return request;
  }

  async function loadHistoricalMatches(fixture: NesineFixture): Promise<HistoricalTeamMatch[]> {
    const home = normalize(fixture.homeTeam);
    const away = normalize(fixture.awayTeam);
    const nowMs = now().getTime();
    // Read the feed backwards one week at a time and stop as soon as both clicked
    // teams have enough matches (at least 6, with 3 at home and 3 away). This keeps
    // the number of requests per click as small as the data allows.
    const all: FinishedRow[] = [];
    const involves = (r: FinishedRow, team: string, side: "home" | "away" | "any") => {
      const h = sameTeam(normalize(r.homeTeam), team), a = sameTeam(normalize(r.awayTeam), team);
      return side === "home" ? h : side === "away" ? a : h || a;
    };
    const enough = () => {
      const pool = all;
      return [home, away].every(team =>
        pool.filter(r => involves(r, team, "any")).length >= ENOUGH_MATCHES &&
        pool.filter(r => involves(r, team, team === home ? "home" : "away")).length >= ENOUGH_PER_VENUE &&
        pool.filter(r => involves(r, team, team === home ? "away" : "home")).length >= ENOUGH_PER_VENUE);
    };
    const loadStarted = Date.now();
    for (let offset = 1; offset <= days; offset += STEP_DAYS) {
      if (offset > 1 && Date.now() - loadStarted > MAX_LOAD_MS) break;
      const dates: string[] = [];
      for (let i = offset; i < offset + STEP_DAYS && i <= days; i += 1) dates.push(istanbulDate(nowMs - i * 24 * 60 * 60 * 1000));
      for (let i = 0; i < dates.length; i += CONCURRENCY) {
        const batch = await Promise.all(dates.slice(i, i + CONCURRENCY).map(d => rowsForDate(d).catch(() => [] as FinishedRow[])));
        all.push(...batch.flat());
      }
      if (enough()) break;
      // Teams with no match at all in the first four weeks are not playing; do not scan further.
      if (offset >= 22 && !all.some(r => involves(r, home, "any") || involves(r, away, "any"))) break;
    }

    // The clicked match's league is taken from the most recent row of either team.
    const teamRows = all.filter(r => [home, away].some(t => sameTeam(normalize(r.homeTeam), t) || sameTeam(normalize(r.awayTeam), t)));
    const latest = [...teamRows].sort((a, b) => Date.parse(b.kickoff) - Date.parse(a.kickoff))[0];
    if (!latest) return [];
    const homeLeagueRow = teamRows.find(r => sameTeam(normalize(r.homeTeam), home) || sameTeam(normalize(r.awayTeam), home));
    const league = (homeLeagueRow ?? latest);
    // Rename the two clicked teams to the Nesine names so the profile builder finds them.
    const rename = (name: string) => {
      const key = normalize(name);
      if (sameTeam(key, home)) return fixture.homeTeam;
      if (sameTeam(key, away)) return fixture.awayTeam;
      return name;
    };
    const seen = new Set<string>();
    const pool: FinishedRow[] = [];
    for (const r of all) {
      const inLeague = r.league === league.league && r.country === league.country;
      const clickedTeam = involves(r, home, "any") || involves(r, away, "any");
      if (!(inLeague || clickedTeam) || seen.has(r.matchId)) continue;
      seen.add(r.matchId);
      pool.push(r);
    }
    // Opponent strength (0-100) = the opponent's points per match inside this window
    // and league, scaled so 3 points/match = 100. Computed here from the same feed.
    const points = new Map<string, { pts: number; n: number }>();
    const addPoints = (team: string, pts: number) => {
      const key = normalize(team);
      const entry = points.get(key) ?? { pts: 0, n: 0 };
      entry.pts += pts; entry.n += 1; points.set(key, entry);
    };
    for (const r of pool) {
      addPoints(r.homeTeam, r.homeGoals > r.awayGoals ? 3 : r.homeGoals === r.awayGoals ? 1 : 0);
      addPoints(r.awayTeam, r.awayGoals > r.homeGoals ? 3 : r.homeGoals === r.awayGoals ? 1 : 0);
    }
    const strength = (team: string) => {
      const entry = points.get(normalize(team));
      return entry && entry.n > 0 ? Math.round((entry.pts / entry.n) / 3 * 1000) / 10 : undefined;
    };
    const result: HistoricalTeamMatch[] = [];
    for (const r of pool) {
      const homeStrength = strength(r.homeTeam), awayStrength = strength(r.awayTeam);
      originalNames.set(r.matchId, { homeTeam: r.homeTeam, awayTeam: r.awayTeam });
      result.push({
        status: "completed", matchId: r.matchId, competition: fixture.competition, kickoff: r.kickoff,
        homeTeam: rename(r.homeTeam), awayTeam: rename(r.awayTeam),
        homeGoals: r.homeGoals, awayGoals: r.awayGoals,
        homeFirstHalfGoals: r.homeFirstHalfGoals, awayFirstHalfGoals: r.awayFirstHalfGoals,
        ...(awayStrength === undefined ? {} : { homeOpponentStrength: awayStrength }),
        ...(homeStrength === undefined ? {} : { awayOpponentStrength: homeStrength }),
      });
    }
    return result;
  }
  return Object.assign(loadHistoricalMatches, {
    originalNames: (matchId: string) => originalNames.get(matchId),
  });
}
