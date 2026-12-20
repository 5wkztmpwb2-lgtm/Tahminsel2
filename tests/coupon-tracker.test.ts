import { describe, expect, it } from "vitest";
import {
  buildCoupon, classifyCouponMarket, combinations, couponSelectionLabel, evaluateCoupon, evaluateLeg,
  isValidMatchResult, parseStoredCoupons, parseStoredResults, summarizeCoupons,
  type CouponLeg, type MatchResult, type MatchResults, type SavedCoupon,
} from "../src/domain/coupons/coupon-tracker.js";

const now = new Date("2026-12-14T10:00:00.000Z");
const entered = "2026-12-14T20:00:00.000Z";

function sixPlusLeg(index: number, odds: number, overrides: Partial<CouponLeg> = {}): CouponLeg {
  return {
    fixtureId: "match-" + index, homeTeam: "Home " + index, awayTeam: "Away " + index, competition: "Test Ligi",
    kickoff: new Date(now.getTime() + (index + 1) * 3_600_000).toISOString(),
    marketId: "total-goals-range", selectionId: "6-plus", selectionLabel: "6+ Gol",
    decimalOdds: odds, marketClass: "six_plus_goals", ...overrides,
  };
}
function played(homeFullTime: number, awayFullTime: number, homeFirstHalf = 0, awayFirstHalf = 0): MatchResult {
  return { kind: "played", homeFullTime, awayFullTime, homeFirstHalf, awayFirstHalf, source: "manual", enteredAt: entered };
}
const voided: MatchResult = { kind: "void", source: "manual", enteredAt: entered };
const WIN = () => played(4, 2, 2, 1);
const LOSS = () => played(1, 0, 0, 0);

function coupon(odds: number[], combinationSize: number, stake: number): SavedCoupon {
  return buildCoupon({
    id: "c1", now, combinationSize, stake,
    legs: odds.map((value, index) => sixPlusLeg(index, value)),
  });
}

describe("coupon market allowlist", () => {
  it("accepts only the supported coupon markets", () => {
    expect(classifyCouponMarket("both-halves-btts", "yes-yes")).toBe("both_halves_btts_yes");
    expect(classifyCouponMarket("half-time-full-time", "X-2")).toBe("half_time_full_time");
    expect(classifyCouponMarket("total-goals-range", "6-plus")).toBe("six_plus_goals");
    expect(classifyCouponMarket("both-halves-btts", "no-no")).toBe("both_halves_btts_pair");
    expect(classifyCouponMarket("total-goals-range", "2-3")).toBe("goal_range");
    expect(classifyCouponMarket("match-result", "X")).toBe("match_result");
    expect(classifyCouponMarket("both-teams-to-score", "yes")).toBe("both_teams_to_score");
    expect(classifyCouponMarket("match-result", "3")).toBeNull();
    expect(classifyCouponMarket("total-corners-over-under", "over")).toBeNull();
  });
  it("labels selections in Turkish", () => {
    expect(couponSelectionLabel("both-halves-btts", "yes-yes")).toBe("Her iki yarıda KG Var");
    expect(couponSelectionLabel("half-time-full-time", "1-2")).toBe("İY/MS 1/2");
    expect(couponSelectionLabel("half-time-full-time", "X-1")).toBe("İY/MS 0/1");
    expect(couponSelectionLabel("total-goals-range", "6-plus")).toBe("6+ Gol");
  });
});

describe("leg settlement from scores", () => {
  const leg = (marketId: string, selectionId: string) => sixPlusLeg(0, 2, {
    marketId, selectionId,
    marketClass: classifyCouponMarket(marketId, selectionId) ?? "six_plus_goals",
  });
  it("stays pending without a result", () => {
    expect(evaluateLeg(leg("total-goals-range", "6-plus"), undefined)).toBe("pending");
  });
  it("settles half-time/full-time from both scores", () => {
    // HT 0-1 (away leads), FT 1-2 (away wins) => 2-2
    expect(evaluateLeg(leg("half-time-full-time", "2-2"), played(1, 2, 0, 1))).toBe("won");
    expect(evaluateLeg(leg("half-time-full-time", "2-1"), played(1, 2, 0, 1))).toBe("lost");
    // HT 1-1 draw, FT 2-1 home => X-1
    expect(evaluateLeg(leg("half-time-full-time", "X-1"), played(2, 1, 1, 1))).toBe("won");
  });
  it("settles both-halves BTTS using the second half as full time minus half time", () => {
    expect(evaluateLeg(leg("both-halves-btts", "yes-yes"), played(2, 2, 1, 1))).toBe("won");
    // first half 1-0 (no BTTS); second half 1-1 (BTTS) => no-yes, not yes-yes
    expect(evaluateLeg(leg("both-halves-btts", "yes-yes"), played(2, 1, 1, 0))).toBe("lost");
    // second half 2-0 has no BTTS even though full time 3-1 has
    expect(evaluateLeg(leg("both-halves-btts", "yes-yes"), played(3, 1, 1, 1))).toBe("lost");
  });
  it("settles six-plus goals on the full-time total only", () => {
    expect(evaluateLeg(leg("total-goals-range", "6-plus"), played(4, 2, 0, 0))).toBe("won");
    expect(evaluateLeg(leg("total-goals-range", "6-plus"), played(3, 2, 0, 0))).toBe("lost");
  });
  it("refunds a void match", () => {
    expect(evaluateLeg(leg("total-goals-range", "6-plus"), voided)).toBe("void");
  });
  it("refuses markets it cannot settle instead of guessing", () => {
    expect(() => evaluateLeg(leg("first-half-corner-range", "5-6"), played(1, 0))).toThrow("unsupported_leg_market");
    expect(evaluateLeg(leg("match-result", "1"), played(1, 0))).toBe("won");
    expect(evaluateLeg(leg("match-result", "X"), played(1, 0))).toBe("lost");
    expect(evaluateLeg(leg("both-teams-to-score", "yes"), played(1, 1))).toBe("won");
    expect(evaluateLeg(leg("both-teams-to-score", "no"), played(1, 1))).toBe("lost");
    expect(evaluateLeg(leg("total-goals-range", "2-3"), played(2, 1))).toBe("won");
  });
  it("rejects impossible scores", () => {
    expect(isValidMatchResult(played(1, 0, 2, 0))).toBe(false);
    expect(isValidMatchResult(played(1, 0, 0, 1))).toBe(false);
    expect(isValidMatchResult(played(-1, 0))).toBe(false);
    expect(isValidMatchResult({ ...played(1, 0), homeFullTime: 1.5 })).toBe(false);
    expect(isValidMatchResult(played(2, 1, 1, 0))).toBe(true);
  });
});

