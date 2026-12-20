// Personal coupon tracker: builds user-chosen system coupons, settles them from
// match scores and reports profit/loss. This module only RECORDS coupons; it never
// places a bet anywhere. It is deliberately dependency-free so the Expo app and the
// Node tests can both import it without a bundler-specific module resolution.

export type CouponMarketClass = "both_halves_btts_yes" | "half_time_full_time" | "six_plus_goals" | "match_result" | "both_teams_to_score" | "goal_range" | "correct_score" | "match_result_btts" | "half_time_full_time_score" | "both_halves_btts_pair" | "corners_total" | "card_points_total" | "team_shots" | "team_shots_on_target" | "team_offsides";

export const MAX_COUPON_LEGS = 20;
/** Upper bound on combinations in one system coupon (C(20,10) alone is 184,756). */
export const MAX_COMBINATIONS = 200_000;

export function combinationCount(n: number, k: number): number {
  if (!Number.isInteger(n) || !Number.isInteger(k) || k < 0 || k > n) return 0;
  let result = 1;
  for (let i = 1; i <= Math.min(k, n - k); i++) result = (result * (n - i + 1)) / i;
  return Math.round(result);
}

export interface CouponLeg {
  fixtureId: string;
  homeTeam: string;
  awayTeam: string;
  competition: string;
  kickoff: string;
  marketId: string;
  selectionId: string;
  selectionLabel: string;
  decimalOdds: number;
  marketClass: CouponMarketClass;
  /** Which bot mode produced the pick; used for the bot performance table. Absent = picked by hand. */
  mode?: "safe" | "risk";
}

/** One saved coupon. Match scores live outside the coupon so one result settles every coupon that uses it. */
export interface SavedCoupon {
  id: string;
  createdAt: string;
  /** Size of each combination: 3 with 4 legs means every 3-leg combination (a "3 of 4" system). */
  combinationSize: number;
  /** Total stake for the whole coupon; split equally across all combinations. */
  stake: number;
  legs: CouponLeg[];
}

/** Match statistics from football-data.co.uk (when the league is covered); lets corner/card/shot legs settle. */
export interface MatchStats {
  matchedAs?: string;
  offsidesHome?: number; offsidesAway?: number;
  cornersHome: number; cornersAway: number; shotsHome: number; shotsAway: number;
  shotsOnTargetHome?: number; shotsOnTargetAway?: number;
  yellowHome?: number; yellowAway?: number; redHome?: number; redAway?: number;
}

export type MatchResult =
  | {
      kind: "played";
      stats?: MatchStats;
      homeFullTime: number;
      awayFullTime: number;
      homeFirstHalf: number;
      awayFirstHalf: number;
      source: "manual" | "mackolik";
      enteredAt: string;
    }
  | {
      /** Cancelled, postponed or abandoned: the leg is refunded at odds 1.00. */
      kind: "void";
      source: "manual" | "mackolik";
      enteredAt: string;
    };

export type MatchResults = Record<string, MatchResult>;
export type LegOutcome = "pending" | "won" | "lost" | "void";
export type CouponStatus = "pending" | "won" | "lost";

const HALF_TIME_FULL_TIME_IDS = new Set(["1-1", "1-X", "1-2", "X-1", "X-X", "X-2", "2-1", "2-X", "2-2"]);
const BOTH_HALVES_BTTS_IDS = new Set(["yes-yes", "yes-no", "no-no", "no-yes"]);
const GOAL_RANGE_IDS = new Set(["0-1", "2-3", "4-5", "6-plus"]);
const MATCH_RESULT_IDS = new Set(["1", "X", "2"]);
const MS_BTTS_ID = /^(1|X|2)-(yes|no)$/;
const HTFT_SCORE_ID = /^(?:\d{1,2}-\d{1,2}|4\+)\/(?:\d{1,2}-\d{1,2}|4\+)$/;
const SCORE_ID = /^(\d{1,2})-(\d{1,2})$/;
const OVER_UNDER_ID = /^(over|under)-(\d{1,2}(?:\.\d)?)$/;
const TEAM_LINE_ID = /^(home|away|total)-(\d{1,3})$/;

/**
 * The only selections that may enter a coupon. Returns null for anything else so the
 * caller can never put an unsupported or unsettleable market on a coupon.
 */
