// Runs the real history + corner path for a few real upcoming Nesine fixtures (Ajax, PSG and others)
// and prints what was found, so name-matching and statistics access can be judged on live data.
import { createNesinePublicFixtureSource } from "../src/domain/matches/nesine-public-fixture-source.js";
import { createFeedHistoryLoader } from "../src/domain/matches/mackolik-feed-history.js";
import { createMackolikPublicMatchSource } from "../src/domain/matches/mackolik-public-source.js";
import { loadCornerProfile } from "../src/application/corner-profile.js";

const nesine = createNesinePublicFixtureSource();
const all = await nesine.loadUpcomingFixtures();
console.log("HIST_FIXTURES", all.length);
const wanted = all.filter(f => /ajax|psg|paris|mamelodi/i.test(f.homeTeam + " " + f.awayTeam));
const sample = [...wanted, ...all.filter(f => !wanted.includes(f)).slice(0, 3)].slice(0, 6);
const loader = createFeedHistoryLoader();
const logged: typeof fetch = async (input, init) => {
  const response = await fetch(input, init);
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (url.includes("/istatistik/")) console.log("HIST_STATS_HTTP", response.status, url.slice(0, 110));
  return response;
};
const source = createMackolikPublicMatchSource({ fetchImpl: logged });
for (const fixture of sample) {
  const started = Date.now();
  const matches = await loader(fixture);
  const count = (team: string) => matches.filter(m => m.homeTeam === team || m.awayTeam === team).length;
  console.log("HIST_CASE", fixture.homeTeam, "-", fixture.awayTeam, "|", fixture.competition,
    "| home", count(fixture.homeTeam), "away", count(fixture.awayTeam), "pool", matches.length, (Date.now() - started) + "ms");
  const corner = await loadCornerProfile(fixture, matches, {
    originalNames: id => loader.originalNames(id),
    fetchPastMatchStatistics: (h, a, id) => source.fetchPastMatchStatistics(h, a, id),
  });
  console.log("HIST_CORNERS", corner.diagnostics, corner.profile ? JSON.stringify(corner.profile) : "no-profile");
}
