export type CouponMarketClass = "both_halves_btts_yes" | "half_time_full_time" | "six_plus_goals";

export interface VerifiedCouponOutcome {
  fixtureId: string;
  homeTeam: string;
  awayTeam: string;
  kickoff: string;
  marketId: string;
  selectionId: string;
  selectionLabel: string;
  decimalOdds: number;
  probability: number;
  /** Set only by the verified Nesine semantic/mapping pipeline. */
  marketClass: CouponMarketClass;
  verified: true;
  evidenceComplete: true;
}

/** A system definition supplied by the user; the engine imposes no preset system. */
export interface UserCouponSystem {
  name: string;
  /** The user-selected number of distinct match selections in this system. */
  selectionCount: number;
  /** Optional combination sizes chosen by the user (e.g. their own system structure). */
  combinationSizes?: number[];
}

export interface SystemCoupon {
  id: string;
  createdAt: string;
  system: UserCouponSystem;
  legs: VerifiedCouponOutcome[];
  combinedOdds: number;
  status: "prepared" | "completed";
  stake?: number;
  payout?: number;
  profitLoss?: number;
}

const ALLOWED_CLASSES = new Set<CouponMarketClass>([
  "both_halves_btts_yes",
  "half_time_full_time",
  "six_plus_goals",
]);

function validOutcome(value: VerifiedCouponOutcome, now: number): boolean {
  const kickoff = Date.parse(value.kickoff);
  return value.verified === true && value.evidenceComplete === true &&
    ALLOWED_CLASSES.has(value.marketClass) &&
    Boolean(value.fixtureId.trim() && value.marketId.trim() && value.selectionId.trim()) &&
    Boolean(value.homeTeam.trim() && value.awayTeam.trim()) &&
    value.homeTeam.trim() !== value.awayTeam.trim() &&
    Number.isFinite(kickoff) && kickoff > now &&
    Number.isFinite(value.decimalOdds) && value.decimalOdds > 1 &&
    Number.isFinite(value.probability) && value.probability > 0 && value.probability <= 1;
}

function validSystem(system: UserCouponSystem, available: number): boolean {
  return Boolean(system.name.trim()) &&
    Number.isInteger(system.selectionCount) && system.selectionCount >= 1 &&
    system.selectionCount <= 10 && system.selectionCount <= available &&
    (system.combinationSizes === undefined ||
      (system.combinationSizes.length > 0 &&
       new Set(system.combinationSizes).size === system.combinationSizes.length &&
       system.combinationSizes.every(size => Number.isInteger(size) && size >= 1 && size <= system.selectionCount)));
}

/**
 * Generates only the system definition explicitly supplied by the user.
 * A match can contribute at most one leg, so a 10-match system always means
 * 10 distinct fixtures rather than 10 market rows from fewer matches.
 * No preset 2/3/4 system is created or selected by this engine.
 */
export function createSystemCoupons(
  outcomes: readonly VerifiedCouponOutcome[],
  options: { now: Date; createdAt: string; idPrefix: string; systems: readonly UserCouponSystem[]; maxMatches?: number },
): SystemCoupon[] {
  const now = options.now.getTime();
  if (!Number.isFinite(now) || !Number.isFinite(Date.parse(options.createdAt)) || !options.idPrefix.trim()) {
    throw new Error("invalid_coupon_generation_context");
  }
  const maxMatches = Math.min(10, Math.max(1, Math.floor(options.maxMatches ?? 10)));
  const uniqueFixtures = new Map<string, VerifiedCouponOutcome>();
  for (const item of outcomes) {
    if (!validOutcome(item, now)) continue;
    // Keep the first verified eligible market for each fixture; never count
    // multiple markets from one match as separate coupon selections.
    if (!uniqueFixtures.has(item.fixtureId)) uniqueFixtures.set(item.fixtureId, item);
  }
  const eligible = [...uniqueFixtures.values()]
    .sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff))
    .slice(0, maxMatches);
  const coupons: SystemCoupon[] = [];
  for (const [index, system] of options.systems.entries()) {
    if (!validSystem(system, eligible.length)) continue;
    const legs = eligible.slice(0, system.selectionCount);
    coupons.push({
      id: options.idPrefix + "-" + (index + 1),
      createdAt: options.createdAt,
      system: { ...system, combinationSizes: system.combinationSizes ? [...system.combinationSizes] : undefined },
      legs,
      combinedOdds: Number(legs.reduce((total, leg) => total * leg.decimalOdds, 1).toFixed(4)),
      status: "prepared",
    });
  }
  return coupons;
}

/** Settles against actual return, not the number of correct legs. */
export function settleSystemCoupon(
  coupon: SystemCoupon,
  settlement: { stake: number; payout: number },
): SystemCoupon {
  if (coupon.status !== "prepared") throw new Error("coupon_already_settled");
  if (!Number.isFinite(settlement.stake) || settlement.stake <= 0 ||
      !Number.isFinite(settlement.payout) || settlement.payout < 0) {
    throw new Error("invalid_coupon_settlement");
  }
  return {
    ...coupon,
    status: "completed",
    stake: settlement.stake,
    payout: settlement.payout,
    profitLoss: Number((settlement.payout - settlement.stake).toFixed(2)),
  };
}

/** Daily generation is due at 06:00 local time, once per local calendar day. */
export function isCouponGenerationDue(now: Date, lastGeneratedLocalDate?: string): boolean {
  if (!Number.isFinite(now.getTime())) return false;
  const date = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
  return now.getHours() >= 6 && lastGeneratedLocalDate !== date;
}
