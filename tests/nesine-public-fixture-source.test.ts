import { describe, expect, it, vi } from "vitest";
import { createNesinePublicFixtureSource } from "../src/domain/matches/nesine-public-fixture-source.js";

const now = Date.parse("2026-12-11T03:00:00.000Z");

function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function event(overrides: Record<string, unknown> = {}) {
  return {
    C: 7001,
    GT: 1,
    HN: "Home FC",
    AN: "Away FC",
    LC: 10,
    ESD: Date.parse("2026-12-11T18:00:00.000Z"),
    MA: [{ MTID: 1, OCA: [{ N: 1, O: 2.1 }, { N: 2, O: 3.2 }, { N: 3, O: 3.4 }] }],
    ...overrides,
  };
}

describe("Nesine public fixture source", () => {
  it("maps only upcoming football fixtures with priced markets and known leagues", async () => {
    const fetchImpl = vi.fn(async (..._args: Parameters<typeof fetch>) => response({
      sg: {
        LA: [{ LID: 10, N: "İngiltere Premier Lig" }],
        EA: [
          event(),
          event({ C: 7002, HN: "Basketball A", AN: "Basketball B", GT: 2 }),
          event({ C: 7003, ESD: now - 1000 }),
          event({ C: 7004, ESD: now + 49 * 60 * 60 * 1000 }),
          event({ C: 7005, MA: [{ MTID: 9, OCA: [{ N: 1, O: 1 }] }] }),
          event({ C: 7006, LC: 999 }),
        ],
      },
    }));
    const source = createNesinePublicFixtureSource({ fetchImpl, now: () => now });
    const fixtures = await source.loadUpcomingFixtures();

    expect(fixtures).toEqual([{
      nesineMatchId: "7001",
      homeTeam: "Home FC",
      awayTeam: "Away FC",
      competition: "İngiltere Premier Lig",
      kickoff: "2026-12-11T18:00:00.000Z",
      rawMarkets: [{
        marketTypeId: 1,
        outcomes: [
          { selectionCode: 1, decimalOdds: 2.1, available: true },
          { selectionCode: 2, decimalOdds: 3.2, available: true },
          { selectionCode: 3, decimalOdds: 3.4, available: true },
        ],
      }],
    }]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0][0]).toBe("https://cdnbulten.nesine.com/api/bulten/getprebultenfull");
    expect(fetchImpl.mock.calls[0][1]?.headers).toMatchObject({
      Referer: "https://www.nesine.com/iddaa",
    });
  });


  it("keeps fixtures from every named league, including lower divisions and leagues outside the old allowlist", async () => {
    const leagues = [
      { LID: 10, N: "İngiltere Premier Lig" },
      { LID: 11, N: "Almanya Bundesliga" },
      { LID: 12, N: "İspanya La Liga" },
      { LID: 13, N: "Belçika Pro Lig" },
      { LID: 14, N: "Hollanda Eredivisie" },
      { LID: 15, N: "İtalya Serie A" },
      { LID: 16, N: "Fransa Ligue 1" },
      { LID: 17, N: "Türkiye Süper Lig" },
      { LID: 18, N: "Danimarka Superliga" },
      { LID: 19, N: "Finlandiya Veikkausliiga" },
      { LID: 20, N: "İzlanda Besta Deild" },
      { LID: 21, N: "UEFA Şampiyonlar Ligi" },
      { LID: 22, N: "Almanya Böl. Lig, Batı" },
      { LID: 23, N: "İngiltere Kadınlar Süper Ligi" },
      { LID: 24, N: "Guatemala Ligi" },
    ];
    const events = leagues.map((league, index) => event({
      C: 7100 + index,
      LC: league.LID,
      HN: "Home " + index,
      AN: "Away " + index,
    }));
    const source = createNesinePublicFixtureSource({
      fetchImpl: async () => response({ sg: { LA: leagues, EA: events } }),
      now: () => now,
    });
    const fixtures = await source.loadUpcomingFixtures();
    expect(fixtures).toHaveLength(leagues.length);
    expect(fixtures.map(item => item.competition)).toEqual(expect.arrayContaining([
      "Almanya Böl. Lig, Batı", "İngiltere Kadınlar Süper Ligi", "Guatemala Ligi",
    ]));
  });

  it("caches the bulletin during the configured interval", async () => {
    const fetchImpl = vi.fn(async () => response({
      sg: { LA: [{ LID: 10, N: "İngiltere Premier Lig" }], EA: [event()] },
    }));
    const source = createNesinePublicFixtureSource({
      fetchImpl,
      now: () => now,
      cacheTtlMs: 30_000,
    });
    await source.loadUpcomingFixtures();
    await source.loadUpcomingFixtures();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("rejects an unexpected provider payload", async () => {
    const source = createNesinePublicFixtureSource({
      fetchImpl: vi.fn(async () => response({ unexpected: true })),
      now: () => now,
    });
    await expect(source.loadUpcomingFixtures()).rejects.toThrow("schema is invalid");
  });

  it("does not cache a failed upstream response", async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(response({}, 503))
      .mockResolvedValueOnce(response({ sg: { LA: [], EA: [] } }));
    const source = createNesinePublicFixtureSource({ fetchImpl, now: () => now });
    await expect(source.loadUpcomingFixtures()).rejects.toThrow("HTTP 503");
    await expect(source.loadUpcomingFixtures()).resolves.toEqual([]);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
