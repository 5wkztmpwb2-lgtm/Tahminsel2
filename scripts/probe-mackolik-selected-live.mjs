import { buildMackolikStatisticsUrl, createMackolikPublicMatchSource } from "../src/domain/matches/mackolik-public-source.ts";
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
    const statsUrl = buildMackolikStatisticsUrl(selected.homeTeam, selected.awayTeam, selected.matchId);
    try {
      const page = await fetch(statsUrl, {
        headers: {
          Accept: "text/html,application/xhtml+xml",
          "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8",
          "User-Agent": "Mozilla/5.0 (compatible; Tahminsel/1.0)",
          Referer: "https://www.mackolik.com/canli-sonuclar"
        },
        signal: AbortSignal.timeout(12000)
      });
      const html = await page.text();
      console.log("MACKOLIK_STATS_PAGE_HTTP", page.status);
      console.log("MACKOLIK_STATS_PAGE_URL", page.url);
      console.log("MACKOLIK_STATS_PAGE_BYTES", html.length);
      const titleStart = html.toLowerCase().indexOf("<title");
      const titleOpenEnd = titleStart >= 0 ? html.indexOf(">", titleStart) : -1;
      const titleEnd = titleOpenEnd >= 0 ? html.toLowerCase().indexOf("</title>", titleOpenEnd) : -1;
      console.log("MACKOLIK_STATS_PAGE_TITLE", titleEnd > titleOpenEnd ? html.slice(titleOpenEnd + 1, titleEnd).replace(/<[^>]+>/g, " ").trim() : "missing");
      console.log("MACKOLIK_STATS_PAGE_MARKERS", JSON.stringify({
        opta: /Opta-Stats|Opta/i.test(html),
        stats: /istatistik|statistics|stats/i.test(html),
        challenge: /captcha|cloudflare|access denied|robot/i.test(html.slice(0, 12000))
      }));
    } catch (error) {
      console.log("MACKOLIK_STATS_PAGE_ERROR", error?.message ?? String(error));
    }

  } else {
    console.log("MACKOLIK_RECHECK_RESULT", JSON.stringify(recheck));
    console.log("MACKOLIK_PUBLIC_STATISTICS", false);
  }
} else {
  console.log("MACKOLIK_PUBLIC_STATISTICS", false);
  console.log("MACKOLIK_RESULT", candidates.length === 0 ? "no_unique_public_match" : "ambiguous_matches");
}
