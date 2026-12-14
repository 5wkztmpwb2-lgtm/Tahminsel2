// Runs the app's own single-match statistics path (public session cookie + one
// statistics page request) for one finished match, and logs each HTTP status.
import { createMackolikPublicMatchSource, parseMackolikStatisticsHtml } from "../src/domain/matches/mackolik-public-source.js";

const logged: typeof fetch = async (input, init) => {
  const response = await fetch(input, init);
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  console.log("APP_PATH_HTTP", response.status, url.slice(0, 120));
  return response;
};
const source = createMackolikPublicMatchSource({ fetchImpl: logged });
const fixture = {
  nesineMatchId: "probe", homeTeam: "Çaykur Rizespor", awayTeam: "Başakşehir FK",
  competition: "Süper Lig", kickoff: "2026-12-13T13:00:00.000Z",
};
const found = await source.findFixturesForSelectedNesineMatch(fixture);
console.log("APP_PATH_CANDIDATES", found.length);
if (found[0]) {
  const stats = await source.fetchStatistics(found[0].matchId);
  console.log("APP_PATH_STATS publiclyAccessible", stats.publiclyAccessible, "count", stats.statistics.length);
  console.log("APP_PATH_SAMPLE", JSON.stringify(stats.statistics.slice(0, 6)));
}
void parseMackolikStatisticsHtml;
