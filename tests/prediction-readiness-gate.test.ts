import { describe, expect, it } from "vitest";
import { selectPredictionEligibleOutcomes } from "../src/domain/analysis/prediction-readiness-gate.js";
import type { MarketReadiness } from "../src/domain/analysis/market-readiness.js";

const ready: MarketReadiness = {
  marketId: "total-goals-over-under",
  selectionId: "over",
  status: "ready",
  reason: "all_declared_evidence_available",
  missingHistoricalEvidence: [],
  missingMackolikStatisticKeys: [],
  line: 2.5,
};

describe("prediction readiness gate", () => {
  it("passes only identified outcomes whose readiness is fully ready", () => {
    const rows: MarketReadiness[] = [
      ready,
      { ...ready, selectionId: "under", status: "insufficient_data", missingHistoricalEvidence: ["full_time_goals"] },
      { ...ready, selectionId: "draw", status: "unavailable" },
      { ...ready, selectionId: "invalid", status: "invalid_requirement" },
    ];
    expect(selectPredictionEligibleOutcomes(rows)).toEqual([ready]);
  });

  it("fails closed for malformed ready rows and outstanding evidence", () => {
    const malformed = [
      { ...ready, selectionId: "" },
      { ...ready, marketId: " " },
      { ...ready, missingHistoricalEvidence: ["expected_goals"] },
      { ...ready, missingMackolikStatisticKeys: ["shots_on_target"] },
      null,
    ] as unknown as MarketReadiness[];
    expect(selectPredictionEligibleOutcomes(malformed)).toEqual([]);
    expect(selectPredictionEligibleOutcomes(null as unknown as MarketReadiness[])).toEqual([]);
  });

  it("preserves each separately-ready outcome and line without collapsing markets", () => {
    const rows = [
      ready,
      { ...ready, line: 1.5 },
      { ...ready, selectionId: "under", line: 2.5 },
    ];
    expect(selectPredictionEligibleOutcomes(rows)).toEqual(rows);
  });
});
