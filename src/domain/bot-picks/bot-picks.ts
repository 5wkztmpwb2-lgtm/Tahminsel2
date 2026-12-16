/**
 * Bot picks: one selection per market, computed from the goal model and the corner profile.
 * Pure functions; every number shown to the user is a model probability, never a promise.
 */
export interface CornerProfile {
  homeSample: number;
  awaySample: number;
  homeFor: number;
  homeAgainst: number;
  awayFor: number;
  awayAgainst: number;
  expectedTotal: number;
}

export interface GoalModelInput {
  status: "ready" | "partial" | "blocked";
  expectedGoals: { home: number; away: number; total: number };
  fullTime: { goalRanges: Record<"0-1" | "2-3" | "4-5" | "6-plus", number> };
  halfTimeFullTime: Record<string, number> | null;
  bothHalvesBtts: Record<string, number> | null;
  firstHalf?: { expectedGoals: number } | null;
}

/** League-wide averages used only when a team has no usable history. */
export const PRIOR_GOALS = { home: 1.45, away: 1.15 };
export const PRIOR_CORNERS_TOTAL = 10;
const DEFAULT_FIRST_HALF_SHARE = 0.44;

export type PickRisk = "guvenli" | "riskli";

export interface BotPick {
  /** Display market name, e.g. "Korner". */
  market: string;
  /** Display selection, e.g. "10.5 Üst". */
  label: string;
  probability: number;
  risk?: PickRisk;
  note?: string;
  /** Present when the pick maps onto a catalog selection that has Nesine odds. */
  marketId?: string;
  selectionId?: string;
}

export interface BotPicks {
  corners: { safe: BotPick; risky: BotPick; expectedTotal: number } | null;
  cornersReason?: string;
  totalGoals: BotPick | null;
  sixPlus: BotPick | null;
  halfTimeFullTime: BotPick | null;
  /** Pairs of "first-half score / full-time score", e.g. "0-1 / 1-1". */
  scores: { picks: BotPick[]; expectedGoals: { home: number; away: number } } | null;
  bothHalvesBtts: BotPick | null;
  /** "model" = from the teams' history; "prior" = league averages because the history was missing. */
  basis: "model" | "odds" | "prior";
  cornersBasis: "teams" | "prior";
}

const pct = (p: number) => Math.round(p * 1000) / 10;

/** Negative binomial pmf with mean mu and variance mu * dispersion (corners are over-dispersed). */
export function cornerDistribution(mu: number, dispersion = 1.35, max = 40): number[] {
  const variance = mu * dispersion;
  const r = (mu * mu) / (variance - mu);
  const p = r / (r + mu);
  const pmf: number[] = [Math.pow(p, r)];
  for (let k = 1; k <= max; k += 1) pmf.push(pmf[k - 1]! * ((k - 1 + r) / k) * (1 - p));
  const total = pmf.reduce((a, b) => a + b, 0);
  return pmf.map(x => x / total);
}

export function overProbability(pmf: number[], line: number): number {
  return pmf.reduce((sum, p, k) => sum + (k > line ? p : 0), 0);
}

export function pickCorners(profile: CornerProfile): { safe: BotPick; risky: BotPick; expectedTotal: number } {
  const mu = profile.expectedTotal;
  const pmf = cornerDistribution(mu);
  const lines: number[] = [];
  for (let l = 4.5; l <= 16.5; l += 1) lines.push(l);
  // Safe: the line nearest to the expected total whose side has at least 58% model probability.
  const candidates = lines.flatMap(line => {
    const over = overProbability(pmf, line);
    return [
      { direction: "Üst" as const, line, probability: over },
      { direction: "Alt" as const, line, probability: 1 - over },
    ];
  });
  const safeCandidates = candidates.filter(c => c.probability >= 0.58).sort((a, b) =>
    Math.abs(a.line - mu) - Math.abs(b.line - mu) || b.probability - a.probability);
  const safeRaw = safeCandidates[0] ?? candidates.sort((a, b) => b.probability - a.probability)[0]!;
  // Risky: same direction, two lines further out (probability about 30-45%).
  const riskyLine = safeRaw.direction === "Üst" ? safeRaw.line + 2 : safeRaw.line - 2;
  const riskyOver = overProbability(pmf, riskyLine);
  const riskyProbability = safeRaw.direction === "Üst" ? riskyOver : 1 - riskyOver;
  const make = (direction: string, line: number, probability: number, risk: PickRisk): BotPick => ({
    market: "Korner", label: line.toFixed(1) + " " + direction, probability: pct(probability) / 100, risk,
  });
  return {
    expectedTotal: Math.round(mu * 10) / 10,
    safe: make(safeRaw.direction, safeRaw.line, safeRaw.probability, "guvenli"),
    risky: make(safeRaw.direction, riskyLine, riskyProbability, "riskli"),
  };
}

