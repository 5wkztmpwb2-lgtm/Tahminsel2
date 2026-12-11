import { describe, expect, it, vi } from "vitest";
import type { MackolikPublicMatchSource } from "../src/domain/matches/selected-match-statistics.js";
import type { MackolikFixture, NesineFixture } from "../src/domain/matches/match-identity.js";
import { createSelectedMatchAnalysisHandler } from "../src/application/selected-match-analysis-handler.js";

const nesine: NesineFixture = {
  nesineMatchId: "nesine-1",
  homeTeam: "Home FC",
  awayTeam: "Away FC",
  competition: "Premier League",
  kickoff: "2026-12-10T18:00:00.000Z",
};
const mackolik: MackolikFixture = {
  matchId: "mackolik-123",
  homeTeam: "Home FC",
  awayTeam: "Away FC",
  competition: "Premier League",
  kickoff: "2026-12-10T18:02:00.000Z",
};

function makeSource(): MackolikPublicMatchSource {
  return {
    findFixturesForSelectedNesineMatch: vi.fn(async () => [mackolik]),
    fetchStatistics: vi.fn(async () => ({
      publiclyAccessible: true,
      statistics: [{ key: "shots_home", value: 12, period: "match" as const }],
    })),
    fetchFixture: vi.fn(async () => mackolik),
  };
}

describe("selected-match analysis HTTP handler", () => {
  it("accepts only a selected fixture and loads history on the server", async () => {
    const source = makeSource();
    const loadHistoricalMatches = vi.fn(async () => []);
    const handler = createSelectedMatchAnalysisHandler({
      createSource: () => source,
      loadHistoricalMatches,
      historyOptions: { asOf: new Date("2026-12-10T17:00:00.000Z") },
    });
    const request = new Request("https://app.example/api/matches/analyze-selected", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fixture: nesine,
        // Untrusted client-supplied history must be ignored.
        historicalMatches: [{ matchId: "forged-client-record" }],
      }),
    });

    const response = await handler(request);
    const body = await response.json() as {
      statistics: { status: string; matchId?: string };
      context: { mackolikStatistics: { matchId?: string } | null };
    };

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body.statistics).toMatchObject({ status: "ready", matchId: "mackolik-123" });
    expect(body.context.mackolikStatistics?.matchId).toBe("mackolik-123");
    expect(loadHistoricalMatches).toHaveBeenCalledWith(nesine);
    expect(loadHistoricalMatches).toHaveBeenCalledTimes(1);
    expect(source.findFixturesForSelectedNesineMatch).toHaveBeenCalledTimes(1);
    expect(source.fetchStatistics).toHaveBeenCalledWith("mackolik-123");
  });

  it("rejects non-POST requests", async () => {
    const handler = createSelectedMatchAnalysisHandler({
      createSource: makeSource,
      loadHistoricalMatches: async () => [],
    });
    const response = await handler(new Request("https://app.example/api/matches/analyze-selected"));
    expect(response.status).toBe(405);
    await expect(response.json()).resolves.toEqual({ error: "method_not_allowed" });
  });

  it("rejects invalid fixtures before contacting either data source", async () => {
    const createSource = vi.fn(makeSource);
    const loadHistoricalMatches = vi.fn(async () => []);
    const handler = createSelectedMatchAnalysisHandler({ createSource, loadHistoricalMatches });
    const response = await handler(new Request("https://app.example/api/matches/analyze-selected", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fixture: { homeTeam: "Same", awayTeam: "Same" } }),
    }));

    expect(response.status).toBe(400);
    expect(createSource).not.toHaveBeenCalled();
    expect(loadHistoricalMatches).not.toHaveBeenCalled();
  });

  it("rejects non-JSON requests", async () => {
    const handler = createSelectedMatchAnalysisHandler({
      createSource: makeSource,
      loadHistoricalMatches: async () => [],
    });
    const response = await handler(new Request("https://app.example/api/matches/analyze-selected", {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: "{}",
    }));
    expect(response.status).toBe(415);
  });
});
