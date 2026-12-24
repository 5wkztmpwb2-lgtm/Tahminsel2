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

export type RangeId = "0-1" | "2-3" | "4-5" | "6-plus";

/** One complete, internally consistent match story. Every goal-related market is derived from the score pair. */
export interface Scenario {
  ht: string;
  ft: string;
  probability: number;
  /** Full-time result as bettors write it: 1, 0 (draw) or 2. */
  ms: "1" | "0" | "2";
  htft: string;
  total: number;
  tga: string;
  tgaId: RangeId;
  kg: boolean;
  bothHalvesKg: boolean;
}

/** One line of the bot's final table: a single selection per market, no percentages. */
export interface PickTable {
  ms: string | null;
  msKg: string | null;
  htft: string | null;
  score: string | null;
  htftScore: string | null;
  corners: string | null;
  firstHalfCorners: string | null;
  cards: string | null;
  shots: TeamCounts | null;
  shotsOnTarget: TeamCounts | null;
  offsides: TeamCounts | null;
  tga: string | null;
  /** 1. Yarı / 2. Yarı karşılıklı gol: "Evet/Hayır" etc. */
  bothHalvesKg?: string | null;
  /** Nesine prices for the rows whose market exists there; filled in by attachNesineOdds. */
  odds?: Record<string, PickOdds>;
}
export interface PickOdds { decimalOdds: number; marketId: string; selectionId: string; line?: number; label: string }
export interface TeamCounts { home: number; away: number; total: number }

/** Model probabilities behind the table; used server-side to build the risk-mode table. Never sent to the client. */
export interface ProbabilityBook {
  dist: Array<{ ht: string; ft: string; p: number }>;
  cornerMu: number | null;
  cardMu: number | null;
  team: { shots: { home: number; away: number } | null; shotsOnTarget: { home: number; away: number } | null; offsides: { home: number; away: number } | null };
}

