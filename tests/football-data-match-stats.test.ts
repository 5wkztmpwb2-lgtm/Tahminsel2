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