export function classifyCouponMarket(marketId: string, selectionId: string): CouponMarketClass | null {
  if (marketId === "both-halves-btts" && selectionId === "yes-yes") return "both_halves_btts_yes";
  if (marketId === "both-halves-btts" && BOTH_HALVES_BTTS_IDS.has(selectionId)) return "both_halves_btts_pair";
  if (marketId === "half-time-full-time" && HALF_TIME_FULL_TIME_IDS.has(selectionId)) return "half_time_full_time";
  if (marketId === "total-goals-range" && selectionId === "6-plus") return "six_plus_goals";
  if (marketId === "total-goals-range" && GOAL_RANGE_IDS.has(selectionId)) return "goal_range";
  if (marketId === "match-result" && MATCH_RESULT_IDS.has(selectionId)) return "match_result";
  if (marketId === "both-teams-to-score" && (selectionId === "yes" || selectionId === "no")) return "both_teams_to_score";
  if (marketId === "correct-score" && SCORE_ID.test(selectionId)) return "correct_score";
  if (marketId === "match-result-and-btts" && MS_BTTS_ID.test(selectionId)) return "match_result_btts";
  if (marketId === "half-time-full-time-score" && HTFT_SCORE_ID.test(selectionId)) return "half_time_full_time_score";
  if (marketId === "total-corners-over-under" && OVER_UNDER_ID.test(selectionId)) return "corners_total";
  if (marketId === "card-points-over-under" && OVER_UNDER_ID.test(selectionId)) return "card_points_total";
  if (marketId === "team-shots" && TEAM_LINE_ID.test(selectionId)) return "team_shots";
  if (marketId === "team-shots-on-target" && TEAM_LINE_ID.test(selectionId)) return "team_shots_on_target";
  if (marketId === "team-offsides" && TEAM_LINE_ID.test(selectionId)) return "team_offsides";
  return null;
}

export function couponSelectionLabel(marketId: string, selectionId: string): string {
  if (marketId === "both-halves-btts" && selectionId === "yes-yes") return "Her iki yarıda KG Var";
  if (marketId === "both-halves-btts" && BOTH_HALVES_BTTS_IDS.has(selectionId)) { const [a, b] = selectionId.split("-") as [string, string]; return "1.Y/2.Y KG " + (a === "yes" ? "Evet" : "Hayır") + "/" + (b === "yes" ? "Evet" : "Hayır"); }
  if (marketId === "half-time-full-time" && HALF_TIME_FULL_TIME_IDS.has(selectionId)) {
    const [halfTime, fullTime] = selectionId.split("-") as [string, string];
    const symbol = (value: string) => (value === "X" ? "0" : value);
    return "İY/MS " + symbol(halfTime) + "/" + symbol(fullTime);
  }
  if (marketId === "total-goals-range" && selectionId === "6-plus") return "6+ Gol";
  if (marketId === "total-goals-range" && GOAL_RANGE_IDS.has(selectionId)) return selectionId + " Gol";
  if (marketId === "match-result" && MATCH_RESULT_IDS.has(selectionId)) return "MS " + selectionId;
  if (marketId === "both-teams-to-score" && (selectionId === "yes" || selectionId === "no")) return selectionId === "yes" ? "KG Var" : "KG Yok";
  if (marketId === "correct-score" && SCORE_ID.test(selectionId)) return "Skor " + selectionId;
  if (marketId === "match-result-and-btts" && MS_BTTS_ID.test(selectionId)) { const [a, b] = selectionId.split("-") as [string, string]; return "MS " + a + " & KG " + (b === "yes" ? "Var" : "Yok"); }
  if (marketId === "half-time-full-time-score" && HTFT_SCORE_ID.test(selectionId)) return "İY/MS skor " + selectionId;
  if ((marketId === "total-corners-over-under" || marketId === "card-points-over-under") && OVER_UNDER_ID.test(selectionId)) {
    const m = OVER_UNDER_ID.exec(selectionId)!;
    return (marketId === "total-corners-over-under" ? "Korner " : "Kart puanı ") + m[2] + (m[1] === "over" ? " Üst" : " Alt");
  }
  if ((marketId === "team-shots" || marketId === "team-shots-on-target" || marketId === "team-offsides") && TEAM_LINE_ID.test(selectionId)) {
    const m = TEAM_LINE_ID.exec(selectionId)!;
    return (marketId === "team-shots" ? "Şut " : marketId === "team-offsides" ? "Ofsayt " : "İsabetli şut ") + (m[1] === "home" ? "ev" : m[1] === "away" ? "dep." : "toplam") + " " + m[2] + "+";
  }
  return marketId + " / " + selectionId;
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 99;
}

