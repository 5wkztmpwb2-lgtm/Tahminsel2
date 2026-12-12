import { describe, expect, it, vi } from "vitest";
import type { MackolikPublicMatchSource } from "../src/domain/matches/selected-match-statistics.js";
import type { MackolikFixture, NesineFixture } from "../src/domain/matches/match-identity.js";
import { createTahminselApiHandler } from "../src/application/tahminsel-api-handler.js";

const now = new Date("2026-12-11T03:00:00.000Z");
const fixture: NesineFixture = {
  nesineMatchId: "nesine-fixture-42",
  homeTeam: "Home FC",
  awayTeam: "Away FC",
  competition: "Premier League",
  kickoff: "2026-12-11T18:00:00.000Z",
};
const mackolik: MackolikFixture = {
  matchId: "mackolik-9001",
  homeTeam: "Home FC",
  awayTeam: "Away FC",
  competition: "Premier League",
  kickoff: "2026-12-11T18:02:00.000Z",
};

function source(): MackolikPublicMatchSource {
  return {
    findFixturesForSelectedNesineMatch: vi.fn(async () => [mackolik]),
    fetchFixture: vi.fn(async () => mackolik),
    fetchStatistics: vi.fn(async () => ({
      publiclyAccessible: true,
      statistics: [{ key: "shots_home", value: 10, period: "match" as const }],
    })),
  };
}

function makeHandler(overrides: Record<string, unknown> = {}) {
  return createTahminselApiHandler({
    authorize: async () => true,
    loadUpcomingFixtures: async () => [fixture],
    createMackolikSource: source,
    loadHistoricalMatches: async () => [],
    loadHistoricalArchive: async () => [],
    historyOptions: { asOf: now },
    now: () => now,
    ...overrides,
  } as Parameters<typeof createTahminselApiHandler>[0]);
}

