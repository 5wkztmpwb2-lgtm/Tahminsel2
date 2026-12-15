// Diagnostic: (1) what the deployed Render service answers, (2) how heavy loading the Nesine bulletin is.
import { createNesinePublicFixtureSource } from "../src/domain/matches/nesine-public-fixture-source.js";

const BASE = "https://tahminsel2-api.onrender.com";
for (const path of ["/health", "/api/fixtures?windowHours=48"]) {
  const started = Date.now();
  try {
    const response = await fetch(BASE + path, { signal: AbortSignal.timeout(90_000) });
    const text = await response.text();
    console.log("RENDER", path, response.status, response.headers.get("content-type"), (Date.now() - started) + "ms", JSON.stringify(text.slice(0, 160)));
  } catch (error) {
    console.log("RENDER_ERROR", path, (error as Error)?.message);
  }
}
const before = process.memoryUsage();
const started = Date.now();
try {
  const source = createNesinePublicFixtureSource({ fetchImpl: fetch });
  const fixtures = await source.loadUpcomingFixtures();
  const after = process.memoryUsage();
  console.log("BULLETIN_FIXTURES", fixtures.length, "ms", Date.now() - started);
  console.log("BULLETIN_FIXTURES_JSON_BYTES", JSON.stringify(fixtures).length);
  console.log("BULLETIN_RSS_MB", Math.round(after.rss / 1e6), "heapUsed_MB", Math.round(after.heapUsed / 1e6), "rss_before_MB", Math.round(before.rss / 1e6));
} catch (error) {
  console.log("BULLETIN_ERROR", (error as Error)?.message);
}