/** A played result is accepted only when full-time totals are not below half-time totals. */
export function isValidMatchResult(result: unknown): result is MatchResult {
  if (!result || typeof result !== "object") return false;
  const item = result as Record<string, unknown>;
  if (item.source !== "manual" && item.source !== "mackolik") return false;
  if (typeof item.enteredAt !== "string" || !Number.isFinite(Date.parse(item.enteredAt))) return false;
  if (item.kind === "void") return true;
  return item.kind === "played" &&
    isCount(item.homeFullTime) && isCount(item.awayFullTime) &&
    isCount(item.homeFirstHalf) && isCount(item.awayFirstHalf) &&
    item.homeFullTime >= item.homeFirstHalf && item.awayFullTime >= item.awayFirstHalf;
}

const side = (home: number, away: number): "1" | "X" | "2" => (home > away ? "1" : home === away ? "X" : "2");

export function evaluateLeg(leg: CouponLeg, result: MatchResult | undefined): LegOutcome {
  if (!result) return "pending";
  if (result.kind === "void") return "void";
  const { homeFullTime, awayFullTime, homeFirstHalf, awayFirstHalf } = result;
  const homeSecond = homeFullTime - homeFirstHalf;
  const awaySecond = awayFullTime - awayFirstHalf;
  switch (leg.marketId) {
    case "half-time-full-time": {
      if (!HALF_TIME_FULL_TIME_IDS.has(leg.selectionId)) throw new Error("unsupported_leg_selection");
      const actual = side(homeFirstHalf, awayFirstHalf) + "-" + side(homeFullTime, awayFullTime);
      return leg.selectionId === actual ? "won" : "lost";
    }
    case "both-halves-btts": {
      if (!BOTH_HALVES_BTTS_IDS.has(leg.selectionId)) throw new Error("unsupported_leg_selection");
      const first = homeFirstHalf > 0 && awayFirstHalf > 0 ? "yes" : "no";
      const second = homeSecond > 0 && awaySecond > 0 ? "yes" : "no";
      return leg.selectionId === first + "-" + second ? "won" : "lost";
    }
    case "total-goals-range": {
      if (!GOAL_RANGE_IDS.has(leg.selectionId)) throw new Error("unsupported_leg_selection");
      const total = homeFullTime + awayFullTime;
      const actual = total <= 1 ? "0-1" : total <= 3 ? "2-3" : total <= 5 ? "4-5" : "6-plus";
      return leg.selectionId === actual ? "won" : "lost";
    }
    case "match-result": {
      if (!MATCH_RESULT_IDS.has(leg.selectionId)) throw new Error("unsupported_leg_selection");
      return leg.selectionId === side(homeFullTime, awayFullTime) ? "won" : "lost";
    }
    case "correct-score": {
      const m = SCORE_ID.exec(leg.selectionId);
      if (!m) throw new Error("unsupported_leg_selection");
      return Number(m[1]) === homeFullTime && Number(m[2]) === awayFullTime ? "won" : "lost";
    }
    case "match-result-and-btts": {
      const m = MS_BTTS_ID.exec(leg.selectionId);
      if (!m) throw new Error("unsupported_leg_selection");
      const both = homeFullTime > 0 && awayFullTime > 0;
      return m[1] === side(homeFullTime, awayFullTime) && m[2] === (both ? "yes" : "no") ? "won" : "lost";
    }
    case "half-time-full-time-score": {
      if (!HTFT_SCORE_ID.test(leg.selectionId)) throw new Error("unsupported_leg_selection");
      // Nesine: four or more goals in total in a half / at full time is written "4+".
      const part = (home: number, away: number) => (home + away >= 4 ? "4+" : home + "-" + away);
      return leg.selectionId === part(homeFirstHalf, awayFirstHalf) + "/" + part(homeFullTime, awayFullTime) ? "won" : "lost";
    }
    case "both-teams-to-score": {
      if (leg.selectionId !== "yes" && leg.selectionId !== "no") throw new Error("unsupported_leg_selection");
      const both = homeFullTime > 0 && awayFullTime > 0;
      return leg.selectionId === (both ? "yes" : "no") ? "won" : "lost";
    }
    case "total-corners-over-under": {
      const m = OVER_UNDER_ID.exec(leg.selectionId);
      if (!m) throw new Error("unsupported_leg_selection");
      const st = result.stats;
      if (!st) return "pending";
      const total = st.cornersHome + st.cornersAway;
      return (m[1] === "over" ? total > Number(m[2]) : total < Number(m[2])) ? "won" : "lost";
    }
    case "card-points-over-under": {
      const m = OVER_UNDER_ID.exec(leg.selectionId);
      if (!m) throw new Error("unsupported_leg_selection");
      const st = result.stats;
      if (!st || st.yellowHome === undefined || st.yellowAway === undefined) return "pending";
      // Nesine card points: yellow card = 1, red card = 2.
      const points = st.yellowHome + st.yellowAway + 2 * ((st.redHome ?? 0) + (st.redAway ?? 0));
      return (m[1] === "over" ? points > Number(m[2]) : points < Number(m[2])) ? "won" : "lost";
    }
    case "team-offsides": {
      const m = TEAM_LINE_ID.exec(leg.selectionId);
      if (!m) throw new Error("unsupported_leg_selection");
      const st = result.stats;
      if (!st || st.offsidesHome === undefined || st.offsidesAway === undefined) return "pending";
      const value = m[1] === "home" ? st.offsidesHome : m[1] === "away" ? st.offsidesAway : st.offsidesHome + st.offsidesAway;
      return value >= Number(m[2]) ? "won" : "lost";
    }
    case "team-shots":
    case "team-shots-on-target": {
      const m = TEAM_LINE_ID.exec(leg.selectionId);
      if (!m) throw new Error("unsupported_leg_selection");
      const st = result.stats;
      if (!st) return "pending";
      const onTarget = leg.marketId === "team-shots-on-target";
      const home = onTarget ? st.shotsOnTargetHome : st.shotsHome;
      const away = onTarget ? st.shotsOnTargetAway : st.shotsAway;
      if (home === undefined || away === undefined) return "pending";
      const value = m[1] === "home" ? home : m[1] === "away" ? away : home + away;
      return value >= Number(m[2]) ? "won" : "lost";
    }
    default:
      throw new Error("unsupported_leg_market");
  }
}

