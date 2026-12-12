import { describe, expect, it } from "vitest";
import { buildHistoricalTeamProfile, type HistoricalTeamMatch } from "../src/domain/analysis/historical-profile.js";

const asOf = new Date("2026-12-10T00:00:00Z");
const rows: HistoricalTeamMatch[] = [
 {status:"completed",matchId:"1",competition:"Türkiye Süper Lig",kickoff:"2026-10-01T18:00:00Z",homeTeam:"Fenerbahçe",awayTeam:"Adana",homeGoals:2,awayGoals:0,homeFirstHalfGoals:1,awayFirstHalfGoals:0,homeXg:1.8,homeOpponentStrength:70},
 {status:"completed",matchId:"2",competition:"Türkiye Süper Lig",kickoff:"2026-10-08T18:00:00Z",homeTeam:"Rakip A",awayTeam:"Fenerbahce",homeGoals:1,awayGoals:1,homeFirstHalfGoals:0,awayFirstHalfGoals:1,awayXg:1.2,awayOpponentStrength:55},
 {status:"completed",matchId:"3",competition:"Türkiye Süper Lig",kickoff:"2026-10-15T18:00:00Z",homeTeam:"Fenerbahçe",awayTeam:"Rakip B",homeGoals:3,awayGoals:1},
 {status:"completed",matchId:"4",competition:"Türkiye Süper Lig",kickoff:"2026-10-20T18:00:00Z",homeTeam:"Rakip C",awayTeam:"Rakip D",homeGoals:0,awayGoals:2,homeFirstHalfGoals:0,awayFirstHalfGoals:1},
];
const build=(data:HistoricalTeamMatch[], min=3, max=10) =>
 buildHistoricalTeamProfile(data,"Fenerbahçe","Türkiye Süper Lig",{minimumMatches:min,maximumMatches:max,asOf});
describe("historical team profile",()=>{
 it("calculates overall, home/away and league evidence without inventing metrics",()=>{
  const r=build(rows);
  expect(r.status).toBe("ready");
  expect(r.teamProfile?.overall.matches).toBe(3);
  expect(r.teamProfile?.overall.goalsForPerMatch).toBe(2);
  expect(r.teamProfile?.home.matches).toBe(2);
  expect(r.teamProfile?.away.matches).toBe(1);
  expect(r.teamProfile?.overall.firstHalfGoalsForPerMatch).toBe(1);
  expect(r.teamProfile?.overall.firstHalfGoalsAgainstPerMatch).toBe(0.5);
  expect(r.teamProfile?.overall.firstHalfMatches).toBe(2);
  expect(r.teamProfile?.overall.secondHalfMatches).toBe(2);
  expect(r.teamProfile?.overall.secondHalfGoalsAgainstPerMatch).toBe(0);
  expect(r.teamProfile?.overall.xgForPerMatch).toBe(1.5);
  expect(r.teamProfile?.overall.xgMatches).toBe(2);
  expect(r.teamProfile?.home.averageOpponentStrength).toBe(70);
  expect(r.teamProfile?.home.opponentStrengthMatches).toBe(1);
  expect(r.teamProfile?.overall.opponentStrengthMatches).toBe(2);
  expect(r.teamProfile?.away.secondHalfGoalsForPerMatch).toBe(0);
  expect(r.teamProfile?.evidenceMatchIds).toEqual(["3","2","1"]);
  expect(r.leagueBaseline?.matches).toBe(4);
  expect(r.leagueBaseline?.firstHalfMatches).toBe(3);
  expect(r.leagueBaseline?.secondHalfMatches).toBe(3);
 });
 it("returns insufficient data below minimum",()=>expect(build(rows.slice(0,2)).status).toBe("insufficient_data"));
 it("rejects duplicate IDs",()=>expect(build([...rows,{...rows[0]}]).reason).toBe("duplicate_match_id"));
 it("rejects future matches",()=>expect(build([{...rows[0],kickoff:"2027-01-01T00:00:00Z"}]).reason).toBe("invalid_or_incomplete_match_record"));
 it("uses only the latest requested N matches",()=>{
  const r=build(rows,2,2);
  expect(r.teamProfile?.evidenceMatchIds).toEqual(["3","2"]);
 });
 it("rejects non-completed fixtures",()=>expect(build([{...rows[0],status:"scheduled"} as unknown as HistoricalTeamMatch]).reason).toBe("invalid_or_incomplete_match_record"));
 it("rejects identical home and away teams",()=>expect(build([{...rows[0],awayTeam:"Fenerbahçe"}]).reason).toBe("invalid_or_incomplete_match_record"));
 it("does not mix competitions",()=>expect(buildHistoricalTeamProfile(rows,"Fenerbahçe","Türkiye Kupası",{asOf}).status).toBe("insufficient_data"));
 it("rejects impossible half-time score",()=>expect(build([{...rows[0],homeFirstHalfGoals:3}]).reason).toBe("invalid_or_incomplete_match_record"));
 it("leaves missing half-time and xG data unavailable",()=>{
  const r=build(rows);
  expect(r.teamProfile?.home.firstHalfGoalsForPerMatch).toBe(1);
  expect(r.teamProfile?.home.firstHalfMatches).toBe(1);
  expect(r.teamProfile?.home.secondHalfMatches).toBe(1);
  expect(r.teamProfile?.home.xgForPerMatch).toBe(1.8);
 });
});
