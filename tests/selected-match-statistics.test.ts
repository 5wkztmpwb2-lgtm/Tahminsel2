import { describe, expect, it, vi } from "vitest";
import { loadStatisticsForClickedNesineMatch, type MackolikPublicMatchSource } from "../src/domain/matches/selected-match-statistics.js";
import type { MackolikFixture, NesineFixture } from "../src/domain/matches/match-identity.js";

const nesine: NesineFixture = {
  nesineMatchId: "nesine-1",
  homeTeam: "Manchester City",
  awayTeam: "Sunderland",
  competition: "Premier League",
  kickoff: "2026-12-10T18:00:00.000Z",
};
const mackolik: MackolikFixture = {
  matchId: "mackolik-123",
  homeTeam: "Manchester City",
  awayTeam: "Sunderland",
  competition: "Premier League",
  kickoff: "2026-12-10T18:02:00.000Z",
};
const statistics = [{ key: "shots", value: 12, period: "match" as const }];

function source(overrides: Partial<MackolikPublicMatchSource> = {}): MackolikPublicMatchSource {
  return {
    findFixturesForSelectedNesineMatch: vi.fn(async () => [mackolik]),
    fetchFixture: vi.fn(async () => mackolik),
    fetchStatistics: vi.fn(async () => ({ publiclyAccessible: true, statistics })),
    ...overrides,
  };
}

describe("loadStatisticsForClickedNesineMatch", () => {
  it("does not contact Maçkolik until a Nesine match is clicked", async () => {
    const adapter = source();
    const result = await loadStatisticsForClickedNesineMatch(nesine, false, adapter);
    expect(result).toEqual({ status: "selection_required", reason: "nesine_match_not_selected" });
    expect(adapter.findFixturesForSelectedNesineMatch).not.toHaveBeenCalled();
  });

  it("fetches stats for exactly one verified public fixture after a click", async () => {
    const adapter = source();
    const result = await loadStatisticsForClickedNesineMatch(nesine, true, adapter);
    expect(result).toEqual({ status: "ready", matchId: "mackolik-123", statistics });
    expect(adapter.findFixturesForSelectedNesineMatch).toHaveBeenCalledTimes(1);
    expect(adapter.fetchStatistics).toHaveBeenCalledWith("mackolik-123");
    expect(adapter.fetchFixture).toHaveBeenCalledWith("mackolik-123");
  });

  it("rejects ambiguous fixture matches without fetching statistics", async () => {
    const adapter = source({
      findFixturesForSelectedNesineMatch: vi.fn(async () => [mackolik, { ...mackolik, matchId: "other-id" }]),
    });
    const result = await loadStatisticsForClickedNesineMatch(nesine, true, adapter);
    expect(result).toEqual({ status: "ambiguous", reason: "multiple_matching_fixtures" });
    expect(adapter.fetchStatistics).not.toHaveBeenCalled();
  });

  it("rejects statistics if the Maçkolik fixture identity changes before attachment", async () => {
    const adapter = source({
      fetchFixture: vi.fn(async () => ({ ...mackolik, awayTeam: "Another Club" })),
    });
    const result = await loadStatisticsForClickedNesineMatch(nesine, true, adapter);
    expect(result).toEqual({ status: "rejected", reason: "identity_changed" });
  });

  it("rejects data that is not publicly accessible", async () => {
    const adapter = source({
      fetchStatistics: vi.fn(async () => ({ publiclyAccessible: false, statistics })),
    });
    const result = await loadStatisticsForClickedNesineMatch(nesine, true, adapter);
    expect(result).toEqual({ status: "rejected", reason: "statistics_not_public" });
    expect(adapter.fetchFixture).not.toHaveBeenCalled();
  });
});