/** All index combinations of size k out of n, in lexicographic order. */
export function combinations(n: number, k: number): number[][] {
  if (!Number.isInteger(n) || !Number.isInteger(k) || k < 1 || k > n || n > MAX_COUPON_LEGS || combinationCount(n, k) > MAX_COMBINATIONS) return [];
  const output: number[][] = [];
  const current: number[] = [];
  const walk = (start: number) => {
    if (current.length === k) { output.push([...current]); return; }
    for (let index = start; index < n; index++) {
      current.push(index);
      walk(index + 1);
      current.pop();
    }
  };
  walk(0);
  return output;
}

export interface CouponEvaluation {
  status: CouponStatus;
  legOutcomes: LegOutcome[];
  comboCount: number;
  stakePerCombo: number;
  wonCombos: number;
  lostCombos: number;
  pendingCombos: number;
  /** Money returned; null until every combination is decided. */
  payout: number | null;
  /** payout - stake; null until every combination is decided. */
  profit: number | null;
  /** Best case if every still-undecided combination wins. */
  maxPayout: number;
}

const round2 = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;

export function evaluateCoupon(coupon: SavedCoupon, results: MatchResults): CouponEvaluation {
  const legOutcomes = coupon.legs.map(leg => evaluateLeg(leg, results[leg.fixtureId]));
  const combos = combinations(coupon.legs.length, coupon.combinationSize);
  const stakePerCombo = combos.length > 0 ? coupon.stake / combos.length : 0;
  let wonCombos = 0, lostCombos = 0, pendingCombos = 0;
  let wonPayout = 0, pendingPayout = 0;
  for (const combo of combos) {
    const outcomes = combo.map(index => legOutcomes[index]!);
    // A refunded (void) leg counts as won at odds 1.00; any lost leg kills the combination now.
    const odds = combo.reduce((product, index) => {
      const outcome = legOutcomes[index]!;
      return product * (outcome === "void" ? 1 : coupon.legs[index]!.decimalOdds);
    }, 1);
    if (outcomes.includes("lost")) lostCombos++;
    else if (outcomes.includes("pending")) { pendingCombos++; pendingPayout += stakePerCombo * odds; }
    else { wonCombos++; wonPayout += stakePerCombo * odds; }
  }
  const decided = pendingCombos === 0;
  const payout = decided ? round2(wonPayout) : null;
  return {
    status: !decided ? "pending" : wonPayout > 0 ? "won" : "lost",
    legOutcomes,
    comboCount: combos.length,
    stakePerCombo: round2(stakePerCombo),
    wonCombos, lostCombos, pendingCombos,
    payout,
    profit: payout === null ? null : round2(payout - coupon.stake),
    maxPayout: round2(wonPayout + pendingPayout),
  };
}

