import { describe, expect, it } from "vitest";
import { attachNesineOdds } from "../src/application/pick-odds.js";
import type { PickTable } from "../src/domain/bot-picks/bot-picks.js";

const base: PickTable = {
  ms: "2", msKg: "2 ve Var", htft: "X/2", score: "1-2", htftScore: "1-1/1-2", corners: "10.5 Üst", firstHalfCorners: "0-4",
  cards: "Toplam 5.5 Üst", shots: null, shotsOnTarget: null, offsides: null, tga: "2-3 Gol",
};
const quotes = [
  { marketId: "match-result", selectionId: "2", decimalOdds: 2.4 },
  { marketId: "half-time-full-time", selectionId: "X-2", decimalOdds: 6.1 },
  { marketId: "total-goals-range", selectionId: "2-3", decimalOdds: 1.9 },
  { marketId: "total-corners-over-under", selectionId: "over", line: 9.5, decimalOdds: 2.05 },
  { marketId: "total-corners-over-under", selectionId: "over", line: 11.5, decimalOdds: 3.1 },
  { marketId: "first-half-corners-over-under", selectionId: "under", line: 4.5, decimalOdds: 2.27 },
];

describe("attachNesineOdds", () => {
  it("prices every pick whose market exists and leaves the rest without odds", () => {
    const t = attachNesineOdds(base, quotes);
    expect(t.odds!.ms).toMatchObject({ decimalOdds: 2.4, marketId: "match-result", selectionId: "2" });
    expect(t.odds!.htft).toMatchObject({ decimalOdds: 6.1, selectionId: "X-2" });
    expect(t.odds!.tga).toMatchObject({ decimalOdds: 1.9, selectionId: "2-3" });
    expect(t.odds!.firstHalfCorners).toMatchObject({ decimalOdds: 2.27, line: 4.5 });
    expect(t.odds!.cards).toBeUndefined();
    expect(t.odds!.msKg).toBeUndefined();
  });
  it("moves a corner pick to the nearest line Nesine offers, keeping the direction", () => {
    const t = attachNesineOdds(base, quotes);
    expect(t.corners).toBe("9.5 Üst"); // 10.5 is not offered; 9.5 and 11.5 are, 9.5 is nearer after tie-break by order
    expect(t.odds!.corners).toMatchObject({ decimalOdds: 2.05, line: 9.5 });
  });
  it("ignores unavailable or price-less quotes", () => {
    const t = attachNesineOdds(base, [{ marketId: "match-result", selectionId: "2", decimalOdds: 2.4, available: false }, { marketId: "half-time-full-time", selectionId: "X-2" }]);
    expect(Object.keys(t.odds!)).toHaveLength(0);
  });
  it("gives no price for the 5-6 range, which has no single Nesine market", () => {
    const t = attachNesineOdds({ ...base, firstHalfCorners: "5-6" }, quotes);
    expect(t.odds!.firstHalfCorners).toBeUndefined();
  });
});
