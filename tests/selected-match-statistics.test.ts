import { describe, expect, it, vi } from "vitest";
import { loadStatisticsForClickedNesineMatch, type MackolikPublicMatchSource } from "../src/domain/matches/selected-match-statistics.js";
import type { MackolikFixture, NesineFixture } from "../src/domain/matches/match-identity.js";
import { createMackolikPublicMatchSource, parseMackolikStatisticsHtml } from "../src/domain/matches/mackolik-public-source.js";
import { runAnalysisForClickedNesineMatch } from "../src/application/selected-match-analysis.js";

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
    expect(result).toMatchObject({ status: "ready", matchId: "mackolik-123", statistics, acceptance: { accepted: true, matchId: "mackolik-123" } });
    expect(adapter.findFixturesForSelectedNesineMatch).toHaveBeenCalledTimes(1);
    expect(adapter.fetchStatistics).toHaveBeenCalledWith("mackolik-123");
    expect(adapter.fetchFixture).toHaveBeenCalledWith("mackolik-123");
  });

  it("runs the clicked-match lookup through to the analysis context", async () => {
    const adapter = source();
    const result = await runAnalysisForClickedNesineMatch(
      nesine,
      adapter,
      [],
      { asOf: new Date("2026-12-10T17:00:00.000Z") },
    );
    expect(result.statistics.status).toBe("ready");
    expect(result.context.evidence.mackolikMatchStatistics).toBe(true);
    expect(result.context.mackolikStatistics?.matchId).toBe("mackolik-123");
    expect(adapter.findFixturesForSelectedNesineMatch).toHaveBeenCalledTimes(1);
    expect(adapter.fetchStatistics).toHaveBeenCalledWith("mackolik-123");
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
    expect(result).toMatchObject({ status: "rejected", reason: "identity_changed", matchId: "mackolik-123" });
  });

  it("rejects data that is not publicly accessible", async () => {
    const adapter = source({
      fetchStatistics: vi.fn(async () => ({ publiclyAccessible: false, statistics })),
    });
    const result = await loadStatisticsForClickedNesineMatch(nesine, true, adapter);
    expect(result).toMatchObject({ status: "rejected", reason: "statistics_not_public", matchId: "mackolik-123" });
    expect(adapter.fetchFixture).not.toHaveBeenCalled();
  });
});

describe("createMackolikPublicMatchSource", () => {
  it("looks up only the selected match's date and returns the public fixture ID", async () => {
    const row = Array(37).fill(null) as unknown[];
    row[0] = "mackolik-777";
    row[14] = "iddaa-code-777";
    row[2] = "Home FC";
    row[4] = "Away FC";
    row[16] = "21:00";
    row[35] = "10/12/2026";
    row[36] = [null, "Premier League", null, "England"];
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ m: [row] }),
    })) as unknown as typeof fetch;
    const adapter = createMackolikPublicMatchSource({
      fetchImpl,
      now: () => new Date("2026-12-10T10:00:00.000Z"),
    });
    const candidates = await adapter.findFixturesForSelectedNesineMatch(nesine);
    expect(candidates).toHaveLength(1);
    expect(candidates[0].matchId).toBe("mackolik-777");
    expect(candidates[0].matchId).not.toBe("iddaa-code-777");
    expect(candidates[0].iddaaCode).toBe("iddaa-code-777");
    expect(candidates[0].competition).toBe("Premier League");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const refreshed = await adapter.fetchFixture("mackolik-777");
    expect(refreshed?.matchId).toBe("mackolik-777");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("matches selected teams despite case, accents and whitespace differences", async () => {
    const row = Array(37).fill(null) as unknown[];
    row[0] = "mackolik-normalized-1";
    row[2] = "  HOME FC ";
    row[4] = "Away FÇ";
    row[16] = "21:00";
    row[35] = "10/12/2026";
    row[36] = [null, "Premier League", null, "England"];
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ m: [row] }),
    })) as unknown as typeof fetch;
    const adapter = createMackolikPublicMatchSource({
      fetchImpl,
      now: () => new Date("2026-12-10T10:00:00.000Z"),
    });
    const candidates = await adapter.findFixturesForSelectedNesineMatch({
      ...nesine, homeTeam: "Home FC", awayTeam: "Away FC",
    });
    expect(candidates.map(item => item.matchId)).toEqual(["mackolik-normalized-1"]);
  });

  it("parses paired home/away statistics from the public stats page", () => {
    const html = `
      <li nav-item="0">
        <table class="Opta-Stats-Bars">
          <tr><th>Topa sahip olma</th></tr>
          <tr><td>61%</td><td><div class="bar"></div></td><td>39%</td></tr>
          <tr><th>Toplam Şut</th></tr>
          <tr><td>14</td><td><div class="bar"></div></td><td>8</td></tr>
          <tr><th>İsabetli Şut</th></tr>
          <tr><td>5</td><td><div class="bar"></div></td><td>2</td></tr>
        </table>
      </li>`;
    expect(parseMackolikStatisticsHtml(html)).toEqual([
      { key: "possession_home", value: 61, period: "match" },
      { key: "possession_away", value: 39, period: "match" },
      { key: "shots_home", value: 14, period: "match" },
      { key: "shots_away", value: 8, period: "match" },
      { key: "shots_on_target_home", value: 5, period: "match" },
      { key: "shots_on_target_away", value: 2, period: "match" },
    ]);
  });

  it("requests stats only for a previously selected public fixture", async () => {
    const row = Array(37).fill(null) as unknown[];
    row[0] = "mackolik-778";
    row[2] = "Home FC";
    row[4] = "Away FC";
    row[16] = "21:00";
    row[35] = "10/12/2026";
    row[14] = "iddaa-code-778";
    row[36] = [null, "Premier League", null, "England"];
    const html = `<li nav-item="0"><table class="Opta-Stats-Bars">
      <tr><th>Korner</th></tr><tr><td>6</td><td></td><td>4</td></tr>
    </table></li>`;
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("vd.mackolik.com/livedata")) {
        return { ok: true, json: async () => ({ m: [row] }) } as Response;
      }
      if (url.endsWith("/canli-sonuclar")) {
        return { ok: true, headers: { getSetCookie: () => ["laravel_session=public-session; Path=/"] } } as unknown as Response;
      }
      if (url.includes("/istatistik/")) {
        return { ok: true, text: async () => html } as Response;
      }
      return { ok: false, status: 404 } as Response;
    }) as unknown as typeof fetch;
    const adapter = createMackolikPublicMatchSource({
      fetchImpl,
      now: () => new Date("2026-12-10T10:00:00.000Z"),
    });
    await adapter.findFixturesForSelectedNesineMatch(nesine);
    await expect(adapter.fetchStatistics("mackolik-778")).resolves.toEqual({
      publiclyAccessible: true,
      statistics: [
        { key: "corners_home", value: 6, period: "match" },
        { key: "corners_away", value: 4, period: "match" },
      ],
    });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(String(vi.mocked(fetchImpl).mock.calls[2]?.[0])).toContain("/mac/home-fc-vs-away-fc/istatistik/mackolik-778");
    expect(vi.mocked(fetchImpl).mock.calls[2]?.[1]?.headers).toMatchObject({ Cookie: "laravel_session=public-session" });
  });
});