export interface BuildCouponInput {
  id: string;
  now: Date;
  legs: readonly CouponLeg[];
  combinationSize: number;
  stake: number;
}

/** Validates and creates a coupon. Throws an Error whose message is a stable code. */
export function buildCoupon(input: BuildCouponInput): SavedCoupon {
  const now = input.now.getTime();
  if (!Number.isFinite(now)) throw new Error("invalid_time");
  if (!input.id.trim()) throw new Error("coupon_id_required");
  if (input.legs.length < 1) throw new Error("coupon_needs_a_selection");
  if (input.legs.length > MAX_COUPON_LEGS) throw new Error("too_many_selections");
  if (!Number.isInteger(input.combinationSize) || input.combinationSize < 1 || input.combinationSize > input.legs.length) {
    throw new Error("invalid_system_size");
  }
  if (combinationCount(input.legs.length, input.combinationSize) > MAX_COMBINATIONS) throw new Error("too_many_combinations");
  if (!Number.isFinite(input.stake) || input.stake <= 0 || input.stake > 10_000_000) throw new Error("invalid_stake");
  const seen = new Set<string>();
  for (const leg of input.legs) {
    if (!leg.fixtureId.trim() || !leg.homeTeam.trim() || !leg.awayTeam.trim()) throw new Error("invalid_selection");
    if (seen.has(leg.fixtureId)) throw new Error("one_selection_per_match");
    seen.add(leg.fixtureId);
    if (classifyCouponMarket(leg.marketId, leg.selectionId) !== leg.marketClass) throw new Error("unsupported_market");
    if (!Number.isFinite(leg.decimalOdds) || leg.decimalOdds <= 1) throw new Error("invalid_odds");
    const kickoff = Date.parse(leg.kickoff);
    if (!Number.isFinite(kickoff) || kickoff <= now) throw new Error("match_already_started");
  }
  return {
    id: input.id,
    createdAt: input.now.toISOString(),
    combinationSize: input.combinationSize,
    stake: round2(input.stake),
    legs: input.legs.map(leg => ({ ...leg })),
  };
}

export interface CouponSummary {
  pendingCount: number;
  wonCount: number;
  lostCount: number;
  /** Money still waiting on results. */
  pendingStake: number;
  /** Totals below count only fully decided coupons, so the balance never mixes in open bets. */
  settledStake: number;
  settledPayout: number;
  net: number;
}

export function summarizeCoupons(coupons: readonly SavedCoupon[], results: MatchResults): CouponSummary {
  const summary: CouponSummary = {
    pendingCount: 0, wonCount: 0, lostCount: 0, pendingStake: 0, settledStake: 0, settledPayout: 0, net: 0,
  };
  for (const coupon of coupons) {
    const evaluation = evaluateCoupon(coupon, results);
    if (evaluation.status === "pending") {
      summary.pendingCount++;
      summary.pendingStake += coupon.stake;
      continue;
    }
    if (evaluation.status === "won") summary.wonCount++; else summary.lostCount++;
    summary.settledStake += coupon.stake;
    summary.settledPayout += evaluation.payout ?? 0;
  }
  summary.pendingStake = round2(summary.pendingStake);
  summary.settledStake = round2(summary.settledStake);
  summary.settledPayout = round2(summary.settledPayout);
  summary.net = round2(summary.settledPayout - summary.settledStake);
  return summary;
}

