import type { HistoricalTeamMatch } from "../domain/analysis/historical-profile.js";
import type { NesineFixture } from "../domain/matches/match-identity.js";
import type { CornerProfile } from "../domain/bot-picks/bot-picks.js";

export interface CornerDeps {
  originalNames: (matchId: string) => { homeTeam: string; awayTeam: string } | undefined;
  fetchPastMatchStatistics: (home: string, away: string, matchId: string) => Promise<{
    publiclyAccessible: boolean; statistics: Array<{ key: string; value: number; period: string }>; detail?: string;
  }>;
}

const PER_TEAM = 5;
const MIN_SAMPLES = 3;
const cache = new Map<string, { at: number; value: { home: number; away: number } | null }>();
const CACHE_TTL_MS = 12 * 60 * 60 * 1000;

async function cornersOf(deps: CornerDeps, match: HistoricalTeamMatch, nowMs: number, state: { blocked: boolean; notes: string[]; attempts: number }) {
  const id = String(match.matchId);
  const hit = cache.get(id);
  if (hit && nowMs - hit.at < CACHE_TTL_MS && hit.value) return hit.value;
  if (state.blocked) return null;
  const names = deps.originalNames(id);
  if (!names) { state.notes.push("isim_yok"); return null; }
  state.attempts += 1;
  const response = await deps.fetchPastMatchStatistics(names.homeTeam, names.awayTeam, id).catch(() => null);
  if (!response || !response.publiclyAccessible) { state.blocked = true; state.notes.push(response?.detail ?? "hata"); return null; }
  const pick = (key: string) => response.statistics.find(s => s.key === key && s.period === "match")?.value;
  const home = pick("corners_home"), away = pick("corners_away");
  const value = typeof home === "number" && typeof away === "number" ? { home, away } : null;
  if (!value) state.notes.push("korner_satiri_yok");
  if (value) cache.set(id, { at: nowMs, value });
  return value;
}

/**
 * Corner averages from each clicked team's last finished matches (one public statistics page per match,
 * fetched one by one for the clicked match only; stops at the first refused page, no workaround).
 */
export interface CornerResult { profile: CornerProfile | null; diagnostics: string; cards?: CornerProfile | null; shots?: CornerProfile | null; shotsOnTarget?: CornerProfile | null; offsides?: CornerProfile | null }

export async function loadCornerProfile(
  fixture: NesineFixture, matches: HistoricalTeamMatch[], deps: CornerDeps, nowMs = Date.now(),
): Promise<CornerResult> {
  const recent = (team: string) => matches
    .filter(m => m.status === "completed" && (m.homeTeam === team || m.awayTeam === team))
    .sort((a, b) => Date.parse(b.kickoff) - Date.parse(a.kickoff))
    .slice(0, PER_TEAM);
  const state = { blocked: false, notes: [] as string[], attempts: 0 };
  const collect = async (team: string) => {
    const rows: Array<{ for: number; against: number }> = [];
    for (const match of recent(team)) {
      const c = await cornersOf(deps, match, nowMs, state);
      if (!c) { if (state.blocked) break; continue; }
      rows.push(match.homeTeam === team ? { for: c.home, against: c.away } : { for: c.away, against: c.home });
    }
    return rows;
  };
  const home = await collect(fixture.homeTeam);
  const away = await collect(fixture.awayTeam);
  const diagnostics = "maç=" + recent(fixture.homeTeam).length + "+" + recent(fixture.awayTeam).length +
    ", istek=" + state.attempts + ", korner=" + home.length + "+" + away.length + (state.notes.length ? ", sebep=" + [...new Set(state.notes)].join("/") : "");
  if (home.length < MIN_SAMPLES || away.length < MIN_SAMPLES) return { profile: null, diagnostics };
  const avg = (rows: Array<{ for: number; against: number }>, k: "for" | "against") => rows.reduce((s, r) => s + r[k], 0) / rows.length;
  const homeFor = avg(home, "for"), homeAgainst = avg(home, "against");
  const awayFor = avg(away, "for"), awayAgainst = avg(away, "against");
  const r1 = (x: number) => Math.round(x * 100) / 100;
  // Expected corners per side: mean of what the team wins and what the opponent concedes.
  const expectedTotal = (homeFor + awayAgainst) / 2 + (awayFor + homeAgainst) / 2;
  return { diagnostics, profile: {
    homeSample: home.length, awaySample: away.length,
    homeFor: r1(homeFor), homeAgainst: r1(homeAgainst), awayFor: r1(awayFor), awayAgainst: r1(awayAgainst),
    expectedTotal: r1(expectedTotal),
  } };
}
