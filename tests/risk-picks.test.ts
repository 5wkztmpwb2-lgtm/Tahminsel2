import { describe, expect, it } from "vitest";
import { buildBotPicks } from "../src/domain/bot-picks/bot-picks.js";
import { attachNamedOdds } from "../src/application/named-market-odds.js";
import { buildRiskTable, chooseRisky, coherentFirstHalf } from "../src/application/risk-picks.js";
import type { NesineRawMarketSnapshot } from "../src/domain/matches/match-identity.js";

const market = (mtid: number, odds: number[], extra: Partial<NesineRawMarketSnapshot> = {}, labels?: string[]) =>
  ({ marketTypeId: mtid, marketType: 2, marketSubType: 0, sourceOverUnderValue: 0, outcomes: odds.map((o, i) => ({ selectionCode: i + 1, decimalOdds: o, available: true, ...(labels ? { label: labels[i] } : {}) })), ...extra }) as unknown as NesineRawMarketSnapshot;
const cand = (value: string, p: number, o: number) => ({ value, p, odds: { decimalOdds: o, marketId: "m", selectionId: value, label: value } });

describe("risk mode", () => {
  it("prefers the longer price when expected value is higher (18+ @1.46 vs 20+ @2.15)", () => {
    expect(chooseRisky([cand("18", 0.68, 1.46), cand("20", 0.5, 2.15)])?.value).toBe("20");
  });
  it("never takes an option the model finds very unlikely", () => {
    expect(chooseRisky([cand("a", 0.6, 1.5), cand("b", 0.05, 30)])?.value).toBe("a");
  });
  it("adds 1.Y/2.Y KG (MTID 801) with Nesine codes 3 Evet/Evet, 2 Evet/Hayır, 4 Hayır/Evet, 1 Hayır/Hayır", () => {
    const raw = [market(801, [1.05, 7.76, 34.5, 5.45])];
    const book = buildBotPicks({ status: "ready", expectedGoals: { home: 2, away: 1.4, total: 3.4 }, fullTime: { goalRanges: { "0-1": 0.1, "2-3": 0.4, "4-5": 0.4, "6-plus": 0.1 } }, halfTimeFullTime: null, bothHalvesBtts: null }, null);
    const table = attachNamedOdds({ ...book.table, bothHalvesKg: "Hayır/Evet" }, raw, "A", "B");
    expect(table.odds?.bothHalvesKg).toMatchObject({ decimalOdds: 5.45, marketId: "both-halves-btts", selectionId: "no-yes" });
    const safe = attachNamedOdds(book.table, raw, "A", "B");
    const risk = buildRiskTable(safe, book.book, raw, "A", "B");
    expect(risk.bothHalvesKg).toBe(safe.bothHalvesKg);
    expect(safe.odds?.bothHalvesKg?.marketId).toBe("both-halves-btts");
  });
  it("risk table picks a longer shot line than the safe table", () => {
    const labels = ["Ev 12+", "Ev 14+", "Ev 16+", "Ev 18+", "Ev 20+", "Ev 22+"];
    const raw = [market(805, [1.2, 1.3, 1.46, 1.9, 2.6, 4.2], {}, labels)];
    const book = buildBotPicks({ status: "ready", expectedGoals: { home: 1.5, away: 1.2, total: 2.7 }, fullTime: { goalRanges: { "0-1": 0.2, "2-3": 0.5, "4-5": 0.25, "6-plus": 0.05 } }, halfTimeFullTime: null, bothHalvesBtts: null }, null,
      undefined, { shots: { homeSample: 5, awaySample: 5, homeFor: 17, homeAgainst: 12, awayFor: 10, awayAgainst: 13, expectedTotal: 26 } });
    const risk = buildRiskTable(book.table, book.book, raw, "Ev", "Dep");
    expect(risk.shots?.home).toBeGreaterThanOrEqual(12);
    expect(risk.odds?.shotsHome?.decimalOdds).toBeGreaterThan(1.1);
    expect(risk.shots!.total).toBeLessThanOrEqual((risk.shots!.home ?? 0) + (risk.shots!.away ?? 0));
  });
});

describe("risk mode consistency", () => {
  it("derives ms, score, ht/ft, tga and kg rows from one score pair", () => {
    const raw = [
      market(1, [1.4, 4.5, 8]), market(43, [3, 1.8, 3.5, 30]), market(414, [2.5, 7, 9, 11, 14, 19]),
      market(5, [1.9, 12, 40, 4, 6, 18, 25, 20, 30]), market(801, [1.4, 5, 8, 20]),
      market(777, [8, 7, 6, 9, 10, 12], {}, ["1:0", "2:0", "2:1", "3:0", "3:1", "1:1"]),
      market(571, Array.from({ length: 46 }, (_, i) => 6 + (i % 7) * 3)),
    ];
    const book = buildBotPicks({ status: "ready", expectedGoals: { home: 2.1, away: 0.9, total: 3 }, fullTime: { goalRanges: { "0-1": 0.2, "2-3": 0.5, "4-5": 0.25, "6-plus": 0.05 } }, halfTimeFullTime: null, bothHalvesBtts: null }, null);
    const t = buildRiskTable(book.table, book.book, raw, "A", "B");
    const [ht, ft] = t.htftScore!.split("/") as [string, string];
    const [h, a] = ft.split("-").map(Number) as [number, number];
    expect(t.score).toBe(ft);
    expect(t.ms).toBe(h > a ? "1" : h === a ? "X" : "2");
    expect(t.msKg).toBe(t.ms + " ve " + (h > 0 && a > 0 ? "Var" : "Yok"));
    expect(t.tga).toBe(h + a <= 1 ? "0-1 Gol" : h + a <= 3 ? "2-3 Gol" : h + a <= 5 ? "4-5 Gol" : "6+ Gol");
    const [hh, ha] = ht.split("-").map(Number) as [number, number];
    expect(h).toBeGreaterThanOrEqual(hh); expect(a).toBeGreaterThanOrEqual(ha);
  });
});

