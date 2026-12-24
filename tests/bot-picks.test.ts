import { describe, expect, it } from "vitest";
import { impliedExpectedGoals, buildBotPicks, cornerDistribution, overProbability, pickCorners, topScorelines } from "../src/domain/bot-picks/bot-picks.js";

const model = {
  status: "ready" as const,
  expectedGoals: { home: 1.8, away: 1.1, total: 2.9 },
  fullTime: { goalRanges: { "0-1": 0.2, "2-3": 0.5, "4-5": 0.27, "6-plus": 0.03 } },
  halfTimeFullTime: { "1-1": 0.3, "1-X": 0.02, "1-2": 0.01, "X-1": 0.15, "X-X": 0.2, "X-2": 0.08, "2-1": 0.01, "2-X": 0.03, "2-2": 0.2 },
  bothHalvesBtts: { "yes-yes": 0.1, "yes-no": 0.2, "no-no": 0.5, "no-yes": 0.2 },
};

describe("corner picks", () => {
  it("distribution sums to one and is centred on the mean", () => {
    const pmf = cornerDistribution(10);
    expect(pmf.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
    expect(overProbability(pmf, 9.5)).toBeGreaterThan(0.45);
    expect(overProbability(pmf, 9.5)).toBeLessThan(0.6);
  });
  it("picks a safe line near the mean and a riskier one further out in the same direction", () => {
    const picks = pickCorners({ homeSample: 5, awaySample: 5, homeFor: 5, homeAgainst: 4, awayFor: 4.5, awayAgainst: 4.5, expectedTotal: 9 });
    expect(picks.safe.label).toMatch(/Üst|Alt/);
    expect(picks.safe.probability).toBeGreaterThanOrEqual(0.58);
    const dir = picks.safe.label.split(" ")[1];
    expect(picks.risky.label.split(" ")[1]).toBe(dir);
    expect(picks.risky.probability).toBeLessThan(picks.safe.probability);
  });
});

describe("scorelines", () => {
  it("returns first-half / full-time score pairs that are consistent", () => {
    const top = topScorelines(1.8, 1.1, 2);
    expect(top[0]!.score).toMatch(/^\d+-\d+ \/ \d+-\d+$/);
    for (const t of top) {
      const [ht, ft] = t.score.split(" / ").map(x => x.split("-").map(Number)) as [number[], number[]];
      expect(ft[0]!).toBeGreaterThanOrEqual(ht[0]!);
      expect(ft[1]!).toBeGreaterThanOrEqual(ht[1]!);
    }
    expect(top[0]!.probability).toBeGreaterThanOrEqual(top[1]!.probability);
  });
});

describe("buildBotPicks", () => {
  const corners = { homeSample: 5, awaySample: 5, homeFor: 5, homeAgainst: 4, awayFor: 4.5, awayAgainst: 4.5, expectedTotal: 9 };
  const check = (sc: ReturnType<typeof buildBotPicks>["scenarios"][number]) => {
    const [hh, ha] = sc.ht.split("-").map(Number) as [number, number];
    const [fh, fa] = sc.ft.split("-").map(Number) as [number, number];
    expect(fh).toBeGreaterThanOrEqual(hh);
    expect(fa).toBeGreaterThanOrEqual(ha);
    const side = (h: number, a: number) => (h > a ? "1" : h === a ? "0" : "2");
    expect(sc.ms).toBe(side(fh, fa));
    expect(sc.htft).toBe(side(hh, ha) + "/" + side(fh, fa));
    expect(sc.total).toBe(fh + fa);
    const range = sc.total <= 1 ? "0-1" : sc.total <= 3 ? "2-3" : sc.total <= 5 ? "4-5" : "6-plus";
    expect(sc.tgaId).toBe(range);
    expect(sc.kg).toBe(fh > 0 && fa > 0);
    expect(sc.bothHalvesKg).toBe(hh > 0 && ha > 0 && fh - hh > 0 && fa - ha > 0);
  };
  it("builds one primary scenario plus alternatives, all internally consistent", () => {
    for (const [h, a] of [[1.8, 1.1], [0.6, 0.5], [2.85, 0.45], [1, 1], [0.4, 2.2], [3.5, 3.0], [4.2, 2.8]] as Array<[number, number]>) {
      const p = buildBotPicks({ ...model, expectedGoals: { home: h, away: a, total: h + a }, firstHalf: null }, corners);
      expect(p.scenarios).toHaveLength(3);
      p.scenarios.forEach(check);
      expect(p.scenarios[0]!.probability).toBeGreaterThan(0);
      for (const v of Object.values(p.confidence)) { expect(v).toBeGreaterThan(0); expect(v).toBeLessThanOrEqual(1); }
    }
  });
  it("picks the most likely result and a six-plus total only when the score itself has six goals", () => {
    const fav = buildBotPicks({ ...model, expectedGoals: { home: 2.8, away: 0.5, total: 3.3 }, firstHalf: null }, null);
    expect(fav.scenarios[0]!.ms).toBe("1");
    const wild = buildBotPicks({ ...model, expectedGoals: { home: 4.2, away: 2.8, total: 7 }, firstHalf: null }, null);
    for (const sc of wild.scenarios) expect(sc.tgaId === "6-plus").toBe(sc.total >= 6);
  });
  it("corners come from corner data only", () => {
    const a = buildBotPicks({ ...model, expectedGoals: { home: 3, away: 0.4, total: 3.4 }, firstHalf: null }, corners);
    const b = buildBotPicks({ ...model, expectedGoals: { home: 0.5, away: 0.5, total: 1 }, firstHalf: null }, corners);
    expect(a.corners).toEqual(b.corners);
  });
  it("refuses to invent a scoreline or corner line when there is no data at all", () => {
    const picks = buildBotPicks({ ...model, status: "blocked" }, null);
    expect(picks.basis).toBe("prior");
    expect(picks.scenarios).toHaveLength(0);
    expect(picks.corners).toBeNull();
    expect(picks.cornersReason).toBeTruthy();
    expect(buildBotPicks(null, null).scenarios).toHaveLength(0);
  });
  it("ignores bookmaker prices: bots read statistics only", () => {
    const hint = { totalGoalsRange: { "0-1": 8, "2-3": 2.6, "4-5": 3, "6-plus": 12 }, halfTimeFullTime: { "1-1": 3, "1-X": 30, "1-2": 90, "X-1": 5, "X-X": 6, "X-2": 20, "2-1": 60, "2-X": 40, "2-2": 8 } };
    expect(buildBotPicks(model, null, hint).basis).toBe("model");
  });
});

describe("odds-implied strength", () => {
  it("recovers a strong favourite from Nesine half-time/full-time and goal-range prices", () => {
    // Prices a bookmaker would post for a heavy favourite (about 3.0 v 0.5 expected goals), margin ~6%.
    const ratio = { "1-1": 0.50, "1-X": 0.02, "1-2": 0.001, "X-1": 0.21, "X-X": 0.05, "X-2": 0.005, "2-1": 0.002, "2-X": 0.004, "2-2": 0.01 };
    const htft = Object.fromEntries(Object.entries(ratio).map(([k, v]) => [k, 1 / (v * 1.06)]));
    const tga = { "0-1": 1 / (0.12 * 1.06), "2-3": 1 / (0.45 * 1.06), "4-5": 1 / (0.33 * 1.06), "6-plus": 1 / (0.10 * 1.06) };
    const g = impliedExpectedGoals({ halfTimeFullTime: htft, totalGoalsRange: tga })!;
    expect(g.home).toBeGreaterThan(g.away * 2);
    expect(g.total).toBeGreaterThan(2.8);
  });
  it("is null with too few prices and uses them when history is missing", () => {
    expect(impliedExpectedGoals({ totalGoalsRange: { "0-1": 3 } })).toBeNull();
    expect(impliedExpectedGoals(undefined)).toBeNull();
    const picks = buildBotPicks(null, null, { totalGoalsRange: { "0-1": 8, "2-3": 2.6, "4-5": 3, "6-plus": 12 }, halfTimeFullTime: undefined });
    // Without team statistics the bot refuses to guess from prices.
    expect(picks.basis).toBe("prior");
  });
});



describe("final pick table", () => {
  const profile = (homeFor: number, homeAgainst: number, awayFor: number, awayAgainst: number) => ({
    homeSample: 5, awaySample: 5, homeFor, homeAgainst, awayFor, awayAgainst,
    expectedTotal: (homeFor + awayAgainst) / 2 + (awayFor + homeAgainst) / 2,
  });
  it("gives one selection per market in the bettor's notation", () => {
    const p = buildBotPicks({ ...model, expectedGoals: { home: 0.7, away: 2.1, total: 2.8 }, firstHalf: null },
      profile(5, 5, 6, 4), undefined,
      { cards: profile(2, 2, 2.5, 2), shots: profile(10, 12, 14, 11), shotsOnTarget: profile(3, 4, 6, 4), offsides: null });
    const t = p.table;
    expect(t.ms).toBe("2");
    expect(t.msKg).toMatch(/^2 ve (Var|Yok)$/);
    expect(t.htft).toMatch(/^[1X2]\/[1X2]$/);
    expect(t.htft!.split("/")[1]).toBe("2");
    expect(t.score).toMatch(/^\d+-\d+$/);
    expect(t.htftScore).toMatch(/^\d+-\d+\/\d+-\d+$/);
    expect(t.corners).toMatch(/^\d+\.5 (Üst|Alt)$/);
    expect(["0-4", "5-6", "7+"]).toContain(t.firstHalfCorners);
    expect(t.cards).toMatch(/^Toplam \d+\.5 (Üst|Alt)$/);
    expect(t.shots!.total).toBe(t.shots!.home + t.shots!.away);
    expect(t.shotsOnTarget).not.toBeNull();
    expect(t.offsides).toBeNull();
  });
  it("derives every goal market from the same score line", () => {
    for (const [h, a] of [[0.7, 2.1], [2.2, 0.5], [1.1, 1.1], [3.4, 2.6]] as Array<[number, number]>) {
      const t = buildBotPicks({ ...model, expectedGoals: { home: h, away: a, total: h + a }, firstHalf: null }, null).table;
      const [ht, ft] = t.htftScore!.split("/").map(v => v.split("-").map(Number)) as [number[], number[]];
      const side = (x: number[]) => (x[0]! > x[1]! ? "1" : x[0]! === x[1]! ? "X" : "2");
      expect(t.score).toBe(ft.join("-"));
      expect(t.ms).toBe(side(ft));
      expect(t.htft).toBe(side(ht) + "/" + side(ft));
      expect(t.msKg).toBe(side(ft) + " ve " + (ft[0]! > 0 && ft[1]! > 0 ? "Var" : "Yok"));
    }
  });
  it("leaves every market empty when there is no data", () => {
    const t = buildBotPicks(null, null).table;
    expect(Object.values(t).every(v => v === null)).toBe(true);
  });
});

import { topFullTimeScores as topFt } from "../src/domain/bot-picks/bot-picks.js";
import { halfFullDistribution as hfd } from "../src/domain/bot-picks/bot-picks.js";
describe("topFullTimeScores", () => {
  it("sums half-time paths and sorts", () => {
    const dist = hfd(1.5, 1.1, 0.45);
    const mass = dist.reduce((t, o) => t + o.probability, 0);
    const top = topFt(dist, mass, 5);
    expect(top).toHaveLength(5);
    expect(top[0]!.probability).toBeGreaterThanOrEqual(top[1]!.probability);
    expect(top[0]!.probability).toBeLessThan(0.2);
  });
});
