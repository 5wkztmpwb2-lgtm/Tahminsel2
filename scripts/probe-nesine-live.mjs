import { createNesinePublicFixtureSource } from "../src/domain/matches/nesine-public-fixture-source.ts";
import { buildMatchAnalysisContext } from "../src/domain/analysis/match-analysis-context.ts";
import { processTahminsel2NesineRawMarkets } from "../src/domain/bets/tahminsel2-nesine-pipeline.ts";

const url = "https://cdnbulten.nesine.com/api/bulten/getprebultenfull";
const controller = new AbortController();
const timeout = setTimeout(() => controller.abort(), 15000);
try {
  const response = await fetch(url, {
    method: "GET",
    headers: {
      accept: "application/json",
      "accept-language": "tr-TR,tr;q=0.9,en;q=0.8",
      referer: "https://www.nesine.com/iddaa",
      "user-agent": "Mozilla/5.0 (compatible; Tahminsel/1.0)"
    },
    signal: controller.signal
  });
  console.log("HTTP_STATUS", response.status);
  console.log("CONTENT_TYPE", response.headers.get("content-type"));
  console.log("CONTENT_ENCODING", response.headers.get("content-encoding"));
  if (!response.ok) throw new Error("Nesine bulletin HTTP " + response.status);
  const payload = await response.clone().json();
  if (!payload?.sg || !Array.isArray(payload.sg.EA) || !Array.isArray(payload.sg.LA)) {
    throw new Error("Nesine bulletin schema is invalid");
  }
  console.log("EVENT_COUNT", payload.sg.EA.length);
  console.log("FOOTBALL_EVENT_COUNT", payload.sg.EA.filter(event => event?.GT === 1).length);
  console.log("LEAGUE_COUNT", payload.sg.LA.length);
  const sample = payload.sg.EA.find(event => event?.GT === 1);
  console.log("SAMPLE_EVENT_KEYS", sample ? Object.keys(sample).sort().join(",") : "none");
  console.log("SAMPLE_TEAM_FIELDS", JSON.stringify({
    home: sample?.HN, away: sample?.AN, kickoff: sample?.ESD,
    leagueId: sample?.LC, marketCount: Array.isArray(sample?.MA) ? sample.MA.length : null
  }));
  const marketSamples = Array.isArray(sample?.MA) ? sample.MA.slice(0, 3).map(market => ({
    keys: market && typeof market === "object" ? Object.keys(market).sort() : [],
    market,
  })) : [];
  console.log("SAMPLE_MARKET_ROWS", JSON.stringify(marketSamples));

  // Reuse the exact production adapter, not a duplicate implementation of its filters.
  const source = createNesinePublicFixtureSource({ fetchImpl: async () => response });
  const fixtures = await source.loadUpcomingFixtures();
  console.log("PRODUCTION_ADAPTER_FIXTURE_COUNT", fixtures.length);
  console.log("PRODUCTION_ADAPTER_SAMPLE", JSON.stringify(fixtures.slice(0, 5)));
  if (fixtures.length === 0) {
    throw new Error("Live Nesine response produced no fixtures through the production adapter");
  }
  if (fixtures.some(fixture =>
    !fixture.nesineMatchId || !fixture.homeTeam || !fixture.awayTeam ||
    !fixture.competition || !Number.isFinite(Date.parse(fixture.kickoff)))) {
    throw new Error("Production adapter returned an invalid fixture");
  }
  console.log("PRODUCTION_ADAPTER_VALID", true);
  const selectedFixture = fixtures.find(fixture => Array.isArray(fixture.rawMarkets) && fixture.rawMarkets.length > 0);
  if (!selectedFixture) throw new Error("Live fixtures did not retain raw Nesine market rows");
  const context = buildMatchAnalysisContext({
    matchId: selectedFixture.nesineMatchId ?? "",
    competition: selectedFixture.competition,
    kickoff: selectedFixture.kickoff,
    homeTeam: selectedFixture.homeTeam,
    awayTeam: selectedFixture.awayTeam,
  }, [], null);
  // Production currently has no verified numeric-code allowlist. This live pass proves
  // unknown source codes remain blocked rather than being assigned guessed meanings.
  const codePipeline = processTahminsel2NesineRawMarkets(context, selectedFixture.rawMarkets, []);
  const rawOutcomeCount = selectedFixture.rawMarkets.reduce((sum, market) => sum + market.outcomes.length, 0);
  console.log("LIVE_SELECTED_FIXTURE", JSON.stringify({
    matchId: selectedFixture.nesineMatchId,
    home: selectedFixture.homeTeam,
    away: selectedFixture.awayTeam,
    marketRows: selectedFixture.rawMarkets.length,
    rawOutcomes: rawOutcomeCount,
    acceptedQuotes: codePipeline.normalization.accepted.length,
    rejectedQuotes: codePipeline.normalization.rejected.length,
    predictionEligibleOutcomes: codePipeline.predictionEligibleOutcomes.length,
  }));
  if (codePipeline.normalization.accepted.length !== 0 || codePipeline.predictionEligibleOutcomes.length !== 0 ||
      codePipeline.normalization.rejected.length !== rawOutcomeCount) {
    throw new Error("Unreviewed live Nesine codes were not safely withheld");
  }
  console.log("LIVE_RAW_CODE_FAIL_CLOSED", true);
} catch (error) {
  console.log("LIVE_PROBE_ERROR", error?.name ?? "Error", error?.message ?? String(error));
  process.exitCode = 1;
} finally {
  clearTimeout(timeout);
}