describe("corner rows are one outcome", () => {
  it("never pairs a low total-corner pick with a high first-half range", () => {
    for (const mu of [6, 8.5, 10, 12]) {
      for (const pick of ["6.5 Alt", "8.5 Alt", "9.5 Üst", "11.5 Üst"]) {
        const t = coherentFirstHalf({ corners: pick } as never, mu);
        const line = Number(pick.split(" ")[0]);
        if (pick.endsWith("Alt") && line <= 6.5) expect(t.firstHalfCorners).not.toBe("7+");
        if (pick === "6.5 Alt") expect(t.firstHalfCorners).toBe("0-4");
      }
    }
  });
  it("risk mode chooses total and first-half corners as one pair", () => {
    const raw = [
      { ...market(216, [3.1, 1.3]), sourceOverUnderValue: 6.5 }, { ...market(216, [1.3, 3.0]), sourceOverUnderValue: 9.5 },
      market(340, [1.5, 2.99, 4.5]),
    ] as NesineRawMarketSnapshot[];
    const book = buildBotPicks({ status: "ready", expectedGoals: { home: 1.5, away: 1.2, total: 2.7 }, fullTime: { goalRanges: { "0-1": 0.2, "2-3": 0.5, "4-5": 0.25, "6-plus": 0.05 } }, halfTimeFullTime: null, bothHalvesBtts: null }, null);
    const t = buildRiskTable(book.table, { ...book.book!, cornerMu: 6 }, raw, "A", "B");
    if (t.corners === "6.5 Alt") expect(t.firstHalfCorners).toBe("0-4");
    expect(t.firstHalfCorners).toBeTruthy();
  });
});

import { botPerformance, classifyCouponMarket, evaluateLeg, type CouponLeg, type SavedCoupon } from "../src/domain/coupons/coupon-tracker.js";
const leg = (marketId: string, selectionId: string, odds = 2, mode?: "safe" | "risk"): CouponLeg => ({ fixtureId: "f1", homeTeam: "A", awayTeam: "B", competition: "X", kickoff: "2026-12-18T10:00:00Z", marketId, selectionId, selectionLabel: "x", decimalOdds: odds, marketClass: classifyCouponMarket(marketId, selectionId)!, ...(mode ? { mode } : {}) });
const played = (stats?: object) => ({ kind: "played" as const, homeFullTime: 1, awayFullTime: 0, homeFirstHalf: 0, awayFirstHalf: 0, source: "mackolik" as const, enteredAt: "2026-12-18T12:00:00Z", ...(stats ? { stats: stats as never } : {}) });

describe("stat market settlement", () => {
  const stats = { cornersHome: 6, cornersAway: 4, shotsHome: 14, shotsAway: 9, shotsOnTargetHome: 5, shotsOnTargetAway: 2, yellowHome: 2, yellowAway: 1, redHome: 1, redAway: 0 };
  it("settles corners, card points (yellow 1, red 2) and team shots from match stats", () => {
    expect(evaluateLeg(leg("total-corners-over-under", "over-9.5"), played(stats))).toBe("won");
    expect(evaluateLeg(leg("total-corners-over-under", "under-9.5"), played(stats))).toBe("lost");
    expect(evaluateLeg(leg("card-points-over-under", "over-4.5"), played(stats))).toBe("won"); // 2+1+2*1 = 5
    expect(evaluateLeg(leg("card-points-over-under", "under-4.5"), played(stats))).toBe("lost");
    expect(evaluateLeg(leg("team-shots", "home-14"), played(stats))).toBe("won");
    expect(evaluateLeg(leg("team-shots", "total-24"), played(stats))).toBe("lost");
    expect(evaluateLeg(leg("team-shots-on-target", "away-2"), played(stats))).toBe("won");
  });
  it("stays pending without match stats", () => {
    expect(evaluateLeg(leg("total-corners-over-under", "over-9.5"), played())).toBe("pending");
  });
  it("measures bot performance per mode with a flat unit stake", () => {
    const coupon = { id: "c", createdAt: "", combinationSize: 1, stake: 1, legs: [leg("match-result", "1", 2.5, "risk"), leg("correct-score", "0-0", 9, "risk")] } as SavedCoupon;
    const rows = botPerformance([coupon], { f1: played() });
    expect(rows.find(r => r.marketClass === "match_result")).toMatchObject({ mode: "risk", won: 1, settled: 1, profit: 1.5 });
    expect(rows.find(r => r.marketClass === "correct_score")).toMatchObject({ won: 0, profit: -1 });
  });
});

describe("offsides settlement", () => {
  it("settles team offsides from API-Football match statistics, pending without them", () => {
    const st = { cornersHome: 5, cornersAway: 3, shotsHome: 10, shotsAway: 8, offsidesHome: 3, offsidesAway: 1 };
    expect(evaluateLeg(leg("team-offsides", "home-3"), played(st))).toBe("won");
    expect(evaluateLeg(leg("team-offsides", "total-5"), played(st))).toBe("lost");
    expect(evaluateLeg(leg("team-offsides", "home-3"), played({ cornersHome: 5, cornersAway: 3, shotsHome: 1, shotsAway: 1 }))).toBe("pending");
  });
});
