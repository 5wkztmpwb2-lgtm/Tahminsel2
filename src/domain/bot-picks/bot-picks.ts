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
}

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
  scores: { picks: BotPick[]; expectedGoals: { home: number; away: number } } | null;
  bothHalvesBtts: BotPick | null;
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

function poissonPmf(lambda: number, max = 10): number[] {
  const p = [Math.exp(-lambda)];
  for (let k = 1; k <= max; k += 1) p.push(p[k - 1]! * lambda / k);
  const total = p.reduce((a, b) => a + b, 0);
  return p.map(x => x / total);
}

export function topScorelines(homeGoals: number, awayGoals: number, count = 2): Array<{ score: string; probability: number }> {
  const home = poissonPmf(homeGoals), away = poissonPmf(awayGoals);
  const all: Array<{ score: string; probability: number }> = [];
  for (let h = 0; h < home.length; h += 1) for (let a = 0; a < away.length; a += 1) {
    all.push({ score: h + "-" + a, probability: home[h]! * away[a]! });
  }
  return all.sort((x, y) => y.probability - x.probability).slice(0, count);
}

const HTFT_LABEL: Record<string, string> = {
  "1-1": "1/1", "1-X": "1/0", "1-2": "1/2", "X-1": "0/1", "X-X": "0/0", "X-2": "0/2", "2-1": "2/1", "2-X": "2/0", "2-2": "2/2",
};
const RANGE_LABEL: Record<string, string> = { "0-1": "0-1 Gol", "2-3": "2-3 Gol", "4-5": "4-5 Gol", "6-plus": "6+ Gol" };

export function buildBotPicks(model: GoalModelInput | null | undefined, corners: CornerProfile | null): BotPicks {
  const picks: BotPicks = {
    corners: corners ? pickCorners(corners) : null,
    totalGoals: null, sixPlus: null, halfTimeFullTime: null, scores: null, bothHalvesBtts: null,
  };
  if (!corners) picks.cornersReason = "Korner için iki takımın son maçlarının istatistiği yeterli değil.";
  if (!model || model.status === "blocked") return picks;

  const ranges = Object.entries(model.fullTime.goalRanges).sort((a, b) => b[1] - a[1]);
  const topRange = ranges[0];
  if (topRange) picks.totalGoals = {
    market: "Toplam Gol", label: RANGE_LABEL[topRange[0]] ?? topRange[0], probability: topRange[1],
    marketId: "total-goals-range", selectionId: topRange[0],
  };
  const sixPlus = model.fullTime.goalRanges["6-plus"];
  picks.sixPlus = sixPlus >= 0.12
    ? { market: "6+ Gol", label: "6+ Gol OLUR", probability: sixPlus, risk: "riskli", marketId: "total-goals-range", selectionId: "6-plus" }
    : { market: "6+ Gol", label: "Beklenmiyor", probability: sixPlus, note: "Model 6+ gol ihtimalini düşük görüyor." };

  if (model.halfTimeFullTime) {
    const best = Object.entries(model.halfTimeFullTime).sort((a, b) => b[1] - a[1])[0];
    if (best) picks.halfTimeFullTime = {
      market: "İY/MS", label: HTFT_LABEL[best[0]] ?? best[0], probability: best[1],
      marketId: "half-time-full-time", selectionId: best[0],
    };
  }
  const top = topScorelines(model.expectedGoals.home, model.expectedGoals.away, 2);
  picks.scores = {
    expectedGoals: { home: Math.round(model.expectedGoals.home * 100) / 100, away: Math.round(model.expectedGoals.away * 100) / 100 },
    picks: top.map(t => ({ market: "Skor", label: t.score, probability: t.probability })),
  };
  const yy = model.bothHalvesBtts?.["yes-yes"];
  if (typeof yy === "number") {
    picks.bothHalvesBtts = yy >= 0.22
      ? { market: "Her iki yarıda KG", label: "VAR", probability: yy, risk: "riskli", marketId: "both-halves-btts", selectionId: "yes-yes" }
      : { market: "Her iki yarıda KG", label: "Beklenmiyor", probability: yy, note: "Model her iki yarıda da karşılıklı gol ihtimalini düşük görüyor." };
  }
  return picks;
}