function poissonPmf(lambda: number, max = 7): number[] {
  const p = [Math.exp(-lambda)];
  for (let k = 1; k <= max; k += 1) p.push(p[k - 1]! * lambda / k);
  return p;
}

export interface HalfFullOutcome { ht: string; ft: string; htResult: "1" | "X" | "2"; ftResult: "1" | "X" | "2"; probability: number }

/** Joint distribution of (first-half score, full-time score) from independent Poisson halves. */
export function halfFullDistribution(homeGoals: number, awayGoals: number, firstHalfShare: number): HalfFullOutcome[] {
  const s = Math.min(0.6, Math.max(0.3, firstHalfShare));
  const h1 = poissonPmf(homeGoals * s), a1 = poissonPmf(awayGoals * s);
  const h2 = poissonPmf(homeGoals * (1 - s)), a2 = poissonPmf(awayGoals * (1 - s));
  const res = (h: number, a: number) => (h > a ? "1" : h === a ? "X" : "2") as "1" | "X" | "2";
  const map = new Map<string, HalfFullOutcome>();
  for (let x1 = 0; x1 < h1.length; x1 += 1) for (let y1 = 0; y1 < a1.length; y1 += 1) {
    for (let x2 = 0; x2 < h2.length; x2 += 1) for (let y2 = 0; y2 < a2.length; y2 += 1) {
      const probability = h1[x1]! * a1[y1]! * h2[x2]! * a2[y2]!;
      const ht = x1 + "-" + y1, ft = (x1 + x2) + "-" + (y1 + y2), key = ht + "/" + ft;
      const cur = map.get(key);
      if (cur) cur.probability += probability;
      else map.set(key, { ht, ft, htResult: res(x1, y1), ftResult: res(x1 + x2, y1 + y2), probability });
    }
  }
  return [...map.values()].sort((a, b) => b.probability - a.probability);
}

export function topScorelines(homeGoals: number, awayGoals: number, count = 2, share = DEFAULT_FIRST_HALF_SHARE): Array<{ score: string; probability: number }> {
  return halfFullDistribution(homeGoals, awayGoals, share).slice(0, count).map(o => ({ score: o.ht + " / " + o.ft, probability: o.probability }));
}

const RESULT_LABEL = { "1": "1", X: "0", "2": "2" } as const;
const RANGE_LABEL: Record<string, string> = { "0-1": "0-1 Gol", "2-3": "2-3 Gol", "4-5": "4-5 Gol", "6-plus": "6+ Gol" };

/** Nesine prices of the two verified markets, used to infer team strength when no history exists. */
export interface OddsHint {
  totalGoalsRange?: Partial<Record<"0-1" | "2-3" | "4-5" | "6-plus", number>>;
  halfTimeFullTime?: Partial<Record<string, number>>;
}

const normalise = (odds: Record<string, number | undefined>, minCount: number): Record<string, number> | null => {
  const entries = Object.entries(odds).filter((e): e is [string, number] => typeof e[1] === "number" && e[1] > 1);
  if (entries.length < minCount) return null;
  const sum = entries.reduce((t, [, o]) => t + 1 / o, 0);
  return Object.fromEntries(entries.map(([k, o]) => [k, 1 / o / sum]));
};

/**
 * Fits expected goals for both teams so the model reproduces the bookmaker's own total-goals-range and
 * half-time/full-time prices (margin removed). Returns null when too few prices are open.
 */
