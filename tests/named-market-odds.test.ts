import { describe, expect, it } from "vitest";
import { HTFT_SCORE_LABELS, attachNamedOdds, htftScoreCode, parseScoreOdds, parseTeamLines } from "../src/application/named-market-odds.js";
import { classifyCouponMarket, couponSelectionLabel, evaluateLeg } from "../src/domain/coupons/coupon-tracker.js";
import type { NesineRawMarketSnapshot } from "../src/domain/matches/match-identity.js";
import type { PickTable } from "../src/domain/bot-picks/bot-picks.js";

const out = (label: string, decimalOdds: number) => ({ label, decimalOdds, available: true });
// Shapes copied from the live Nesine bulletin (Bayern Münih - Werder Bremen).
const raw: NesineRawMarketSnapshot[] = [
  { marketTypeId: 805, outcomes: [out("Bayern Münih 22+", 1.44), out("Bayern Münih 24+", 2.02), out("Bayern Münih 26+", 3.14), out("Werder Bremen 12+", 1.48), out("Werder Bremen 14+", 2.43), out("Werder Bremen 16+", 4.82), out("Toplam 34+", 1.44), out("Toplam 36+", 1.87), out("Toplam 38+", 2.61)] },
  { marketTypeId: 806, outcomes: [out("Bayern Münih 8+", 1.35), out("Bayern Münih 9+", 1.73), out("Bayern Münih 10+", 2.37), out("Werder Bremen 4+", 1.37), out("Werder Bremen 5+", 2), out("Werder Bremen 6+", 3.29), out("Toplam 12+", 1.34), out("Toplam 13+", 1.63), out("Toplam 14+", 2.07), out("Toplam 15+", 2.75)] },
  { marketTypeId: 777, outcomes: [out("1:0", 12.8), out("2:0", 9.05), out("2:1", 7.9)] },
  { marketTypeId: 779, outcomes: [out("0:0", 30), out("2:0", 5.5), out("diğer", 9)] }, // "1. Yarı Skoru": never used for the full-time score
  { marketTypeId: 414, outcomes: [1.9, 2.68, 6.11, 34.5, 9.13, 19.8].map((o, i) => ({ selectionCode: i + 1, decimalOdds: o, available: true })) },
  { marketTypeId: 571, outcomes: [30, 51, 86, 86, 24, 38.5, 86, 30, 51, 51, 23.15, 24.85, 38.5, 86, 17.15, 25.5].map((o, i) => ({ selectionCode: i + 1, decimalOdds: o, available: true })) },
  { marketTypeId: 301, sourceOverUnderValue: 2.5, outcomes: [{ selectionCode: 1, decimalOdds: 2.2, available: true }, { selectionCode: 2, decimalOdds: 1.29, available: true }] },
  { marketTypeId: 301, sourceOverUnderValue: 3.5, outcomes: [{ selectionCode: 1, decimalOdds: 1.43, available: true }, { selectionCode: 2, decimalOdds: 1.86, available: true }] },
  { marketTypeId: 301, sourceOverUnderValue: 4.5, outcomes: [{ selectionCode: 1, decimalOdds: 1.11, available: true }, { selectionCode: 2, decimalOdds: 3.03, available: true }] },
  { marketTypeId: 340, outcomes: [1.85, 2.68, 2.8].map((o, i) => ({ selectionCode: i + 1, decimalOdds: o, available: true })) },
  { marketTypeId: 808, outcomes: [out("Bayern Münih 3+", 1.6), out("Bayern Münih 4+", 2.78), out("Werder Bremen 3+", 1.8), out("Werder Bremen 4+", 3.34), out("Toplam 5+", 1.37), out("Toplam 6+", 1.92), out("Toplam 7+", 2.95)] },
];
const table = (patch: Partial<PickTable>): PickTable => ({ ms: null, msKg: null, htft: null, score: null, htftScore: null, corners: null, firstHalfCorners: null, cards: null, shots: null, shotsOnTarget: null, offsides: null, tga: null, ...patch });

