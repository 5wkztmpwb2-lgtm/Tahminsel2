import { describe, expect, it } from "vitest";
import { buildApprovedNesineMappings } from "../src/domain/bets/nesine-mapping-review.js";
import type { CanonicalMarket, SourceMarketLabel } from "../src/domain/bets/types.js";
const evidence = [{ bookmaker: "nesine" as const, sourceUrl: "https://www.nesine.com", checkedAt: "2026-12-10T10:00:00Z" }];
const catalog: CanonicalMarket[] = [{ id: "match-result", family: "match_result", labelTr: "Maç sonucu", verification: "verified", evidence,
  selections: ["1", "X", "2"].map(id => ({ id, labelTr: id, verification: "verified" as const, evidence })) }];
const mapping = (selectionId: string, rawSelectionName: string): SourceMarketLabel => ({
  bookmaker: "nesine", rawMarketName: "Maç Sonucu", rawSelectionName, marketId: "match-result", selectionId, verification: "verified", evidence,
});
const approved = (value: SourceMarketLabel) => ({ mapping: value, status: "approved" as const, reviewerConfirmed: true, reviewedAt: "2026-12-10T10:05:00Z" });
describe("buildApprovedNesineMappings", () => {
  it("activates explicitly approved, confirmed and production-valid mappings", () => {
    const result = buildApprovedNesineMappings([approved(mapping("1", "1"))], catalog);
    expect(result.approvedMappings).toHaveLength(1); expect(result.issues).toHaveLength(0);
  });
  it("keeps pending and unconfirmed records out of the runtime allowlist", () => {
    const result = buildApprovedNesineMappings([
      { mapping: mapping("1", "1"), status: "pending", reviewerConfirmed: false },
      { ...approved(mapping("X", "X")), reviewerConfirmed: false },
    ], catalog);
    expect(result.approvedMappings).toHaveLength(0); expect(result.counts.pending).toBe(1); expect(result.counts.blocked).toBe(1);
  });
  it("blocks duplicate raw labels pointing to different canonical outcomes", () => {
    const result = buildApprovedNesineMappings([approved(mapping("1", "1")), approved(mapping("X", "1"))], catalog);
    expect(result.approvedMappings).toHaveLength(0); expect(result.issues.filter(issue => issue.code === "raw_label_conflict")).toHaveLength(2);
  });
  it("blocks duplicate approved records even when they point to the same canonical outcome", () => {
    const same = approved(mapping("1", "1"));
    const result = buildApprovedNesineMappings([same, same], catalog);
    expect(result.approvedMappings).toHaveLength(0);
    expect(result.issues.filter(issue => issue.code === "duplicate_raw_label_mapping")).toHaveLength(2);
  });
  it("rejects non-Nesine mappings", () => {
    const other = { ...mapping("1", "1"), bookmaker: "iddaa" as const };
    const result = buildApprovedNesineMappings([approved(other)], catalog);
    expect(result.approvedMappings).toHaveLength(0); expect(result.issues[0]?.code).toBe("not_nesine");
  });
  it("rejects ISO-shaped timestamps with impossible calendar dates or timezone offsets", () => {
    for (const reviewedAt of ["2026-02-31T10:05:00Z", "2026-12-10T10:05:00+25:00", "2026-12-10T10:05:00+14:30"]) {
      const result = buildApprovedNesineMappings([{ ...approved(mapping("1", "1")), reviewedAt }], catalog);
      expect(result.approvedMappings).toHaveLength(0);
      expect(result.issues[0]?.code).toBe("review_timestamp_invalid");
    }
  });
  it("blocks invalid review timestamps", () => {
    const result = buildApprovedNesineMappings([{ ...approved(mapping("1", "1")), reviewedAt: "yesterday" }], catalog);
    expect(result.approvedMappings).toHaveLength(0); expect(result.issues[0]?.code).toBe("review_timestamp_invalid");
  });
});
