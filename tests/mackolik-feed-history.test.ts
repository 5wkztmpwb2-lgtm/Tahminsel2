import { describe, expect, it } from "vitest";
import { createFeedHistoryLoader } from "../src/domain/matches/mackolik-feed-history.js";

function row(id: number, home: string, away: string, ft: [number, number], ht: [number, number], date: string, league = "Süper Lig") {
  const r: unknown[] = new Array(38).fill("");
  Object.assign(r, { 0: id, 2: home, 4: away, 6: "MS", 7: ht[0] + "-" + ht[1], 12: ft[0], 13: ft[1], 16: "17:00",
    29: String(ft[0]), 30: String(ft[1]), 31: String(ht[0]), 32: String(ht[1]), 35: date, 36: [1, "Türkiye", 1, league] });
  return r;
}
const fixture = { nesineMatchId: "n", homeTeam: "Rizespor", awayTeam: "Başakşehir", competition: "Süper Lig", kickoff: "2026-12-15T17:00:00.000Z" };
const now = () => new Date("2026-12-14T12:00:00Z");

describe("feed history loader", () => {
  it("returns same-league finished matches and renames clicked teams to Nesine names", async () => {
    const calls: string[] = [];
    const load = createFeedHistoryLoader({ now, days: 7, fetchImpl: (async (url: string) => {
      calls.push(url);
      const d = new URL(url).searchParams.get("date")!;
      const rows = d === "13/12/2026"
        ? [row(1, "Çaykur Rizespor", "Başakşehir FK", [2, 0], [1, 0], d), row(2, "Başka", "Takım", [1, 1], [0, 1], d, "Başka Lig")]
        : d === "12/12/2026" ? [row(3, "Galatasaray", "Çaykur Rizespor", [0, 3], [0, 1], d)] : [];
      return new Response(JSON.stringify({ m: rows }), { status: 200 });
    }) as unknown as typeof fetch });
    const matches = await load(fixture);
    expect(calls).toHaveLength(7);
    expect(matches.map(m => m.matchId).sort()).toEqual(["1", "3"]);
    expect(matches.find(m => m.matchId === "1")).toMatchObject({ homeTeam: "Rizespor", awayTeam: "Başakşehir", homeFirstHalfGoals: 1, competition: "Süper Lig" });
    const first = matches.find(m => m.matchId === "1")!;
    expect(first.homeOpponentStrength).toBeGreaterThanOrEqual(0);
    expect(first.awayOpponentStrength).toBeLessThanOrEqual(100);
    await load(fixture);
    expect(calls).toHaveLength(7); // cached
  });
  it("survives failing days and returns [] when the teams are not found", async () => {
    const load = createFeedHistoryLoader({ now, days: 2, fetchImpl: (async () => new Response("no", { status: 500 })) as typeof fetch });
    expect(await load(fixture)).toEqual([]);
  });
});

describe("adaptive window", () => {
  it("stops after the first week when both teams already have enough matches", async () => {
    const calls: string[] = [];
    const rows = (d: string) => {
      const day = Number(d.slice(0, 2));
      return [
        row(day * 10 + 1, "Çaykur Rizespor", "Takım" + day, [1, 0], [0, 0], d),
        row(day * 10 + 2, "Başakşehir FK", "Rakip" + day, [2, 1], [1, 0], d),
        row(day * 10 + 3, "X" + day, "Çaykur Rizespor", [0, 0], [0, 0], d),
        row(day * 10 + 4, "Y" + day, "Başakşehir FK", [1, 1], [0, 1], d),
      ];
    };
    const load = createFeedHistoryLoader({ now, days: 84, fetchImpl: (async (url: string) => {
      calls.push(url);
      return new Response(JSON.stringify({ m: rows(new URL(url).searchParams.get("date")!) }), { status: 200 });
    }) as unknown as typeof fetch });
    const matches = await load(fixture);
    expect(calls.length).toBe(7);
    expect(matches.length).toBeGreaterThan(10);
  });
});