describe("named Nesine markets", () => {
  it("parses team shot lines by team name and total", () => {
    const lines = parseTeamLines(raw, 805, "Bayern Münih", "Werder Bremen")!;
    expect(lines.home.map(l => l.line)).toEqual([22, 24, 26]);
    expect(lines.away.map(l => l.line)).toEqual([12, 14, 16]);
    expect(lines.total.map(l => l.line)).toEqual([34, 36, 38]);
  });
  it("prefers the exact-score market and ignores 'diğer'", () => {
    const scores = parseScoreOdds(raw);
    expect(scores.get("2-0")).toBe(9.05);
    expect(scores.has("diğer")).toBe(false);
    expect(scores.get("0-0")).toBeUndefined(); // 779 is the half-time score market
  });
  it("attaches score and the nearest offered shot lines", () => {
    const result = attachNamedOdds(table({ score: "2-0", shots: { home: 18, away: 16, total: 33 }, shotsOnTarget: { home: 4, away: 5, total: 9 } }), raw, "Bayern Münih", "Werder Bremen");
    expect(result.odds?.score).toMatchObject({ marketId: "correct-score", selectionId: "2-0", decimalOdds: 9.05 });
    expect(result.odds?.shotsHome).toMatchObject({ label: "Bayern Münih 22+", decimalOdds: 1.44 });
    expect(result.odds?.shotsAway).toMatchObject({ label: "Werder Bremen 16+", decimalOdds: 4.82 });
    expect(result.odds?.shotsTotal).toMatchObject({ label: "Toplam 34+", decimalOdds: 1.44 });
    expect(result.odds?.sotAway).toMatchObject({ label: "Werder Bremen 5+", decimalOdds: 2 });
  });
  it("prices Ms+Kg, first-half corner range and offsides from the verified code order", () => {
    const result = attachNamedOdds(table({ msKg: "2 ve Var", firstHalfCorners: "5-6", offsides: { home: 3, away: 3, total: 6 } }), raw, "Bayern Münih", "Werder Bremen");
    expect(result.odds?.msKg).toMatchObject({ marketId: "match-result-and-btts", selectionId: "2-yes", decimalOdds: 9.13 });
    expect(result.odds?.firstHalfCorners).toMatchObject({ selectionId: "5-6", decimalOdds: 2.68 });
    expect(result.odds?.offHome).toMatchObject({ label: "Bayern Münih 3+", decimalOdds: 1.6 });
    expect(result.odds?.offAway).toMatchObject({ label: "Werder Bremen 3+", decimalOdds: 1.8 });
    expect(result.odds?.offTotal).toMatchObject({ label: "Toplam 6+", decimalOdds: 1.92 });
    expect(attachNamedOdds(table({ msKg: "X ve Yok" }), raw, "A", "B").odds?.msKg).toMatchObject({ selectionId: "X-no", decimalOdds: 34.5 });
  });
  it("prices İY/MS skor by the verified code order and settles it", () => {
    expect(attachNamedOdds(table({ htftScore: "1-0/2-0" }), raw, "A", "B").odds?.htftScore).toMatchObject({ marketId: "half-time-full-time-score", selectionId: "1-0/2-0", decimalOdds: 17.15 });
    expect(attachNamedOdds(table({ htftScore: "0-0/0-0" }), raw, "A", "B").odds?.htftScore?.decimalOdds).toBe(30);
    expect(attachNamedOdds(table({ htftScore: "2-2/3-3" }), raw, "A", "B").odds?.htftScore).toBeUndefined();
    expect(classifyCouponMarket("half-time-full-time-score", "1-0/2-0")).toBe("half_time_full_time_score");
    const leg = { fixtureId: "1", homeTeam: "A", awayTeam: "B", competition: "L", kickoff: "2026-12-18T19:30:00Z", marketId: "half-time-full-time-score", selectionId: "1-0/2-0", selectionLabel: "x", decimalOdds: 17, marketClass: "half_time_full_time_score" as const };
    const played = (hh: number, ha: number, h: number, a: number) => ({ kind: "played" as const, homeFullTime: h, awayFullTime: a, homeFirstHalf: hh, awayFirstHalf: ha, source: "manual" as const, enteredAt: "2026-12-18T22:00:00Z" });
    expect(evaluateLeg(leg, played(1, 0, 2, 0))).toBe("won");
    expect(evaluateLeg(leg, played(0, 0, 2, 0))).toBe("lost");
  });
  it("snaps the card-points pick to an offered Nesine line", () => {
    const over = attachNamedOdds(table({ cards: "Toplam 5.5 Üst" }), raw, "A", "B");
    expect(over.cards).toBe("Toplam 4.5 Üst");
    expect(over.odds?.cards).toMatchObject({ marketId: "card-points-over-under", selectionId: "over", decimalOdds: 3.03, line: 4.5 });
    const under = attachNamedOdds(table({ cards: "Toplam 3.5 Alt" }), raw, "A", "B");
    expect(under.odds?.cards).toMatchObject({ selectionId: "under", decimalOdds: 1.43 });
    expect(attachNamedOdds(table({ cards: "Toplam 3.5 Alt" }), [], "A", "B").cards).toBe("Toplam 3.5 Alt");
  });
  it("matches Nesine's official outcome table for İY/MS skor (ids 1-46)", () => {
    // Copied from the Nesine web app (market 571).
    const official = "0:0 / 0:0,0:0 / 0:1,0:0 / 0:2,0:0 / 0:3,0:0 / 1:0,0:0 / 1:1,0:0 / 1:2,0:0 / 2:0,0:0 / 2:1,0:0 / 3:0,0:0 / 4+,1:0 / 1:0,1:0 / 1:1,1:0 / 1:2,1:0 / 2:0,1:0 / 2:1,1:0 / 3:0,1:0 / 4+,0:1 / 0:1,0:1 / 0:2,0:1 / 0:3,0:1 / 1:1,0:1 / 1:2,0:1 / 2:1,0:1 / 4+,2:0 / 2:0,2:0 / 2:1,2:0 / 3:0,2:0 / 4+,1:1 / 1:1,1:1 / 1:2,1:1 / 2:1,1:1 / 4+,0:2 / 0:2,0:2 / 0:3,0:2 / 1:2,0:2 / 4+,3:0 / 3:0,3:0 / 4+,2:1 / 2:1,2:1 / 4+,1:2 / 1:2,1:2 / 4+,0:3 / 0:3,0:3 / 4+,4+ / 4+".split(",");
    expect(HTFT_SCORE_LABELS.map(l => l.replaceAll("-", ":").replace("/", " / "))).toEqual(official);
    expect(HTFT_SCORE_LABELS).toHaveLength(46);
  });
  it("maps picks to outcome codes, using 4+ the way Nesine settles it", () => {
    expect(htftScoreCode("0-0/0-0")).toEqual({ code: 1, selection: "0-0/0-0" });
    expect(htftScoreCode("0-0/2-2")).toEqual({ code: 11, selection: "0-0/4+" });
    expect(htftScoreCode("1-0/3-1")).toEqual({ code: 18, selection: "1-0/4+" });
    expect(htftScoreCode("1-1/1-1")).toEqual({ code: 30, selection: "1-1/1-1" });
    expect(htftScoreCode("0-2/1-2")).toEqual({ code: 36, selection: "0-2/1-2" });
    expect(htftScoreCode("3-0/3-0")).toEqual({ code: 38, selection: "3-0/3-0" });
    expect(htftScoreCode("3-0/5-1")).toEqual({ code: 39, selection: "3-0/4+" });
    expect(htftScoreCode("2-1/4-2")).toEqual({ code: 41, selection: "2-1/4+" });
    expect(htftScoreCode("0-3/0-3")).toEqual({ code: 44, selection: "0-3/0-3" });
    expect(htftScoreCode("2-2/3-3")).toEqual({ code: 46, selection: "4+/4+" }); // half time with 4+ goals
    expect(htftScoreCode("3-1/3-2")).toEqual({ code: 46, selection: "4+/4+" });
    expect(htftScoreCode("1-0/0-1")).toBeNull(); // impossible
    const leg = (selectionId: string) => ({ fixtureId: "1", homeTeam: "A", awayTeam: "B", competition: "L", kickoff: "2026-12-18T19:30:00Z", marketId: "half-time-full-time-score", selectionId, selectionLabel: "x", decimalOdds: 9, marketClass: "half_time_full_time_score" as const });
    const played = (hh: number, ha: number, h: number, a: number) => ({ kind: "played" as const, homeFullTime: h, awayFullTime: a, homeFirstHalf: hh, awayFirstHalf: ha, source: "manual" as const, enteredAt: "2026-12-18T22:00:00Z" });
    expect(evaluateLeg(leg("1-0/4+"), played(1, 0, 3, 1))).toBe("won");
    expect(evaluateLeg(leg("1-0/4+"), played(1, 0, 2, 1))).toBe("lost");
    expect(evaluateLeg(leg("1-0/4+"), played(0, 0, 3, 1))).toBe("lost");
    expect(evaluateLeg(leg("4+/4+"), played(2, 2, 3, 3))).toBe("won");
    expect(evaluateLeg(leg("4+/4+"), played(2, 1, 3, 3))).toBe("lost");
  });
  it("settles Ms+Kg coupon legs", () => {
    expect(classifyCouponMarket("match-result-and-btts", "1-yes")).toBe("match_result_btts");
    expect(couponSelectionLabel("match-result-and-btts", "2-no")).toBe("MS 2 & KG Yok");
    const leg = { fixtureId: "1", homeTeam: "A", awayTeam: "B", competition: "L", kickoff: "2026-12-18T19:30:00Z", marketId: "match-result-and-btts", selectionId: "1-yes", selectionLabel: "x", decimalOdds: 2, marketClass: "match_result_btts" as const };
    const played = (h: number, a: number) => ({ kind: "played" as const, homeFullTime: h, awayFullTime: a, homeFirstHalf: 0, awayFirstHalf: 0, source: "manual" as const, enteredAt: "2026-12-18T22:00:00Z" });
    expect(evaluateLeg(leg, played(2, 1))).toBe("won");
    expect(evaluateLeg(leg, played(2, 0))).toBe("lost");
    expect(evaluateLeg(leg, played(1, 2))).toBe("lost");
  });
  it("adds nothing when the match has no such markets", () => {
    const result = attachNamedOdds(table({ score: "2-0", shots: { home: 10, away: 10, total: 20 } }), [], "A", "B");
    expect(result.odds).toEqual({});
  });
  it("lets an exact score enter a coupon and settles it", () => {
    expect(classifyCouponMarket("correct-score", "2-0")).toBe("correct_score");
    expect(couponSelectionLabel("correct-score", "2-0")).toBe("Skor 2-0");
    const leg = { fixtureId: "1", homeTeam: "A", awayTeam: "B", competition: "L", kickoff: "2026-12-18T19:30:00Z", marketId: "correct-score", selectionId: "2-0", selectionLabel: "Skor 2-0", decimalOdds: 9, marketClass: "correct_score" as const };
    const played = (h: number, a: number) => ({ kind: "played" as const, homeFullTime: h, awayFullTime: a, homeFirstHalf: 0, awayFirstHalf: 0, source: "manual" as const, enteredAt: "2026-12-18T22:00:00Z" });
    expect(evaluateLeg(leg, played(2, 0))).toBe("won");
    expect(evaluateLeg(leg, played(2, 1))).toBe("lost");
  });
});
