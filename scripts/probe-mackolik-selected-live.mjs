import { createMackolikPublicMatchSource } from "../src/domain/matches/mackolik-public-source.ts";
import { recheckVerifiedMatchIdentity, verifyManualMatchSelection } from "../src/domain/matches/match-identity.ts";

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
  const options = { nesineSelectionConfirmed: true };
  const initial = verifyManualMatchSelection(fixture, selected, options);
  const current = initial.status === "verified" ? await source.fetchFixture(selected.matchId) : null;
  const recheck = current ? recheckVerifiedMatchIdentity(fixture, selected, current, options) : null;
  console.log("MACKOLIK_SELECTED_ID", selected.matchId);
  console.log("MACKOLIK_INITIAL_IDENTITY", JSON.stringify(initial));
  console.log("MACKOLIK_CURRENT_FIXTURE", JSON.stringify(current));
  console.log("MACKOLIK_IDENTITY_RECHECK", recheck?.status === "verified");
  if (recheck?.status === "verified") {
    const result = await source.fetchStatistics(selected.matchId);
    console.log("MACKOLIK_PUBLIC_STATISTICS", result.publiclyAccessible);
    console.log("MACKOLIK_STATISTICS_COUNT", result.statistics.length);
    console.log("MACKOLIK_STATISTICS_SAMPLE", JSON.stringify(result.statistics.slice(0, 8)));
  } else {
    console.log("MACKOLIK_RECHECK_RESULT", JSON.stringify(recheck));
    console.log("MACKOLIK_PUBLIC_STATISTICS", false);
  }
} else {
  console.log("MACKOLIK_PUBLIC_STATISTICS", false);
  console.log("MACKOLIK_RESULT", candidates.length === 0 ? "no_unique_public_match" : "ambiguous_matches");
}
