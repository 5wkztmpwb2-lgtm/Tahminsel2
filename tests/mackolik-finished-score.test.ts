import { describe, expect, it } from "vitest";
import { createMackolikPublicMatchSource, parseMackolikFinishedScore } from "../src/domain/matches/mackolik-public-source.js";

function row(over: Record<number, unknown> = {}, home = "Rizespor", away = "Başakşehir") {
  const r: unknown[] = new Array(38).fill("");
  Object.assign(r, { 0: 101, 1: 1, 2: home, 3: 2, 4: away, 6: "MS", 7: "1-0", 12: 2, 13: 0, 14: "9", 16: "17:00", 29: "2", 30: "0", 31: "1", 32: "0", 35: "13/12/2026", 36: ["", "Türkiye", "", "Süper Lig"] }, over);
  return r;
}
const fixture0 = { nesineMatchId: "n1", homeTeam: "Rizespor", awayTeam: "Başakşehir", competition: "Süper Lig", kickoff: "2026-12-13T14:00:00.000Z" };
const fixture = fixture0;

describe("parseMackolikFinishedScore", () => {
  it("reads verified finished rows", () => {
    expect(parseMackolikFinishedScore(row())).toEqual({ homeFullTime: 2, awayFullTime: 0, homeFirstHalf: 1, awayFirstHalf: 0 });
    expect(parseMackolikFinishedScore(row({ 12: 3, 13: 1, 29: "3", 30: "1" }, "Göztepe", "Konyaspor")))
      .toEqual({ homeFullTime: 3, awayFullTime: 1, homeFirstHalf: 1, awayFirstHalf: 0 });
    expect(parseMackolikFinishedScore(row({ 7: "2-1", 12: 2, 13: 1, 29: "2", 30: "1", 31: "2", 32: "1" })))
      .toEqual({ homeFullTime: 2, awayFullTime: 1, homeFirstHalf: 2, awayFirstHalf: 1 });
  });
  it("rejects unfinished, inconsistent or short rows", () => {
    expect(parseMackolikFinishedScore(row({ 6: "45'" }))).toBeNull();
    expect(parseMackolikFinishedScore(row({ 29: "1" }))).toBeNull();
    expect(parseMackolikFinishedScore(row({ 31: "0" }))).toBeNull();
    expect(parseMackolikFinishedScore(row({ 7: "3-0", 31: "3" }))).toBeNull();
    expect(parseMackolikFinishedScore(row({ 12: "x" }))).toBeNull();
    expect(parseMackolikFinishedScore([1, 2, 3])).toBeNull();
  });
});

describe("findResultForNesineMatch", () => {
  const make = (rows: unknown[]) => createMackolikPublicMatchSource({
    fetchImpl: (async () => new Response(JSON.stringify({ m: rows }), { status: 200 })) as typeof fetch,
  });
  it("returns the score for a unique match", async () => {
    expect(await make([row()]).findResultForNesineMatch(fixture)).toEqual({
      status: "played", score: { homeFullTime: 2, awayFullTime: 0, homeFirstHalf: 1, awayFirstHalf: 0 } });
  });
  it("reports not_finished and not_found", async () => {
    expect(await make([row({ 6: "" })]).findResultForNesineMatch(fixture)).toEqual({ status: "not_finished" });
    expect(await make([row({}, "X", "Y")]).findResultForNesineMatch(fixture)).toEqual({ status: "not_found" });
    expect(await make([row(), row({ 0: 102 })]).findResultForNesineMatch(fixture)).toEqual({ status: "not_found" });
  });
  it("matches Maçkolik's longer team names when kickoff agrees", async () => {
    const src = createMackolikPublicMatchSource({
      fetchImpl: (async () => new Response(JSON.stringify({ m: [row({}, "Çaykur Rizespor", "Başakşehir FK")] }), { status: 200 })) as typeof fetch,
    });
    expect((await src.findResultForNesineMatch(fixture)).status).toBe("played");
  });
  it("rejects a same-named row at a different time", async () => {
    const src = createMackolikPublicMatchSource({
      fetchImpl: (async () => new Response(JSON.stringify({ m: [row({ 16: "21:00" })] }), { status: 200 })) as typeof fetch,
    });
    expect((await src.findResultForNesineMatch(fixture)).status).toBe("not_found");
  });
});