describe("system combinations", () => {
  it("generates every k-of-n combination", () => {
    expect(combinations(4, 3)).toEqual([[0, 1, 2], [0, 1, 3], [0, 2, 3], [1, 2, 3]]);
    expect(combinations(3, 3)).toEqual([[0, 1, 2]]);
    expect(combinations(3, 1)).toEqual([[0], [1], [2]]);
    expect(combinations(10, 5)).toHaveLength(252);
    expect(combinations(3, 4)).toEqual([]);
  });
});

describe("coupon payout and profit/loss", () => {
  it("pays only the winning combinations of a system, splitting the stake equally", () => {
    // 2 of 3 with odds 2, 3, 4 and a 90 stake => 3 combinations of 30 each.
    const evaluation = evaluateCoupon(coupon([2, 3, 4], 2, 90), { "match-0": WIN(), "match-1": WIN(), "match-2": LOSS() });
    expect(evaluation.comboCount).toBe(3);
    expect(evaluation.stakePerCombo).toBe(30);
    expect(evaluation.wonCombos).toBe(1);
    expect(evaluation.lostCombos).toBe(2);
    expect(evaluation.status).toBe("won");
    expect(evaluation.payout).toBe(180); // 30 * (2 * 3)
    expect(evaluation.profit).toBe(90);
  });
  it("can pay out and still lose money overall", () => {
    // 2 of 4 at odds 1.5 => 6 combinations of 100/6; only one combination wins.
    const evaluation = evaluateCoupon(coupon([1.5, 1.5, 1.5, 1.5], 2, 100), {
      "match-0": WIN(), "match-1": WIN(), "match-2": LOSS(), "match-3": LOSS(),
    });
    expect(evaluation.status).toBe("won");
    expect(evaluation.payout).toBe(37.5);
    expect(evaluation.profit).toBe(-62.5);
  });
  it("is lost when no combination wins", () => {
    const evaluation = evaluateCoupon(coupon([2, 3], 2, 50), { "match-0": WIN(), "match-1": LOSS() });
    expect(evaluation.status).toBe("lost");
    expect(evaluation.payout).toBe(0);
    expect(evaluation.profit).toBe(-50);
  });
  it("stays pending with a null payout while combinations are undecided, and reports the best case", () => {
    const evaluation = evaluateCoupon(coupon([2, 3], 1, 100), { "match-0": WIN() });
    expect(evaluation.status).toBe("pending");
    expect(evaluation.payout).toBeNull();
    expect(evaluation.profit).toBeNull();
    expect(evaluation.pendingCombos).toBe(1);
    expect(evaluation.maxPayout).toBe(50 * 2 + 50 * 3);
  });
  it("settles as lost early when every combination already contains a lost leg", () => {
    const evaluation = evaluateCoupon(coupon([2, 3], 2, 50), { "match-0": LOSS() });
    expect(evaluation.status).toBe("lost");
    expect(evaluation.pendingCombos).toBe(0);
  });
  it("treats a void leg as odds 1.00", () => {
    const evaluation = evaluateCoupon(coupon([2, 3], 2, 100), { "match-0": WIN(), "match-1": voided });
    expect(evaluation.status).toBe("won");
    expect(evaluation.payout).toBe(200); // 100 * 2 * 1.00
    expect(evaluation.profit).toBe(100);
  });
  it("refunds the stake when every leg is void", () => {
    const evaluation = evaluateCoupon(coupon([2, 3], 2, 100), { "match-0": voided, "match-1": voided });
    expect(evaluation.payout).toBe(100);
    expect(evaluation.profit).toBe(0);
  });
  it("requires every leg for a full-length combination", () => {
    const evaluation = evaluateCoupon(coupon([2, 2, 2], 3, 10), { "match-0": WIN(), "match-1": WIN(), "match-2": LOSS() });
    expect(evaluation.status).toBe("lost");
  });
});

