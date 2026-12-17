import { describe, expect, it, vi } from "vitest";
import { combineStatSources, createFootballDataSource, findCsvTeamName, parseFootballDataCsv, seasonCode } from "../src/domain/matches/football-data-source.js";
import { loadTeamStatsProfiles } from "../src/application/team-stats-profile.js";

const header = "Div,Date,Time,HomeTeam,AwayTeam,FTHG,FTAG,FTR,HS,AS,HST,AST,HF,AF,HC,AC,HY,AY,HR,AR";
const row = (d: string, h: string, a: string, hc: number, ac: number, hy = 2, ay = 1) =>
  ["N1", d, "20:00", h, a, 2, 1, "H", 14, 9, 6, 3, 11, 12, hc, ac, hy, ay, 0, 1].join(",");
const csv = [header,
  row("01/11/2026", "Ajax", "Utrecht", 7, 3), row("08/11/2026", "Feyenoord", "Ajax", 4, 8), row("15/11/2026", "Ajax", "Twente", 6, 2),
  row("22/11/2026", "Heerenveen", "Ajax", 3, 9), row("29/11/2026", "Ajax", "Zwolle", 8, 1),
  row("01/11/2026", "Getafe", "Espanol", 5, 6), row("08/11/2026", "Getafe", "Betis", 4, 4), row("15/11/2026", "Sevilla", "Getafe", 6, 2), row("22/11/2026", "Getafe", "Celta", 3, 5),
].join("\r\n");

const mockFetch = () => vi.fn(async (input: RequestInfo | URL) => {
  const url = String(input);
  if (url.includes("/2627/N1.csv")) return new Response(csv, { status: 200 });
  return new Response("missing", { status: 404 });
}) as unknown as typeof fetch;

const NOW = Date.UTC(2026, 11, 17);

describe("football-data.co.uk source", () => {
  it("chooses the season file from the date", () => {
    expect(seasonCode(Date.UTC(2026, 11, 17))).toBe("2627");
    expect(seasonCode(Date.UTC(2027, 2, 1))).toBe("2627");
    expect(seasonCode(Date.UTC(2026, 7, 1))).toBe("2627");
    expect(seasonCode(Date.UTC(2026, 5, 1))).toBe("2526");
  });
  it("parses corners, shots and cards", () => {
    const rows = parseFootballDataCsv("N1", csv);
    expect(rows[0]).toMatchObject({ home: "Ajax", away: "Utrecht", home_: { corners: 7, shots: 14, yellow: 2 }, away_: { corners: 3, red: 1 } });
  });
  it("matches Nesine spellings to the file's spellings", () => {
    const names = ["Ajax", "Espanol", "Man City", "Ajax U19", "Sp Braga", "Besiktas"];
    expect(findCsvTeamName("Ajax", names)).toBe("Ajax");
    expect(findCsvTeamName("Espanyol", names)).toBe("Espanol");
    expect(findCsvTeamName("Manchester City", names)).toBe("Man City");
    expect(findCsvTeamName("Beşiktaş", names)).toBe("Besiktas");
    expect(findCsvTeamName("Galatasaray", names)).toBeNull();
  });
  it("builds corner/card/shot profiles from each team's last matches", async () => {
    const source = createFootballDataSource({ fetchImpl: mockFetch(), now: () => NOW, leagues: ["N1", "SP1"] });
    const fixture = { homeTeam: "Ajax", awayTeam: "Getafe", competition: "x", kickoff: "2026-12-20T20:00:00+03:00" };
    const r = await loadTeamStatsProfiles(fixture, source);
    expect(r.profile?.homeSample).toBe(5);
    expect(r.profile?.homeFor).toBe(7.6);
    expect(r.cards).not.toBeNull();
    expect(r.shots?.homeFor).toBe(12);
  });
  it("combines sources: second source is used when the first has too few matches", async () => {
    const first = { recentStats: async () => ({ rows: [], notes: ["csv_takim_yok"] }), remainingRequests: () => null };
    const second = { recentStats: async () => ({ rows: [1, 2, 3].map(i => ({ fixtureId: i, kickoff: "", for: { corners: 5 }, against: { corners: 4 } })), notes: [] }), remainingRequests: () => 50 };
    const combined = combineStatSources([{ name: "csv", source: first }, { name: "api", source: second }]);
    const r = await combined.recentStats("X");
    expect(r.rows).toHaveLength(3);
    expect(r.notes).toContain("csv:csv_takim_yok");
    expect(combined.remainingRequests()).toBe(50);
  });
});
