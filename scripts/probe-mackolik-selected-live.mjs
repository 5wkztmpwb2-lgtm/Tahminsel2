import { createMackolikPublicMatchSource } from "../src/domain/matches/mackolik-public-source.ts";

const fixture = {
  nesineMatchId: "3374406",
  homeTeam: "Levante",
  awayTeam: "Alaves",
  competition: "İspanya La Liga",
  kickoff: "2026-12-12T13:00:00.000Z",
};
const source = createMackolikPublicMatchSource();
const candidates = await source.findFixturesForSelectedNesineMatch(fixture);
const diagnostics = source.getLastLookupDiagnostics?.() ?? null;
console.log("MACKOLIK_FEED_CANDIDATES", candidates.length);
console.log("MACKOLIK_LOOKUP_DIAGNOSTICS", JSON.stringify(diagnostics));
if (candidates.length === 1) {
  const selected = candidates[0];
  const current = await source.fetchFixture(selected.matchId);
  const identityVerified = Boolean(current &&
    current.matchId === selected.matchId &&
    current.homeTeam === fixture.homeTeam &&
    current.awayTeam === fixture.awayTeam &&
    current.competition === selected.competition &&
    Math.abs(Date.parse(current.kickoff) - Date.parse(fixture.kickoff)) <= 10 * 60 * 1000);
  console.log("MACKOLIK_SELECTED_ID", selected.matchId);
  console.log("MACKOLIK_IDENTITY_RECHECK", identityVerified);
  if (identityVerified) {
    const result = await source.fetchStatistics(selected.matchId);
    console.log("MACKOLIK_PUBLIC_STATISTICS", result.publiclyAccessible);
    console.log("MACKOLIK_STATISTICS_COUNT", result.statistics.length);
    console.log("MACKOLIK_STATISTICS_SAMPLE", JSON.stringify(result.statistics.slice(0, 8)));
  }
} else {
  console.log("MACKOLIK_PUBLIC_STATISTICS", false);
  console.log("MACKOLIK_RESULT", candidates.length === 0 ? "no_unique_public_match" : "ambiguous_matches");
}
