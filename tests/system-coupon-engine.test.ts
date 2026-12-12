import { describe, expect, it } from "vitest";
import { createSystemCoupons, isCouponGenerationDue, settleSystemCoupon, type VerifiedCouponOutcome } from "../src/domain/coupons/system-coupon-engine.js";

const now = new Date("2026-12-12T05:00:00.000Z");
function outcome(index: number, overrides: Partial<VerifiedCouponOutcome> = {}): VerifiedCouponOutcome {
  return {
    fixtureId: "fixture-" + index, homeTeam: "Home " + index, awayTeam: "Away " + index,
    kickoff: new Date(now.getTime() + (index + 1) * 3600000).toISOString(),
    marketId: "market-" + index, selectionId: "selection-" + index,
    selectionLabel: "Verified selection", decimalOdds: 1.8, probability: 0.65,
    marketClass: "half_time_full_time", verified: true, evidenceComplete: true, ...overrides,
  };
}
const context = { now, createdAt: now.toISOString(), idPrefix: "daily-2026-12-12" };

describe("system coupon engine", () => {
  it("creates 2, 3 and 4 systems only from verified eligible outcomes", () => {
    const coupons = createSystemCoupons([outcome(0), outcome(1), outcome(2), outcome(3), outcome(4)], context);
    expect(coupons.map(c => c.systemSize)).toEqual([2, 3, 4]);
    expect(coupons[2].legs).toHaveLength(4);
    expect(coupons[0].combinedOdds).toBeCloseTo(3.24);
  });
  it("rejects unsupported, unverified, incomplete and invalid odds", () => {
    const coupons = createSystemCoupons([
      outcome(0, { verified: false as true }),
      outcome(1, { marketClass: "six_plus_goals", evidenceComplete: false as true }),
      outcome(2, { marketClass: "half_time_full_time", decimalOdds: 1 }),
      outcome(3, { marketClass: "both_halves_btts_yes" }),
    ], context);
    expect(coupons).toHaveLength(0);
  });
  it("caps at ten fixtures and deduplicates identical outcomes", () => {
    const rows = Array.from({ length: 12 }, (_, i) => outcome(i));
    rows.push(outcome(0));
    const coupons = createSystemCoupons(rows, context);
    expect(coupons[2].legs).toHaveLength(4);
    expect(coupons[2].legs.every(leg => Number(leg.fixtureId.split("-")[1]) < 10)).toBe(true);
  });
  it("settles using payout minus stake, not correct-leg count", () => {
    const coupon = createSystemCoupons([outcome(0), outcome(1)], context)[0];
    expect(settleSystemCoupon(coupon, { stake: 100, payout: 75 }).profitLoss).toBe(-25);
    expect(settleSystemCoupon(coupon, { stake: 100, payout: 250 }).profitLoss).toBe(150);
  });
  it("schedules once daily from 06:00 local time", () => {
    expect(isCouponGenerationDue(new Date(2026, 11, 12, 5, 59))).toBe(false);
    expect(isCouponGenerationDue(new Date(2026, 11, 12, 6, 0))).toBe(true);
    expect(isCouponGenerationDue(new Date(2026, 11, 12, 7, 0), "2026-12-12")).toBe(false);
  });
});
