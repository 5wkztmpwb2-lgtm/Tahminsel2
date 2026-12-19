import { createNesinePublicFixtureSource } from "../src/domain/matches/nesine-public-fixture-source.js";
import { findCsvTeamName, FOOTBALL_DATA_LEAGUES, parseFootballDataCsv } from "../src/domain/matches/football-data-source.js";

const fixtures = await createNesinePublicFixtureSource().loadUpcomingFixtures();
const csvByLeague = new Map<string, Set<string>>();
for (const lg of FOOTBALL_DATA_LEAGUES) {
  const r = await fetch(`https://www.football-data.co.uk/mmz4281/2627/${lg}.csv`);
  if (!r.ok) continue;
  const names = new Set<string>();
  for (const m of parseFootballDataCsv(lg, await r.text())) { names.add(m.home); names.add(m.away); }
  csvByLeague.set(lg, names);
}
const all = new Set([...csvByLeague.values()].flatMap(s => [...s]));
const covered = /bundesliga|premier|championship|süper lig|super lig|la liga|serie a|serie b|ligue 1|ligue 2|eredivisie|portekiz|belçika|belcika|yunanistan|iskoçya|iskocya|league one|league two/i;
const comps = new Map<string, { ok: number; miss: Set<string> }>();
for (const f of fixtures) {
  if (!covered.test(f.competition) || /kadın|kadin|\(k\)|u19|u21|u23|yedek|reserve|women/i.test(f.competition + f.homeTeam + f.awayTeam)) continue;
  const c = comps.get(f.competition) ?? { ok: 0, miss: new Set<string>() };
  for (const t of [f.homeTeam, f.awayTeam]) { if (findCsvTeamName(t, all)) c.ok++; else c.miss.add(t); }
  comps.set(f.competition, c);
}
console.log("NAMES fixtures", fixtures.length, "csvTeams", all.size);
for (const [k, v] of comps) console.log("NAMES", k, "ok", v.ok, "miss", [...v.miss].join(", "));
