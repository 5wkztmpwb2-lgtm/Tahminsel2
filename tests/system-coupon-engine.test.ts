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

describe("user-defined system coupon engine", () => {
  it("creates only the system structure explicitly supplied by the user", () => {
    const systems = [{ name: "My chosen structure", selectionCount: 5, combinationSizes: [2, 4] }];
    const coupons = createSystemCoupons(Array.from({ length: 6 }, (_, i) => outcome(i)), { ...context, systems });
    expect(coupons).toHaveLength(1);
    expect(coupons[0].system).toEqual(systems[0]);
    expect(coupons[0].legs).toHaveLength(5);
  });
  it("does not invent a default system when the user has not selected one", () => {
    expect(createSystemCoupons([outcome(0), outcome(1), outcome(2), outcome(3)], { ...context, systems: [] })).toEqual([]);
  });
  it("rejects unsupported, unverified, incomplete and invalid odds", () => {
    const systems = [{ name: "User system", selectionCount: 2 }];
    const coupons = createSystemCoupons([
      outcome(0, { verified: false as true }),
      outcome(1, { marketClass: "six_plus_goals", evidenceComplete: false as true }),
      outcome(2, { marketClass: "half_time_full_time", decimalOdds: 1 }),
      outcome(3, { marketClass: "both_halves_btts_yes" }),
    ], { ...context, systems });
    expect(coupons).toHaveLength(0);
  });
  it("caps at ten fixtures and deduplicates identical outcomes", () => {
    const rows = Array.from({ length: 12 }, (_, i) => outcome(i));
    rows.push(outcome(0));
    const coupons = createSystemCoupons(rows, { ...context, systems: [{ name: "Ten picks", selectionCount: 10 }] });
    expect(coupons[0].legs).toHaveLength(10);
    expect(coupons[0].legs.every(leg => Number(leg.fixtureId.split("-")[1]) < 10)).toBe(true);
  });
  it("settles using payout minus stake, not correct-leg count", () => {
    const coupon = createSystemCoupons([outcome(0), outcome(1)], { ...context, systems: [{ name: "Two selected", selectionCount: 2 }] })[0];
    expect(settleSystemCoupon(coupon, { stake: 100, payout: 75 }).profitLoss).toBe(-25);
    expect(settleSystemCoupon(coupon, { stake: 100, payout: 250 }).profitLoss).toBe(150);
  });
  it("schedules once daily from 06:00 local time", () => {
    expect(isCouponGenerationDue(new Date(2026, 11, 12, 5, 59))).toBe(false);
    expect(isCouponGenerationDue(new Date(2026, 11, 12, 6, 0))).toBe(true);
    expect(isCouponGenerationDue(new Date(2026, 11, 12, 7, 0), "2026-12-12")).toBe(false);
  });
});