export interface BotPicks {
  table: PickTable;
  book?: ProbabilityBook;
  corners: { safe: BotPick; risky: BotPick; expectedTotal: number } | null;
  cornersReason?: string;
  cards?: LinePicks | null;
  shots?: LinePicks | null;
  /** scenarios[0] is the bot's pick; the others are alternatives, each internally consistent. */
  scenarios: Scenario[];
  /** Most likely full-time scores with their model probability (0-1), highest first. */
  topScores: Array<{ score: string; probability: number }>;
  /** Marginal probability (model confidence) of each market outcome implied by the primary scenario. */
  confidence: { ms: number; htft: number; tga: number; kg: number; bothHalvesKg: number };
  expectedGoals: { home: number; away: number };
  /** "model" = team history; "blend" = history + Nesine prices; "odds" = Nesine prices only; "prior" = league averages. */
  basis: "model" | "blend" | "odds" | "prior";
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

export interface LinePicks { safe: BotPick; risky: BotPick; expectedTotal: number }

/** Over/under pick for any count statistic: a safe line near the mean and a riskier one further out. */
export function pickOverUnder(market: string, mu: number, dispersion: number, step = 1): LinePicks {
  const pmf = cornerDistribution(Math.max(mu, 0.5), dispersion);
  const lines: number[] = [];
  for (let l = Math.max(0.5, Math.floor(mu) - 6 + 0.5); l <= mu + 7; l += step) lines.push(l);
  const candidates = lines.flatMap(line => {
    const over = overProbability(pmf, line);
    return [
      { direction: "Üst" as const, line, probability: over },
      { direction: "Alt" as const, line, probability: 1 - over },
    ];
  });
  const safeCandidates = candidates.filter(c => c.probability >= 0.58).sort((a, b) =>
    Math.abs(a.line - mu) - Math.abs(b.line - mu) || b.probability - a.probability);
  const safeRaw = safeCandidates[0] ?? [...candidates].sort((a, b) => b.probability - a.probability)[0]!;
  const riskyLine = Math.max(0.5, safeRaw.direction === "Üst" ? safeRaw.line + 2 * step : safeRaw.line - 2 * step);
  const riskyOver = overProbability(pmf, riskyLine);
  const riskyProbability = safeRaw.direction === "Üst" ? riskyOver : 1 - riskyOver;
  const make = (direction: string, line: number, probability: number, risk: PickRisk): BotPick => ({
    market, label: line.toFixed(1) + " " + direction, probability: pct(probability) / 100, risk,
  });
  return {
    expectedTotal: Math.round(mu * 10) / 10,
    safe: make(safeRaw.direction, safeRaw.line, safeRaw.probability, "guvenli"),
    risky: make(safeRaw.direction, riskyLine, riskyProbability, "riskli"),
  };
}

export function pickCorners(profile: CornerProfile): LinePicks {
  return pickOverUnder("Korner", profile.expectedTotal, 1.35);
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

const rangeOf = (total: number): RangeId => (total <= 1 ? "0-1" : total <= 3 ? "2-3" : total <= 5 ? "4-5" : "6-plus");
/** Full-time score probabilities, summed over every half-time path. */
export function topFullTimeScores(dist: HalfFullOutcome[], mass: number, count = 5): Array<{ score: string; probability: number }> {
  const byScore = new Map<string, number>();
  for (const o of dist) byScore.set(o.ft, (byScore.get(o.ft) ?? 0) + o.probability);
  return [...byScore.entries()].sort((a, b) => b[1] - a[1]).slice(0, count)
    .map(([score, probability]) => ({ score, probability: Math.round((probability / (mass || 1)) * 1000) / 1000 }));
}

const parse = (score: string) => score.split("-").map(Number) as [number, number];
const sideOf = (h: number, a: number): "1" | "0" | "2" => (h > a ? "1" : h === a ? "0" : "2");

/** Single mid-line over/under call: the line closest to the expected value, on the side the model finds more likely. */
export function singleLine(mu: number, dispersion: number, step = 1): string {
  const pmf = cornerDistribution(Math.max(mu, 0.5), dispersion);
  let best: { line: number; direction: "Üst" | "Alt"; p: number } | null = null;
  for (let l = Math.max(0.5, Math.floor(mu) - 4 + 0.5); l <= mu + 5; l += step) {
    const over = overProbability(pmf, l);
    const side = over >= 0.5 ? { direction: "Üst" as const, p: over } : { direction: "Alt" as const, p: 1 - over };
    const distance = Math.abs(l - mu);
    if (!best || distance < Math.abs(best.line - mu)) best = { line: l, ...side };
  }
  return best!.line.toFixed(1) + " " + best!.direction;
}

/** First-half corner range (0-4, 5-6, 7+) assuming about 45% of corners come before half-time. */
export function firstHalfCornerProbs(totalExpected: number): Record<"0-4" | "5-6" | "7+", number> {
  const pmf = cornerDistribution(Math.max(totalExpected * 0.45, 0.5), 1.2);
  const low = pmf.slice(0, 5).reduce((a, b) => a + b, 0);
  const mid = (pmf[5] ?? 0) + (pmf[6] ?? 0);
  return { "0-4": low, "5-6": mid, "7+": 1 - low - mid };
}
export function firstHalfCornerRange(totalExpected: number): string {
  const { "0-4": low, "5-6": mid, "7+": high } = firstHalfCornerProbs(totalExpected);
  return low >= mid && low >= high ? "0-4" : mid >= high ? "5-6" : "7+";
}

const yn = (v: boolean) => (v ? "Evet" : "Hayır");
/** "Evet/Hayır" etc.: did both teams score in the first half / in the second half. */
export function bothHalvesKgLabel(ht: string, ft: string): string {
  const [hh, ha] = parse(ht), [fh, fa] = parse(ft);
  return yn(hh > 0 && ha > 0) + "/" + yn(fh - hh > 0 && fa - ha > 0);
}

export function teamMeans(profile: CornerProfile | null | undefined): { home: number; away: number } | null {
  return profile ? { home: (profile.homeFor + profile.awayAgainst) / 2, away: (profile.awayFor + profile.homeAgainst) / 2 } : null;
}

const bettorSide = (side: string) => (side === "0" ? "X" : side);

function teamCounts(profile: CornerProfile | null | undefined): TeamCounts | null {
  if (!profile) return null;
  const home = Math.round((profile.homeFor + profile.awayAgainst) / 2);
  const away = Math.round((profile.awayFor + profile.homeAgainst) / 2);
  return { home, away, total: home + away };
}

export function buildPickTable(
  main: Scenario | undefined,
  corners: CornerProfile | null,
  extras?: { cards?: CornerProfile | null; shots?: CornerProfile | null; shotsOnTarget?: CornerProfile | null; offsides?: CornerProfile | null },
): PickTable {
  return {
    ms: main ? bettorSide(main.ms) : null,
    msKg: main ? bettorSide(main.ms) + " ve " + (main.kg ? "Var" : "Yok") : null,
    htft: main ? main.htft.split("/").map(bettorSide).join("/") : null,
    score: main ? main.ft : null,
    htftScore: main ? main.ht + "/" + main.ft : null,
    corners: corners ? singleLine(corners.expectedTotal, 1.35) : null,
    firstHalfCorners: corners ? firstHalfCornerRange(corners.expectedTotal) : null,
    cards: extras?.cards ? "Toplam " + singleLine(extras.cards.expectedTotal, 1.2) : null,
    shots: teamCounts(extras?.shots),
    shotsOnTarget: teamCounts(extras?.shotsOnTarget),
    offsides: teamCounts(extras?.offsides),
    tga: main ? main.tga : null,
    bothHalvesKg: main ? bothHalvesKgLabel(main.ht, main.ft) : null,
  };
}

function makeBook(dist: ProbabilityBook["dist"], corners: CornerProfile | null, extras?: { cards?: CornerProfile | null; shots?: CornerProfile | null; shotsOnTarget?: CornerProfile | null; offsides?: CornerProfile | null }): ProbabilityBook {
  return {
    dist,
    cornerMu: corners ? corners.expectedTotal : null,
    cardMu: extras?.cards ? extras.cards.expectedTotal : null,
    team: { shots: teamMeans(extras?.shots), shotsOnTarget: teamMeans(extras?.shotsOnTarget), offsides: teamMeans(extras?.offsides) },
  };
}

export function buildBotPicks(model: GoalModelInput | null | undefined, corners: CornerProfile | null, odds?: OddsHint, extras?: { cards?: CornerProfile | null; shots?: CornerProfile | null; shotsOnTarget?: CornerProfile | null; offsides?: CornerProfile | null }): BotPicks {
  const usable = !!model && model.status !== "blocked" && model.expectedGoals.total > 0;
  // Bots read statistics only. Bookmaker prices never feed the goal model; they are looked up afterwards, only to show the price of a pick.
  void odds;
  const implied = null as ReturnType<typeof impliedExpectedGoals>;
  const prior = { home: PRIOR_GOALS.home, away: PRIOR_GOALS.away, total: PRIOR_GOALS.home + PRIOR_GOALS.away };
  let expected: { home: number; away: number; total: number };
  let basis: BotPicks["basis"];
  if (usable && implied) {
    // History and the bookmaker's prices each know something the other does not (form vs. injuries, motivation).
    expected = { home: 0.6 * model!.expectedGoals.home + 0.4 * implied.home, away: 0.6 * model!.expectedGoals.away + 0.4 * implied.away, total: 0 };
    expected.total = expected.home + expected.away;
    basis = "blend";
  } else if (usable) { expected = model!.expectedGoals; basis = "model"; }
  else if (implied) { expected = implied; basis = "odds"; }
  else { expected = prior; basis = "prior"; }
  const share = usable && model!.firstHalf && model!.firstHalf.expectedGoals > 0
    ? model!.firstHalf.expectedGoals / model!.expectedGoals.total : DEFAULT_FIRST_HALF_SHARE;

  // Corners depend only on corner data; goals, cards or anything else play no part.
  // No team corner data means no corner pick: a league-wide average would give the same answer for every match.
  const cornersPick = corners ? pickCorners(corners) : null;
  const cardsPick = extras?.cards ? pickOverUnder("Kart", extras.cards.expectedTotal, 1.2) : null;
  const shotsPick = extras?.shots ? pickOverUnder("Şut", extras.shots.expectedTotal, 1.5, 1) : null;

  if (basis === "prior") {
    // Neither team history nor bookmaker prices: refuse to invent a scoreline.
    return {
      table: buildPickTable(undefined, corners, extras),
      basis, cornersBasis: corners ? "teams" : "prior", corners: cornersPick, cards: cardsPick, shots: shotsPick,
      ...(corners ? {} : { cornersReason: "Korner için iki takımın son maçlarının istatistiği alınamadı." }),
      scenarios: [], topScores: [], expectedGoals: { home: 0, away: 0 },
      confidence: { ms: 0, htft: 0, tga: 0, kg: 0, bothHalvesKg: 0 },
      book: makeBook([], corners, extras),
    };
  }
  const dist = halfFullDistribution(expected.home, expected.away, share);
  const mass = dist.reduce((t, o) => t + o.probability, 0) || 1;
  const marginal = (pred: (o: HalfFullOutcome) => boolean) => dist.reduce((t, o) => t + (pred(o) ? o.probability : 0), 0) / mass;
  const ftOf = (o: HalfFullOutcome) => parse(o.ft);
  const msOf = (o: HalfFullOutcome) => sideOf(...ftOf(o));

  // 1) the most likely full-time result, 2) the most likely score pair inside it. Everything else follows from that pair.
  const msProbs = { "1": marginal(o => msOf(o) === "1"), "0": marginal(o => msOf(o) === "0"), "2": marginal(o => msOf(o) === "2") };
  const bestMs = (Object.entries(msProbs).sort((a, b) => b[1] - a[1])[0]![0]) as "1" | "0" | "2";
  // Walk down the hierarchy with marginal probabilities (result -> goal range -> score -> half-time), so the pick agrees with
  // the model's own most likely goal range instead of drifting to the single likeliest scoreline (which is nearly always 1-0).
  const sumBy = <K,>(rows: HalfFullOutcome[], key: (o: HalfFullOutcome) => K) => {
    const m = new Map<K, number>();
    for (const o of rows) m.set(key(o), (m.get(key(o)) ?? 0) + o.probability);
    return [...m.entries()].sort((a, b) => b[1] - a[1])[0]![0];
  };
  const withinMs = dist.filter(o => msOf(o) === bestMs);
  const bestRange = sumBy(withinMs, o => rangeOf(ftOf(o)[0] + ftOf(o)[1]));
  const withinRange = withinMs.filter(o => rangeOf(ftOf(o)[0] + ftOf(o)[1]) === bestRange);
  const bestFt = sumBy(withinRange, o => o.ft);
  const primary = withinRange.filter(o => o.ft === bestFt).reduce((a, b) => (b.probability > a.probability ? b : a));
  const others = dist.filter(o => o !== primary).slice(0, 2);

  const toScenario = (o: HalfFullOutcome): Scenario => {
    const [fh, fa] = ftOf(o), [hh, ha] = parse(o.ht);
    const total = fh + fa, id = rangeOf(total);
    const ms = msOf(o);
    const hs = sideOf(hh, ha);
    return {
      ht: o.ht, ft: o.ft, probability: o.probability / mass, ms,
      htft: hs + "/" + ms, total, tga: RANGE_LABEL[id] ?? id, tgaId: id,
      kg: fh > 0 && fa > 0,
      bothHalvesKg: hh > 0 && ha > 0 && fh - hh > 0 && fa - ha > 0,
    };
  };
  const scenarios = [primary, ...others].map(toScenario);
  const main = scenarios[0]!;
  const bothScore = (o: HalfFullOutcome) => ftOf(o)[0] > 0 && ftOf(o)[1] > 0;
  const sameBothHalves = (o: HalfFullOutcome) => {
    const [fh, fa] = ftOf(o), [hh, ha] = parse(o.ht);
    return hh > 0 && ha > 0 && fh - hh > 0 && fa - ha > 0;
  };
  return {
    table: buildPickTable(main, corners, extras),
    book: makeBook(dist.map(o => ({ ht: o.ht, ft: o.ft, p: o.probability / mass })), corners, extras),
    basis,
    cornersBasis: corners ? "teams" : "prior",
    corners: cornersPick, cards: cardsPick, shots: shotsPick,
    ...(corners ? {} : { cornersReason: "Korner için iki takımın son maçlarının istatistiği alınamadı." }),
    scenarios,
    topScores: topFullTimeScores(dist, mass),
    expectedGoals: { home: Math.round(expected.home * 100) / 100, away: Math.round(expected.away * 100) / 100 },
    confidence: {
      ms: msProbs[main.ms],
      htft: marginal(o => {
        const [hh, ha] = parse(o.ht);
        return sideOf(hh, ha) + "/" + msOf(o) === main.htft;
      }),
      tga: marginal(o => rangeOf(ftOf(o)[0] + ftOf(o)[1]) === main.tgaId),
      kg: main.kg ? marginal(bothScore) : 1 - marginal(bothScore),
      bothHalvesKg: main.bothHalvesKg ? marginal(sameBothHalves) : 1 - marginal(sameBothHalves),
    },
  };
}
