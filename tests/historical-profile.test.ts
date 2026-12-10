import { describe, expect, it } from "vitest";
import { buildHistoricalTeamProfile, type HistoricalTeamMatch } from "../src/domain/analysis/historical-profile.js";

const rows: HistoricalTeamMatch[] = [
 { status:"completed", matchId:"1", competition:"Türkiye Süper Lig", kickoff:"2026-10-01T18:00:00Z", homeTeam:"Fenerbahçe", awayTeam:"Adana", homeGoals:2, awayGoals:0, homeFirstHalfGoals:1, awayFirstHalfGoals:0, homeXg:1.8, homeOpponentStrength:70 },
 { status:"completed", matchId:"2", competition:"Türkiye Süper Lig", kickoff:"2026-10-08T18:00:00Z", homeTeam:"Rakip A", awayTeam:"Fenerbahce", homeGoals:1, awayGoals:1, homeFirstHalfGoals:0, awayFirstHalfGoals:1, awayXg:1.2, awayOpponentStrength:55 },
 { status:"completed", matchId:"3", competition:"Türkiye Süper Lig", kickoff:"2026-10-15T18:00:00Z", homeTeam:"Fenerbahçe", awayTeam:"Rakip B", homeGoals:3, awayGoals:1 },
 { status:"completed", matchId:"4", competition:"Türkiye Süper Lig", kickoff:"2026-10-20T18:00:00Z", homeTeam:"Rakip C", awayTeam:"Rakip D", homeGoals:0, awayGoals:2, homeFirstHalfGoals:0, awayFirstHalfGoals:1 },
];
describe("historical team profile", () => {
 it("calculates overall, home/away and league evidence without inventing missing metrics", () => {
  const result=buildHistoricalTeamProfile(rows,"FENERBAHCE","Türkiye Süper Lig");
  expect(result.status).toBe("ready");
  expect(result.teamProfile?.overall.matches).toBe(3);
  expect(result.teamProfile?.overall.goalsForPerMatch).toBe(2);
  expect(result.teamProfile?.home.matches).toBe(2);
  expect(result.teamProfile?.away.matches).toBe(1);
  expect(result.teamProfile?.overall.firstHalfGoalsForPerMatch).toBe(2/3);
  expect(result.teamProfile?.overall.xgForPerMatch).toBe(1.5);
  expect(result.teamProfile?.home.averageOpponentStrength).toBe(70);
  expect(result.teamProfile?.away.secondHalfGoalsForPerMatch).toBe(0);
  expect(result.teamProfile?.evidenceMatchIds).toEqual(["1","2","3"]);
  expect(result.leagueBaseline?.matches).toBe(4);
 });
 it("returns insufficient data below the sample threshold", () => {
  expect(buildHistoricalTeamProfile(rows.slice(0,2),"Fenerbahçe","Türkiye Süper Lig").status).toBe("insufficient_data");
 });
 it("rejects duplicate match IDs and future fixtures", () => {
  expect(buildHistoricalTeamProfile([...rows, {...rows[0], matchId:"1"}], "Fenerbahçe","Türkiye Süper Lig").reason).toBe("duplicate_match_id");
  expect(buildHistoricalTeamProfile([{...rows[0], kickoff:"2027-01-01T00:00:00Z"}], "Fenerbahçe","Türkiye Süper Lig").reason).toBe("invalid_or_incomplete_match_record");
 });
 it("uses the latest N team matches", () => {
  const result=buildHistoricalTeamProfile(rows,"Fenerbahçe","Türkiye Süper Lig",2,2);
  expect(result.teamProfile?.evidenceMatchIds).toEqual(["3","2"]);
 });
 it("does not mix competitions", () => {
  expect(buildHistoricalTeamProfile(rows,"Fenerbahçe","Türkiye Kupası").status).toBe("insufficient_data");
 });
 it("rejects malformed or impossible half-time data", () => {
  expect(buildHistoricalTeamProfile([{...rows[0],homeFirstHalfGoals:3}], "Fenerbahçe","Türkiye Süper Lig").reason).toBe("invalid_or_incomplete_match_record");
 });
 it("does not invent unavailable first-half or xG observations", () => {
  const result=buildHistoricalTeamProfile(rows,"Fenerbahçe","Türkiye Süper Lig");
  expect(result.teamProfile?.overall.xgForPerMatch).toBe(1.5);
  expect(result.teamProfile?.overall.firstHalfGoalsForPerMatch).toBe(2/3);
  expect(result.teamProfile?.home.firstHalfGoalsForPerMatch).toBe(1);
 });
});
