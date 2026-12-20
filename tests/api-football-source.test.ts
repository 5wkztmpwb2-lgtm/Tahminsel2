import { describe, expect, it, vi } from "vitest";
import { createApiFootballSource } from "../src/domain/matches/api-football-source.js";
import { loadTeamStatsProfiles } from "../src/application/team-stats-profile.js";
import { pickOverUnder } from "../src/domain/bot-picks/bot-picks.js";

const json = (body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json", ...headers } });

function fakeApi(opts: { errors?: unknown } = {}) {
  const calls: string[] = [];
  const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    if (opts.errors) return json({ errors: opts.errors, response: [] });
    if (url.includes("/teams?search=ajax")) return json({ errors: [], response: [{ team: { id: 194, name: "Ajax", national: false } }, { team: { id: 999, name: "Ajax U19", national: false } }] });
    if (url.includes("/teams?search=getafe")) return json({ errors: [], response: [{ team: { id: 546, name: "Getafe", national: false } }] });
    if (url.includes("/fixtures?team=")) {
      const team = Number(url.match(/team=(\d+)/)![1]);
      return json({ errors: [], response: [1, 2, 3, 4].map(i => ({ fixture: { id: team * 10 + i, date: "2026-12-0" + i }, teams: { home: { id: team }, away: { id: 7 } } })) });
    }
    if (url.includes("/fixtures/statistics")) {
      const id = Number(url.match(/fixture=(\d+)/)![1]);
      const team = Math.floor(id / 10);
      return json({ errors: [], response: [
        { team: { id: team }, statistics: [{ type: "Corner Kicks", value: 7 }, { type: "Total Shots", value: 15 }, { type: "Yellow Cards", value: 2 }, { type: "Red Cards", value: null }] },
        { team: { id: 7 }, statistics: [{ type: "Corner Kicks", value: 3 }, { type: "Total Shots", value: 9 }, { type: "Yellow Cards", value: 1 }, { type: "Red Cards", value: 1 }] },
      ] }, { "x-ratelimit-requests-remaining": "80" });
    }
    return json({ errors: [], response: [] });
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}
const fixture = { homeTeam: "Ajax", awayTeam: "Getafe", competition: "x", kickoff: "2026-12-20T20:00:00+03:00" };

describe("API-Football statistics source", () => {
  it("builds corner, card and shot profiles from each team's last matches", async () => {
    const { fetchImpl, calls } = fakeApi();
    const source = createApiFootballSource({ apiKey: "k", fetchImpl });
    const r = await loadTeamStatsProfiles(fixture, source);
    expect(r.profile?.homeSample).toBe(4);
    expect(r.profile?.homeFor).toBe(7);
    expect(r.profile?.homeAgainst).toBe(3);
    expect(r.cards?.homeFor).toBe(2);
    expect(r.cards?.homeAgainst).toBe(3); // card points: 1 yellow + 1 red x 2
    expect(r.shots?.homeFor).toBe(15);
    expect(r.diagnostics).toContain("kalan_istek=80");
    expect(calls.some(c => c.includes("search=ajax"))).toBe(true);
    // Youth sides with the same club name are never chosen.
    expect(calls.some(c => c.includes("team=999"))).toBe(false);
  });
  it("reports plan or limit errors instead of inventing data", async () => {
    const { fetchImpl } = fakeApi({ errors: { plan: "Free plans do not have access to this season" } });
    const source = createApiFootballSource({ apiKey: "k", fetchImpl });
    const r = await loadTeamStatsProfiles(fixture, source);
    expect(r.profile).toBeNull();
    expect(r.diagnostics).toContain("api_hata");
  });
  it("sends the key as a header and caches results between analyses", async () => {
    const { fetchImpl, calls } = fakeApi();
    const source = createApiFootballSource({ apiKey: "secret-key", fetchImpl });
    await loadTeamStatsProfiles(fixture, source);
    const before = calls.length;
    await loadTeamStatsProfiles(fixture, source);
    expect(calls.length).toBe(before);
    const first = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0]![1] as { headers: Record<string, string> };
    expect(first.headers["x-apisports-key"]).toBe("secret-key");
  });
});

describe("generic over/under picks", () => {
  it("gives a safe and a riskier line for cards and shots", () => {
    const cards = pickOverUnder("Kart", 4.6, 1.2);
    expect(cards.safe.label).toMatch(/Üst|Alt/);
    expect(cards.risky.probability).toBeLessThan(cards.safe.probability);
    const shots = pickOverUnder("Şut", 25, 1.5);
    expect(shots.expectedTotal).toBe(25);
  });
});

describe("settlement statistics", () => {
  it("finds a finished match and returns corners, cards and offsides", async () => {
    const { createApiFootballSource } = await import("../src/domain/matches/api-football-source.js");
    const respond = (url: string) => url.includes("/teams?") ? { response: [{ team: { id: 7, name: "Milan", national: false } }] }
      : url.includes("/fixtures?") ? { response: [{ fixture: { id: 99, status: { short: "FT" } }, teams: { home: { id: 7, name: "Milan" }, away: { id: 8, name: "Como" } } }] }
      : { response: [
        { team: { id: 7 }, statistics: [{ type: "Corner Kicks", value: 6 }, { type: "Total Shots", value: 14 }, { type: "Offsides", value: 3 }, { type: "Yellow Cards", value: 2 }, { type: "Red Cards", value: null }] },
        { team: { id: 8 }, statistics: [{ type: "Corner Kicks", value: 4 }, { type: "Total Shots", value: 9 }, { type: "Offsides", value: 1 }, { type: "Yellow Cards", value: 1 }, { type: "Red Cards", value: 1 }] },
      ] };
    const source = createApiFootballSource({ apiKey: "k", fetchImpl: (async (url: string) => new Response(JSON.stringify(respond(String(url))), { headers: { "x-ratelimit-requests-remaining": "90" } })) as unknown as typeof fetch });
    const found = await source.findMatchStats("Milan", "Como", Date.UTC(2026, 11, 13, 19));
    expect(found).toMatchObject({ cornersHome: 6, cornersAway: 4, offsidesHome: 3, offsidesAway: 1, yellowHome: 2, redAway: 1 });
  });
});
