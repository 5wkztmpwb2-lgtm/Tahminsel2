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
        LA: [{ LID: 10, N: "Premier League" }],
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
      competition: "Premier League",
      kickoff: "2026-12-11T18:00:00.000Z",
    }]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0][0]).toBe("https://cdnbulten.nesine.com/api/bulten/getprebultenfull");
    expect(fetchImpl.mock.calls[0][1]?.headers).toMatchObject({
      Referer: "https://www.nesine.com/iddaa",
    });
  });

  it("caches the bulletin during the configured interval", async () => {
    const fetchImpl = vi.fn(async () => response({
      sg: { LA: [{ LID: 10, N: "Premier League" }], EA: [event()] },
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
