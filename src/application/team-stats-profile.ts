import type { NesineFixture } from "../domain/matches/match-identity.js";
import type { CornerProfile } from "../domain/bot-picks/bot-picks.js";
import type { TeamMatchStat, TeamRecentStats } from "../domain/matches/api-football-source.js";
import type { CornerResult } from "./corner-profile.js";

/** Nesine plays "Kart Puanı", not card counts: yellow = 1 point, red = 2 points (rule taken from third-party iddaa guides, not verified on Nesine itself). */
const MIN_SAMPLES = 3;
const DEADLINE_MS = 30_000;

function profile(home: TeamMatchStat[], away: TeamMatchStat[], read: (side: Record<string, number>) => number | undefined): CornerProfile | null {
  const collect = (rows: TeamMatchStat[]) => rows.flatMap(r => {
    const f = read(r.for), a = read(r.against);
    return f === undefined || a === undefined ? [] : [{ f, a }];
  });
  const h = collect(home), w = collect(away);
  if (h.length < MIN_SAMPLES || w.length < MIN_SAMPLES) return null;
  const avg = (rows: Array<{ f: number; a: number }>, k: "f" | "a") => rows.reduce((t, r) => t + r[k], 0) / rows.length;
  const r1 = (x: number) => Math.round(x * 100) / 100;
  const homeFor = avg(h, "f"), homeAgainst = avg(h, "a"), awayFor = avg(w, "f"), awayAgainst = avg(w, "a");
  return {
    homeSample: h.length, awaySample: w.length,
    homeFor: r1(homeFor), homeAgainst: r1(homeAgainst), awayFor: r1(awayFor), awayAgainst: r1(awayAgainst),
    expectedTotal: r1((homeFor + awayAgainst) / 2 + (awayFor + homeAgainst) / 2),
  };
}

/** Corner, card and shot averages from each team's last finished matches (any competition), via the statistics API. */
export async function loadTeamStatsProfiles(
  fixture: NesineFixture,
  source: { recentStats: (team: string) => Promise<TeamRecentStats>; remainingRequests: () => number | null },
): Promise<CornerResult> {
  const empty = (note: string): TeamRecentStats => ({ rows: [], notes: [note] });
  const withDeadline = (work: Promise<TeamRecentStats>): Promise<TeamRecentStats> => new Promise(resolve => {
    const timer = setTimeout(() => resolve(empty("zaman_asimi")), DEADLINE_MS);
    work.then(value => { clearTimeout(timer); resolve(value); }, () => { clearTimeout(timer); resolve(empty("kaynak_hatasi")); });
  });
  const [home, away] = await Promise.all([
    withDeadline(source.recentStats(fixture.homeTeam)),
    withDeadline(source.recentStats(fixture.awayTeam)),
  ]);
  const notes = [...new Set([...home.notes, ...away.notes])];
  const left = source.remainingRequests();
  const diagnostics = "kaynak=football-data/api-football, maç=" + home.rows.length + "+" + away.rows.length +
    (left === null ? "" : ", kalan_istek=" + left) + (notes.length ? ", sebep=" + notes.join("/") : "");
  const num = (v: number | undefined) => v;
  return {
    diagnostics,
    profile: profile(home.rows, away.rows, s => num(s.corners)),
    cards: profile(home.rows, away.rows, s => (s.yellow === undefined && s.red === undefined ? undefined : (s.yellow ?? 0) + 2 * (s.red ?? 0))),
    shots: profile(home.rows, away.rows, s => num(s.shots)),
    shotsOnTarget: profile(home.rows, away.rows, s => num(s.shotsOnTarget)),
    offsides: profile(home.rows, away.rows, s => num(s.offsides)),
  };
}
