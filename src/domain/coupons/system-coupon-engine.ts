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

export interface SystemCoupon {
  id: string;
  createdAt: string;
  systemSize: 2 | 3 | 4;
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

/**
 * Creates system coupons only from verified, evidence-complete pipeline outcomes.
 * No market meaning is inferred from display text; the semantic pipeline must
 * explicitly classify the outcome. The engine never invents missing selections.
 */
export function createSystemCoupons(
  outcomes: readonly VerifiedCouponOutcome[],
  options: { now: Date; createdAt: string; idPrefix: string; maxMatches?: number },
): SystemCoupon[] {
  const now = options.now.getTime();
  if (!Number.isFinite(now) || !Number.isFinite(Date.parse(options.createdAt)) || !options.idPrefix.trim()) {
    throw new Error("invalid_coupon_generation_context");
  }
  const maxMatches = Math.min(10, Math.max(2, Math.floor(options.maxMatches ?? 10)));
  const unique = new Map<string, VerifiedCouponOutcome>();
  for (const item of outcomes) {
    if (!validOutcome(item, now)) continue;
    const key = item.fixtureId + ":" + item.marketId + ":" + item.selectionId;
    if (!unique.has(key)) unique.set(key, item);
  }
  const eligible = [...unique.values()]
    .sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff))
    .slice(0, maxMatches);
  const coupons: SystemCoupon[] = [];
  for (const size of [2, 3, 4] as const) {
    if (eligible.length < size) continue;
    const legs = eligible.slice(0, size);
    coupons.push({
      id: options.idPrefix + "-" + size,
      createdAt: options.createdAt,
      systemSize: size,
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