export function impliedExpectedGoals(hint: OddsHint | undefined): { home: number; away: number; total: number } | null {
  if (!hint) return null;
  const tga = normalise(hint.totalGoalsRange ?? {}, 4);
  const htft = normalise(hint.halfTimeFullTime ?? {}, 9);
  if (!tga && !htft) return null;
  const loss = (h: number, a: number) => {
    let err = 0;
    const dist = halfFullDistribution(h, a, DEFAULT_FIRST_HALF_SHARE);
    if (tga) {
      const r = { "0-1": 0, "2-3": 0, "4-5": 0, "6-plus": 0 } as Record<string, number>;
      for (const o of dist) { const [x, y] = o.ft.split("-").map(Number) as [number, number]; const t = x + y; r[t <= 1 ? "0-1" : t <= 3 ? "2-3" : t <= 5 ? "4-5" : "6-plus"]! += o.probability; }
      const norm = Object.values(r).reduce((x, y) => x + y, 0) || 1;
      for (const [k, v] of Object.entries(tga)) err += (r[k]! / norm - v) ** 2;
    }
    if (htft) {
      const m: Record<string, number> = {};
      for (const o of dist) m[o.htResult + "-" + o.ftResult] = (m[o.htResult + "-" + o.ftResult] ?? 0) + o.probability;
      const norm = Object.values(m).reduce((x, y) => x + y, 0) || 1;
      for (const [k, v] of Object.entries(htft)) err += ((m[k] ?? 0) / norm - v) ** 2;
    }
    return err;
  };
  let best = { h: 1.4, a: 1.1, e: Infinity };
  for (let h = 0.15; h <= 4.5; h += 0.25) for (let a = 0.15; a <= 4.5; a += 0.25) { const e = loss(h, a); if (e < best.e) best = { h, a, e }; }
  const centre = best;
  for (let h = Math.max(0.05, centre.h - 0.25); h <= centre.h + 0.25; h += 0.05) {
    for (let a = Math.max(0.05, centre.a - 0.25); a <= centre.a + 0.25; a += 0.05) { const e = loss(h, a); if (e < best.e) best = { h, a, e }; }
  }
  const r2 = (x: number) => Math.round(x * 100) / 100;
  return { home: r2(best.h), away: r2(best.a), total: r2(best.h + best.a) };
}

