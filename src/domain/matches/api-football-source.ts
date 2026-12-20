import type { MatchStatLine } from "./football-data-source.js";
import { normalize, sameTeam } from "./mackolik-feed-history.js";

/**
 * Optional match-statistics source (API-Football, free plan = 100 requests/day). It is only used when the
 * owner configures an API key; without a key the rest of the app is unaffected.
 */
export interface TeamMatchStat {
  fixtureId: number;
  kickoff: string;
  for: Record<string, number>;
  against: Record<string, number>;
}

export interface TeamRecentStats {
  rows: TeamMatchStat[];
  notes: string[];
}

export interface ApiFootballOptions {
  apiKey: string;
  fetchImpl?: typeof fetch;
  baseUrl?: string;
  now?: () => number;
  perTeam?: number;
}

const STAT_KEYS: Record<string, string> = {
  "Corner Kicks": "corners",
  "Total Shots": "shots",
  "Shots on Goal": "shotsOnTarget",
  "Yellow Cards": "yellow",
  "Red Cards": "red",
  "Fouls": "fouls",
  "Offsides": "offsides",
};
const DAY_MS = 24 * 60 * 60 * 1000;

export function createApiFootballSource(options: ApiFootballOptions) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const baseUrl = options.baseUrl ?? "https://v3.football.api-sports.io";
  const now = options.now ?? Date.now;
  const perTeam = options.perTeam ?? 4;
  const teamIds = new Map<string, number | null>();
  const statCache = new Map<number, { at: number; value: Record<number, Record<string, number>> | null }>();
  const recentCache = new Map<number, { at: number; rows: TeamMatchStat[] }>();
  let remaining: number | null = null;
  let blockedUntil = 0;

  async function call(path: string): Promise<{ data: any | null; note?: string }> {
    if (now() < blockedUntil) return { data: null, note: "api_limit_bekleniyor" };
    let response: Response;
    try {
      response = await fetchImpl(baseUrl + path, { headers: { "x-apisports-key": options.apiKey }, signal: AbortSignal.timeout(12_000) });
    } catch { return { data: null, note: "api_ag_hatasi" }; }
    const left = Number(response.headers.get("x-ratelimit-requests-remaining"));
    if (Number.isFinite(left) && response.headers.get("x-ratelimit-requests-remaining") !== null) remaining = left;
    if (response.status === 429) { blockedUntil = now() + 65_000; return { data: null, note: "api_429_limit" }; }
    if (!response.ok) return { data: null, note: "api_http_" + response.status };
    let json: any;
    try { json = await response.json(); } catch { return { data: null, note: "api_gecersiz_yanit" }; }
    const errors = json?.errors;
    const hasErrors = Array.isArray(errors) ? errors.length > 0 : errors && typeof errors === "object" && Object.keys(errors).length > 0;
    if (hasErrors) {
      const text = JSON.stringify(errors).slice(0, 120);
      if (/rate|limit|request/i.test(text)) blockedUntil = now() + (remaining === 0 ? 60 * 60_000 : 65_000);
      return { data: null, note: "api_hata:" + text };
    }
    return { data: json };
  }

  async function findTeamId(name: string, notes: string[]): Promise<number | null> {
    const key = normalize(name);
    if (teamIds.has(key)) return teamIds.get(key) ?? null;
    const words = key.split(" ").filter(w => w.length >= 3).sort((a, b) => b.length - a.length);
    const queries = [...new Set([key, ...words])].slice(0, 2);
    for (const q of queries) {
      if (q.length < 3) continue;
      const { data, note } = await call("/teams?search=" + encodeURIComponent(q));
      if (note) { notes.push(note); return null; }
      const candidates = (data?.response ?? []) as Array<{ team: { id: number; name: string; national: boolean } }>;
      const matches = candidates.filter(c => !c.team.national && sameTeam(normalize(c.team.name), key));
      const exact = matches.find(c => normalize(c.team.name) === key) ?? matches[0];
      if (exact) { teamIds.set(key, exact.team.id); return exact.team.id; }
    }
    notes.push("takim_bulunamadi");
    teamIds.set(key, null);
    return null;
  }

  async function fixtureStats(fixtureId: number, notes: string[]): Promise<Record<number, Record<string, number>> | null> {
    const hit = statCache.get(fixtureId);
    if (hit && now() - hit.at < 7 * DAY_MS && hit.value) return hit.value;
    const { data, note } = await call("/fixtures/statistics?fixture=" + fixtureId);
    if (note) { notes.push(note); return null; }
    const byTeam: Record<number, Record<string, number>> = {};
    for (const entry of (data?.response ?? []) as Array<{ team: { id: number }; statistics: Array<{ type: string; value: unknown }> }>) {
      const stats: Record<string, number> = {};
      for (const s of entry.statistics ?? []) {
        const key = STAT_KEYS[s.type];
        if (!key) continue;
        const value = s.value === null || s.value === undefined ? 0 : Number(s.value);
        if (Number.isFinite(value)) stats[key] = value;
      }
      byTeam[entry.team.id] = stats;
    }
    const value = Object.keys(byTeam).length === 2 ? byTeam : null;
    if (!value) notes.push("istatistik_yok");
    statCache.set(fixtureId, { at: now(), value });
    return value;
  }

  async function recentStats(teamName: string): Promise<TeamRecentStats> {
    const notes: string[] = [];
    const id = await findTeamId(teamName, notes);
    if (id === null) return { rows: [], notes };
    const cached = recentCache.get(id);
    if (cached && now() - cached.at < 12 * 60 * 60 * 1000) return { rows: cached.rows, notes };
    const { data, note } = await call("/fixtures?team=" + id + "&last=" + perTeam);
    if (note) { notes.push(note); return { rows: [], notes }; }
    const fixtures = (data?.response ?? []) as Array<{ fixture: { id: number; date: string }; teams: { home: { id: number }; away: { id: number } } }>;
    if (!fixtures.length) notes.push("mac_yok");
    const rows: TeamMatchStat[] = [];
    for (const f of fixtures) {
      const stats = await fixtureStats(f.fixture.id, notes);
      if (!stats) { if (now() < blockedUntil) break; continue; }
      const other = f.teams.home.id === id ? f.teams.away.id : f.teams.home.id;
      if (!stats[id] || !stats[other]) continue;
      rows.push({ fixtureId: f.fixture.id, kickoff: f.fixture.date, for: stats[id]!, against: stats[other]! });
    }
    if (rows.length) recentCache.set(id, { at: now(), rows });
    return { rows, notes };
  }

  /** Statistics of one finished match (corners, shots, cards, offsides) for settling coupons. Two requests: fixtures of that team and day, then the statistics. */
  async function findMatchStats(homeTeam: string, awayTeam: string, kickoffMs: number): Promise<MatchStatLine | null> {
    const notes: string[] = [];
    const homeId = await findTeamId(homeTeam, notes);
    if (!homeId) return null;
    const date = new Date(kickoffMs).toISOString().slice(0, 10);
    const { data, note } = await call("/fixtures?team=" + homeId + "&date=" + date);
    if (note) return null;
    const list = (data?.response ?? []) as Array<{ fixture: { id: number; status: { short: string } }; teams: { home: { id: number; name: string }; away: { id: number; name: string } } }>;
    const hit = list.find(x => x.teams.home.id === homeId && ["FT", "AET", "PEN"].includes(x.fixture.status.short) && sameTeam(normalize(x.teams.away.name), normalize(awayTeam)));
    if (!hit) return null;
    const byTeam = await fixtureStats(hit.fixture.id, notes);
    const h = byTeam?.[hit.teams.home.id], a = byTeam?.[hit.teams.away.id];
    if (!h || !a || h.corners === undefined || a.corners === undefined) return null;
    const d = new Date(kickoffMs);
    return {
      matchedAs: hit.teams.home.name + " – " + hit.teams.away.name + " · " + String(d.getUTCDate()).padStart(2, "0") + "." + String(d.getUTCMonth() + 1).padStart(2, "0") + "." + d.getUTCFullYear(),
      cornersHome: h.corners, cornersAway: a.corners, shotsHome: h.shots ?? 0, shotsAway: a.shots ?? 0,
      ...(h.shotsOnTarget !== undefined && a.shotsOnTarget !== undefined ? { shotsOnTargetHome: h.shotsOnTarget, shotsOnTargetAway: a.shotsOnTarget } : {}),
      ...(h.yellow !== undefined && a.yellow !== undefined ? { yellowHome: h.yellow, yellowAway: a.yellow, redHome: h.red ?? 0, redAway: a.red ?? 0 } : {}),
      ...(h.offsides !== undefined && a.offsides !== undefined ? { offsidesHome: h.offsides, offsidesAway: a.offsides } : {}),
    };
  }

  return { recentStats, findMatchStats, remainingRequests: () => remaining };
}