describe("coupon validation", () => {
  const base = { id: "c1", now, combinationSize: 1, stake: 100 };
  it("accepts a valid coupon and rounds the stake to cents", () => {
    expect(buildCoupon({ ...base, stake: 12.345, legs: [sixPlusLeg(0, 2)] }).stake).toBe(12.35);
  });
  it.each([
    ["no selections", { legs: [] }, "coupon_needs_a_selection"],
    ["too many selections", { legs: Array.from({ length: 21 }, (_, i) => sixPlusLeg(i, 2)) }, "too_many_selections"],
    ["system larger than selections", { legs: [sixPlusLeg(0, 2)], combinationSize: 2 }, "invalid_system_size"],
    ["zero stake", { legs: [sixPlusLeg(0, 2)], stake: 0 }, "invalid_stake"],
    ["two selections on one match", { legs: [sixPlusLeg(0, 2), sixPlusLeg(1, 2, { fixtureId: "match-0" })] }, "one_selection_per_match"],
    ["unsupported market", { legs: [sixPlusLeg(0, 2, { marketId: "match-result", selectionId: "1" })] }, "unsupported_market"],
    ["odds not above 1", { legs: [sixPlusLeg(0, 1)] }, "invalid_odds"],
    ["match already started", { legs: [sixPlusLeg(0, 2, { kickoff: "2026-12-14T09:00:00.000Z" })] }, "match_already_started"],
  ])("rejects %s", (_name, override, code) => {
    expect(() => buildCoupon({ ...base, ...override } as Parameters<typeof buildCoupon>[0])).toThrow(code);
  });
});

describe("balance summary", () => {
  it("keeps open coupons out of the profit/loss balance", () => {
    const singles = { ...coupon([2, 3], 1, 100), id: "singles" };
    const accumulator = { ...coupon([2, 3], 2, 60), id: "accumulator" };
    const open = buildCoupon({ id: "open", now, combinationSize: 1, stake: 40, legs: [sixPlusLeg(5, 2)] });
    const results: MatchResults = { "match-0": WIN(), "match-1": WIN() };
    // singles: both legs win => 50 * 2 + 50 * 3 = 250. accumulator: both legs win => 60 * 2 * 3 = 360.
    // `open` waits on match-5, so its 40 stays out of the balance.
    const summary = summarizeCoupons([singles, accumulator, open], results);
    expect(summary.wonCount).toBe(2);
    expect(summary.lostCount).toBe(0);
    expect(summary.pendingCount).toBe(1);
    expect(summary.pendingStake).toBe(40);
    expect(summary.settledStake).toBe(160);
    expect(summary.settledPayout).toBe(610);
    expect(summary.net).toBe(450);
  });
  it("shows a negative net when losses outweigh payouts", () => {
    const losing = coupon([2, 3], 2, 80);
    const summary = summarizeCoupons([losing], { "match-0": LOSS(), "match-1": WIN() });
    expect(summary.lostCount).toBe(1);
    expect(summary.net).toBe(-80);
  });
});

describe("device storage loaders", () => {
  it("drops malformed, duplicate and unsupported coupons instead of repairing them", () => {
    const good = coupon([2, 3], 1, 50);
    const loaded = parseStoredCoupons([
      good, good,
      { ...good, id: "bad-stake", stake: -5 },
      { ...good, id: "bad-size", combinationSize: 9 },
      { ...good, id: "bad-market", legs: [{ ...good.legs[0], marketId: "match-result", selectionId: "1" }] },
      "nonsense", null,
    ]);
    expect(loaded).toEqual([good]);
    expect(parseStoredCoupons("not an array")).toEqual([]);
  });
  it("keeps only valid match results", () => {
    const loaded = parseStoredResults({ a: played(2, 1, 1, 0), b: { kind: "played", homeFullTime: 1 }, c: voided });
    expect(Object.keys(loaded).sort()).toEqual(["a", "c"]);
    expect(parseStoredResults(null)).toEqual({});
  });
});

import { MAX_COMBINATIONS as MAXC, MAX_COUPON_LEGS as MAXL, combinationCount, combinations as combos2 } from "../src/domain/coupons/coupon-tracker.js";
import { describe as d2, expect as e2, it as i2 } from "vitest";
d2("20-leg coupons", () => {
  i2("allows 20 legs and handles C(20,10)", () => {
    e2(MAXL).toBe(20);
    e2(combinationCount(20, 10)).toBe(184756);
    e2(combos2(20, 10).length).toBe(184756);
    e2(combos2(20, 1).length).toBe(20);
    e2(combos2(20, 20).length).toBe(1);
    e2(combos2(10, 5).length).toBe(252);
    e2(MAXC).toBe(200_000);
  });
});
