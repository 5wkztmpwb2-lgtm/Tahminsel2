import { describe, expect, it } from "vitest";
import { buildBotPicks, cornerDistribution, overProbability, pickCorners, topScorelines } from "../src/domain/bot-picks/bot-picks.js";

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
  it("gives one pick per market", () => {
    const picks = buildBotPicks(model, corners);
    expect(picks.basis).toBe("model");
    expect(picks.totalGoals?.label).toMatch(/Gol/);
    expect(picks.halfTimeFullTime?.label).toMatch(/^[102]\/[102]$/);
    expect(picks.scores?.picks).toHaveLength(2);
    expect(picks.corners).not.toBeNull();
    expect(picks.bothHalvesBtts?.label).toBe("Beklenmiyor");
  });
  it("flags 6+ goals for a very high-scoring match", () => {
    const hot = { ...model, expectedGoals: { home: 3.4, away: 2.6, total: 6 }, bothHalvesBtts: { "yes-yes": 0.3 } };
    const picks = buildBotPicks(hot, null);
    expect(picks.sixPlus?.label).toBe("6+ Gol OLUR");
    expect(picks.bothHalvesBtts?.label).toBe("VAR");
  });
  it("still produces every pick from league averages when the history is missing", () => {
    const picks = buildBotPicks({ ...model, status: "blocked" }, null);
    expect(picks.basis).toBe("prior");
    expect(picks.cornersBasis).toBe("prior");
    expect(picks.corners).not.toBeNull();
    expect(picks.totalGoals).not.toBeNull();
    expect(picks.halfTimeFullTime).not.toBeNull();
    expect(picks.scores?.picks.length).toBe(2);
    expect(picks.bothHalvesBtts).not.toBeNull();
    expect(buildBotPicks(null, null).basis).toBe("prior");
  });
});
