import { describe, expect, it } from "vitest";
import { createFootballDataSource } from "../src/domain/matches/football-data-source.js";

const csv = "Div,Date,HomeTeam,AwayTeam,FTHG,FTAG,HS,AS,HST,AST,HC,AC,HY,AY,HR,AR\nI1,13/12/25,Milan,Como,2,0,14,9,5,2,6,4,2,1,1,0\n";
describe("finished match statistics for coupon settlement", () => {
  it("finds corners, shots and cards of a finished match by teams and date", async () => {
    const source = createFootballDataSource({ leagues: ["I1"], fetchImpl: (async () => new Response(csv)) as typeof fetch, now: () => Date.UTC(2025, 11, 20) });
    const found = await source.findMatchStats("Milan", "Como", Date.UTC(2025, 11, 13, 19));
    expect(found).toMatchObject({ cornersHome: 6, cornersAway: 4, shotsHome: 14, shotsOnTargetAway: 2, yellowHome: 2, redHome: 1 });
    expect(await source.findMatchStats("Milan", "Como", Date.UTC(2025, 10, 1))).toBeNull();
  });
});

describe("goal history from football-data", () => {
  it("returns finished matches with goals and half-time goals, spelled like the clicked teams", async () => {
    const body = "Div,Date,HomeTeam,AwayTeam,FTHG,FTAG,HTHG,HTAG\nD1,10/12/25,Dortmund,Bayern Munich,2,1,1,0\nD1,03/12/25,Werder Bremen,Dortmund,0,3,0,2\n";
    const source = createFootballDataSource({ leagues: ["D1"], fetchImpl: (async () => new Response(body)) as typeof fetch, now: () => Date.UTC(2025, 11, 20) });
    const rows = await source.recentGoalMatches("Borussia Dortmund", "Bayern Munchen", "Almanya Bundesliga");
    expect(rows.length).toBeGreaterThanOrEqual(2);
    expect(rows.every(r => r.competition === "Almanya Bundesliga")).toBe(true);
    expect(rows.some(r => r.homeTeam === "Borussia Dortmund" && r.homeGoals === 2 && r.homeFirstHalfGoals === 1)).toBe(true);
  });
});

describe("team name aliases and matched-match display", () => {
  it("maps Nesine abbreviations found on the live list to football-data names", async () => {
    const { findCsvTeamName } = await import("../src/domain/matches/football-data-source.js");
    const names = ["Man United", "Nott'm Forest", "Greuther Furth", "Nacional", "Arsenal"];
    expect(findCsvTeamName("Man. Utd", names)).toBe("Man United");
    expect(findCsvTeamName("Nottingham F.", names)).toBe("Nott'm Forest");
    expect(findCsvTeamName("G. Furth", names)).toBe("Greuther Furth");
    expect(findCsvTeamName("N. Madeira", names)).toBe("Nacional");
  });
  it("returns which match was matched", async () => {
    const csv2 = "Div,Date,HomeTeam,AwayTeam,FTHG,FTAG,HS,AS,HST,AST,HC,AC,HY,AY,HR,AR\nI1,13/12/25,Milan,Como,2,0,14,9,5,2,6,4,2,1,1,0\n";
    const source = createFootballDataSource({ leagues: ["I1"], fetchImpl: (async () => new Response(csv2)) as typeof fetch, now: () => Date.UTC(2025, 11, 20) });
    expect((await source.findMatchStats("Milan", "Como", Date.UTC(2025, 11, 13, 19)))?.matchedAs).toBe("Milan – Como · 13.12.2025");
  });
});