describe("Tahminsel mobile API router", () => {
  it("requires an authenticated session before serving any endpoint", async () => {
    const loadUpcomingFixtures = vi.fn(async () => [fixture]);
    const handler = makeHandler({ authorize: async () => false, loadUpcomingFixtures });
    const response = await handler(new Request("https://api.example/api/fixtures?windowHours=48"));
    expect(response.status).toBe(401);
    expect(loadUpcomingFixtures).not.toHaveBeenCalled();
  });

  it("returns only real, valid fixtures in the next 48 hours sorted by kickoff", async () => {
    const later = { ...fixture, nesineMatchId: "nesine-later", kickoff: "2026-12-12T18:00:00.000Z" };
    const expired = { ...fixture, nesineMatchId: "expired", kickoff: "2026-12-10T18:00:00.000Z" };
    const tooFar = { ...fixture, nesineMatchId: "too-far", kickoff: "2026-12-14T18:00:00.000Z" };
    const handler = makeHandler({ loadUpcomingFixtures: async () => [later, expired, fixture, tooFar] });
    const response = await handler(new Request("https://api.example/api/fixtures?windowHours=48"));
    const body = await response.json() as { fixtures: NesineFixture[] };
    expect(response.status).toBe(200);
    expect(body.fixtures.map(item => item.nesineMatchId)).toEqual(["nesine-fixture-42", "nesine-later"]);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("rejects a selected fixture whose team identity was changed by the client", async () => {
    const createMackolikSource = vi.fn(source);
    const handler = makeHandler({ createMackolikSource });
    const response = await handler(new Request("https://api.example/api/matches/analyze-selected", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fixture: { ...fixture, homeTeam: "Different FC" } }),
    }));
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: "selected_fixture_not_in_current_nesine_bulletin",
    });
    expect(createMackolikSource).not.toHaveBeenCalled();
  });

  it("rejects a selected fixture ID that is absent from the current Nesine bulletin", async () => {
    const createMackolikSource = vi.fn(source);
    const handler = makeHandler({ createMackolikSource });
    const response = await handler(new Request("https://api.example/api/matches/analyze-selected", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fixture: { ...fixture, nesineMatchId: "unknown-id" } }),
    }));
    expect(response.status).toBe(409);
    expect(createMackolikSource).not.toHaveBeenCalled();
  });

  it("keeps raw market rows private on fixture listing", async () => {
    const providerFixture = {
      ...fixture,
      rawMarkets: [{ marketTypeId: 77, outcomes: [{ selectionCode: 4, decimalOdds: 1.8, available: true }] }],
    };
    const handler = makeHandler({ loadUpcomingFixtures: async () => [providerFixture] });
    const response = await handler(new Request("https://api.example/api/fixtures?windowHours=48"));
    const body = await response.json() as { fixtures: Array<Record<string, unknown>> };
    expect(response.status).toBe(200);
    expect(body.fixtures[0]).not.toHaveProperty("rawMarkets");
  });

  it("uses the server's canonical raw market rows for a clicked match", async () => {
    const providerFixture = {
      ...fixture,
      rawMarkets: [{ marketTypeId: 77, outcomes: [{ selectionCode: 4, decimalOdds: 1.8, available: true }] }],
    };
    const handler = makeHandler({ loadUpcomingFixtures: async () => [providerFixture] });
    const response = await handler(new Request("https://api.example/api/matches/analyze-selected", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fixture: {
          ...fixture,
          rawMarkets: [{ marketTypeId: 20, outcomes: [{ selectionCode: 1, decimalOdds: 9.9, available: true }] }],
        },
      }),
    }));
    const body = await response.json() as {
      marketPipeline: { normalization: { accepted: unknown[]; rejected: Array<{ reason: string }> } };
    };
    expect(response.status).toBe(200);
    expect(body.marketPipeline.normalization.accepted).toHaveLength(0);
    expect(body.marketPipeline.normalization.rejected[0]?.reason).toBe("provider_market_or_selection_code_unmapped");
  });

  it("rejects a fixture window other than 48 hours", async () => {
    const handler = makeHandler();
    const response = await handler(new Request("https://api.example/api/fixtures?windowHours=72"));
    expect(response.status).toBe(400);
  });

  it("routes a tapped match to the selected-match analysis handler", async () => {
    const handler = makeHandler();
    const response = await handler(new Request("https://api.example/api/matches/analyze-selected", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fixture }),
    }));
    const body = await response.json() as {
      statistics: { status: string; matchId?: string };
      context: { mackolikStatistics: { matchId?: string } | null };
    };
    expect(response.status).toBe(200);
    expect(body.statistics).toMatchObject({ status: "ready", matchId: "mackolik-9001" });
    expect(body.context.mackolikStatistics?.matchId).toBe("mackolik-9001");
  });

  it("returns 404 for unknown paths", async () => {
    const handler = makeHandler();
    const response = await handler(new Request("https://api.example/api/not-real"));
    expect(response.status).toBe(404);
  });
  it("serves a searchable, paginated archive without exposing unlisted fields", async () => {
    const rows = [
      { status: "completed" as const, matchId: "archive-1", competition: "Premier League", kickoff: "2026-12-10T18:00:00.000Z", homeTeam: "Home FC", awayTeam: "Away FC", homeGoals: 2, awayGoals: 1, homeFirstHalfGoals: 1, awayFirstHalfGoals: 0 },
      { status: "completed" as const, matchId: "archive-2", competition: "La Liga", kickoff: "2026-12-09T18:00:00.000Z", homeTeam: "Real Example", awayTeam: "Away Example", homeGoals: 0, awayGoals: 0 },
    ];
    const handler = makeHandler({ loadHistoricalArchive: async () => rows });
    const response = await handler(new Request("https://api.example/api/archive?q=home&limit=1&offset=0"));
    const body = await response.json() as { total: number; competitions: string[]; records: Array<Record<string, unknown>> };
    expect(response.status).toBe(200);
    expect(body.total).toBe(1);
    expect(body.competitions).toEqual(["La Liga", "Premier League"]);
    expect(body.records[0]).toMatchObject({ matchId: "archive-1", homeGoals: 2, awayGoals: 1 });
    expect(body.records[0]).not.toHaveProperty("odds");
  });

  it("rejects invalid archive pagination", async () => {
    const handler = makeHandler();
    const response = await handler(new Request("https://api.example/api/archive?limit=500"));
    expect(response.status).toBe(400);
  });

});