function isCouponLeg(value: unknown): value is CouponLeg {
  if (!value || typeof value !== "object") return false;
  const leg = value as Record<string, unknown>;
  return typeof leg.fixtureId === "string" && leg.fixtureId.trim().length > 0 &&
    typeof leg.homeTeam === "string" && typeof leg.awayTeam === "string" &&
    typeof leg.competition === "string" && typeof leg.kickoff === "string" &&
    typeof leg.marketId === "string" && typeof leg.selectionId === "string" &&
    typeof leg.selectionLabel === "string" &&
    typeof leg.decimalOdds === "number" && Number.isFinite(leg.decimalOdds) && leg.decimalOdds > 1 &&
    typeof leg.marketClass === "string" &&
    classifyCouponMarket(leg.marketId, leg.selectionId) === leg.marketClass;
}

/** Defensive loader for data read back from device storage: bad rows are dropped, never repaired. */
export function parseStoredCoupons(raw: unknown): SavedCoupon[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const output: SavedCoupon[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const coupon = item as Record<string, unknown>;
    if (typeof coupon.id !== "string" || !coupon.id.trim() || seen.has(coupon.id)) continue;
    if (typeof coupon.createdAt !== "string" || !Number.isFinite(Date.parse(coupon.createdAt))) continue;
    if (typeof coupon.stake !== "number" || !Number.isFinite(coupon.stake) || coupon.stake <= 0) continue;
    if (!Array.isArray(coupon.legs) || coupon.legs.length < 1 || coupon.legs.length > MAX_COUPON_LEGS) continue;
    if (!coupon.legs.every(isCouponLeg)) continue;
    const legs = coupon.legs as CouponLeg[];
    if (new Set(legs.map(leg => leg.fixtureId)).size !== legs.length) continue;
    const size = coupon.combinationSize;
    if (typeof size !== "number" || !Number.isInteger(size) || size < 1 || size > legs.length) continue;
    seen.add(coupon.id);
    output.push({ id: coupon.id, createdAt: coupon.createdAt, combinationSize: size, stake: coupon.stake, legs });
  }
  return output;
}

export function parseStoredResults(raw: unknown): MatchResults {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const output: MatchResults = {};
  for (const [fixtureId, value] of Object.entries(raw as Record<string, unknown>)) {
    if (fixtureId.trim() && isValidMatchResult(value)) output[fixtureId] = value;
  }
  return output;
}


export interface BotPerformanceRow { mode: "safe" | "risk" | "manual"; marketClass: CouponMarketClass; settled: number; won: number; hitRate: number; /** Profit for a flat 1-unit stake on every settled leg. */ profit: number }

/** How the bots' picks actually did, per mode and market, counting every distinct pick once however many coupons it sits in. */
export function botPerformance(coupons: readonly SavedCoupon[], results: MatchResults): BotPerformanceRow[] {
  const seen = new Set<string>();
  const rows = new Map<string, BotPerformanceRow>();
  for (const coupon of coupons) for (const leg of coupon.legs) {
    const mode = leg.mode ?? "manual";
    const key = [mode, leg.fixtureId, leg.marketId, leg.selectionId].join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    let outcome: LegOutcome;
    try { outcome = evaluateLeg(leg, results[leg.fixtureId]); } catch { continue; }
    if (outcome !== "won" && outcome !== "lost") continue;
    const rowKey = mode + "|" + leg.marketClass;
    const row = rows.get(rowKey) ?? { mode, marketClass: leg.marketClass, settled: 0, won: 0, hitRate: 0, profit: 0 };
    row.settled += 1;
    if (outcome === "won") { row.won += 1; row.profit += leg.decimalOdds - 1; } else row.profit -= 1;
    rows.set(rowKey, row);
  }
  return [...rows.values()].map(r => ({ ...r, hitRate: r.settled ? r.won / r.settled : 0, profit: Math.round(r.profit * 100) / 100 }))
    .sort((a, b) => a.mode.localeCompare(b.mode) || b.settled - a.settled);
}