export function buildBotPicks(model: GoalModelInput | null | undefined, corners: CornerProfile | null, odds?: OddsHint): BotPicks {
  const usable = !!model && model.status !== "blocked" && model.expectedGoals.total > 0;
  const implied = usable ? null : impliedExpectedGoals(odds);
  const basis: "model" | "odds" | "prior" = usable ? "model" : implied ? "odds" : "prior";
  const expected = usable ? model!.expectedGoals : implied ?? { home: PRIOR_GOALS.home, away: PRIOR_GOALS.away, total: PRIOR_GOALS.home + PRIOR_GOALS.away };
  const share = usable && model!.firstHalf && model!.firstHalf.expectedGoals > 0
    ? model!.firstHalf.expectedGoals / expected.total : DEFAULT_FIRST_HALF_SHARE;

  const cornerProfile: CornerProfile = corners ?? {
    homeSample: 0, awaySample: 0, homeFor: 0, homeAgainst: 0, awayFor: 0, awayAgainst: 0, expectedTotal: PRIOR_CORNERS_TOTAL,
  };
  const cornersPick = pickCorners(cornerProfile);
  if (!corners) {
    cornersPick.safe.note = "Takım verisi yok, lig ortalamasına göre tahmin.";
    cornersPick.risky.note = cornersPick.safe.note;
  }

  // Goal ranges, six-plus and half-time/full-time all come from the same score grid so the picks agree.
  const dist = halfFullDistribution(expected.home, expected.away, share);
  const ranges = { "0-1": 0, "2-3": 0, "4-5": 0, "6-plus": 0 };
  const htft: Record<string, number> = {};
  for (const o of dist) {
    const [h, a] = o.ft.split("-").map(Number) as [number, number];
    const total = h + a;
    ranges[total <= 1 ? "0-1" : total <= 3 ? "2-3" : total <= 5 ? "4-5" : "6-plus"] += o.probability;
    const key = o.htResult + "-" + o.ftResult;
    htft[key] = (htft[key] ?? 0) + o.probability;
  }
  const normaliser = Object.values(ranges).reduce((x, y) => x + y, 0) || 1;
  const goalRanges = Object.fromEntries(Object.entries(ranges).map(([k, v]) => [k, v / normaliser])) as Record<"0-1" | "2-3" | "4-5" | "6-plus", number>;

  const topRange = Object.entries(goalRanges).sort((a, b) => b[1] - a[1])[0]!;
  const bestHtft = Object.entries(htft).sort((a, b) => b[1] - a[1])[0]!;
  const [bh, bf] = bestHtft[0].split("-") as ["1" | "X" | "2", "1" | "X" | "2"];
  const sixPlus = goalRanges["6-plus"];
  const yy = model?.bothHalvesBtts?.["yes-yes"];
  // Everything below follows the chosen İY/MS: the score pairs and the goal range are taken from the
  // outcomes inside that İY/MS, so the card never contradicts itself (e.g. İY/MS 1/1 with a 1-0 / 1-1 score).
  const inside = dist.filter(o => o.htResult === bh && o.ftResult === bf);
  const scorePairs = inside.slice(0, 2);
  const insideRanges = { "0-1": 0, "2-3": 0, "4-5": 0, "6-plus": 0 } as Record<"0-1" | "2-3" | "4-5" | "6-plus", number>;
  for (const o of inside) {
    const [x, y] = o.ft.split("-").map(Number) as [number, number];
    const t = x + y;
    insideRanges[t <= 1 ? "0-1" : t <= 3 ? "2-3" : t <= 5 ? "4-5" : "6-plus"] += o.probability;
  }
  const consistentRange = (Object.entries(insideRanges).sort((a, b) => b[1] - a[1])[0]?.[0] ?? topRange[0]) as keyof typeof goalRanges;

  return {
    basis,
    cornersBasis: corners ? "teams" : "prior",
    corners: cornersPick,
    totalGoals: { market: "Toplam Gol", label: RANGE_LABEL[consistentRange] ?? consistentRange, probability: goalRanges[consistentRange], marketId: "total-goals-range", selectionId: consistentRange },
    sixPlus: sixPlus >= 0.12
      ? { market: "6+ Gol", label: "6+ Gol OLUR", probability: sixPlus, risk: "riskli", marketId: "total-goals-range", selectionId: "6-plus" }
      : { market: "6+ Gol", label: "Beklenmiyor", probability: sixPlus, note: "Model 6+ gol ihtimalini düşük görüyor." },
    halfTimeFullTime: {
      market: "İY/MS", label: RESULT_LABEL[bh] + "/" + RESULT_LABEL[bf], probability: bestHtft[1],
      marketId: "half-time-full-time", selectionId: bh + "-" + bf,
    },
    scores: {
      expectedGoals: { home: Math.round(expected.home * 100) / 100, away: Math.round(expected.away * 100) / 100 },
      picks: scorePairs.map(o => ({ market: "Skor (İY / MS)", label: o.ht + " / " + o.ft, probability: o.probability })),
    },
    bothHalvesBtts: typeof yy === "number"
      ? (yy >= 0.22
        ? { market: "Her iki yarıda KG", label: "VAR", probability: yy, risk: "riskli", marketId: "both-halves-btts", selectionId: "yes-yes" }
        : { market: "Her iki yarıda KG", label: "Beklenmiyor", probability: yy, note: "Model her iki yarıda da karşılıklı gol ihtimalini düşük görüyor." })
      : estimateBothHalvesBtts(expected.home, expected.away, share),
  };
}

function estimateBothHalvesBtts(home: number, away: number, share: number): BotPick {
  const atLeastOne = (l: number) => 1 - Math.exp(-l);
  const half = (s: number) => atLeastOne(home * s) * atLeastOne(away * s);
  const p = half(share) * half(1 - share);
  return p >= 0.22
    ? { market: "Her iki yarıda KG", label: "VAR", probability: p, risk: "riskli", marketId: "both-halves-btts", selectionId: "yes-yes" }
    : { market: "Her iki yarıda KG", label: "Beklenmiyor", probability: p, note: "Her iki yarıda da karşılıklı gol ihtimali düşük." };
}
