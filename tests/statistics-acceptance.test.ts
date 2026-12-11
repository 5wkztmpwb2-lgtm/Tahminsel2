import { describe, expect, it } from "vitest";
import { acceptSelectedMatchStatistics, type SelectedMatchStatistics } from "../src/domain/matches/statistics-acceptance.js";
import { verifyManualMatchSelection, type MackolikFixture, type NesineFixture } from "../src/domain/matches/match-identity.js";

const nesine: NesineFixture = {
  nesineMatchId: "N-100", homeTeam: "Fenerbahçe", awayTeam: "Galatasaray",
  competition: "Türkiye Süper Lig", kickoff: "2026-12-10T17:00:00.000Z",
};
const mackolik: MackolikFixture = {
  matchId: "MK-900", homeTeam: "FENERBAHCE", awayTeam: "Galatasaray",
  competition: "Turkiye Super Lig", kickoff: "2026-12-10T17:04:00.000Z",
};
const options = { manualSelectionConfirmed: true };
const proof = verifyManualMatchSelection(nesine, mackolik, options);
const payload: SelectedMatchStatistics = {
  matchId: "MK-900", fixture: mackolik, manuallySelected: true, publiclyAccessible: true,
  statistics: [{ key: "shots_on_target", value: 5, period: "match" }],
};

describe("Maçkolik selected statistics acceptance", () => {
  it("accepts statistics only for the verified, manually selected public match", () => {
    expect(acceptSelectedMatchStatistics(nesine, mackolik, proof, nesine, payload, options))
      .toMatchObject({ accepted: true, reason: "statistics_accepted", matchId: "MK-900" });
  });
  it("rejects an unverified identity proof", () => {
    expect(acceptSelectedMatchStatistics(nesine, mackolik, { status: "rejected", reason: "home_team_mismatch" }, nesine, payload, options).reason)
      .toBe("identity_not_verified");
  });
  it("requires explicit manual selection and public accessibility", () => {
    expect(acceptSelectedMatchStatistics(nesine, mackolik, proof, nesine, { ...payload, manuallySelected: false }, options).reason)
      .toBe("manual_selection_required");
    expect(acceptSelectedMatchStatistics(nesine, mackolik, proof, nesine, { ...payload, publiclyAccessible: false }, options).reason)
      .toBe("public_source_required");
  });
  it("rejects any ID mismatch", () => {
    expect(acceptSelectedMatchStatistics(nesine, mackolik, proof, nesine, { ...payload, matchId: "MK-901" }, options).reason)
      .toBe("match_id_mismatch");
  });
  it("rejects a changed fixture before attaching statistics", () => {
    const changed = { ...payload, fixture: { ...mackolik, awayTeam: "Başakşehir" } };
    expect(acceptSelectedMatchStatistics(nesine, mackolik, proof, nesine, changed, options).reason)
      .toBe("fixture_identity_mismatch");
  });
  it("fails closed on missing fixture objects without throwing", () => {
    expect(acceptSelectedMatchStatistics(null as unknown as NesineFixture, mackolik, proof, nesine, payload, options).reason)
      .toBe("fixture_identity_mismatch");
    expect(acceptSelectedMatchStatistics(nesine, mackolik, proof, null as unknown as NesineFixture, payload, options).reason)
      .toBe("fixture_identity_mismatch");
  });
  it("rejects changed Nesine fixture identity", () => {
    expect(acceptSelectedMatchStatistics(nesine, mackolik, proof, { ...nesine, kickoff: "2026-12-11T17:00:00Z" }, payload, options).reason)
      .toBe("fixture_identity_mismatch");
  });
  it("rejects negative values, duplicate statistic keys and malformed payloads", () => {
    expect(acceptSelectedMatchStatistics(nesine, mackolik, proof, nesine, { ...payload, statistics: [{ key: "shots", value: -1, period: "match" }] }, options).reason)
      .toBe("invalid_statistics");
    expect(acceptSelectedMatchStatistics(nesine, mackolik, proof, nesine, { ...payload, statistics: [payload.statistics[0]!, { ...payload.statistics[0]!, value: 6 }] }, options).reason)
      .toBe("invalid_statistics");
    expect(acceptSelectedMatchStatistics(nesine, mackolik, proof, nesine, null as unknown as SelectedMatchStatistics, options).reason)
      .toBe("manual_selection_required");
    expect(acceptSelectedMatchStatistics(nesine, mackolik, proof, nesine, { ...payload, fixture: { ...mackolik, matchId: 5 } } as unknown as SelectedMatchStatistics, options).reason)
      .toBe("match_id_mismatch");
  });
  it("trims accepted statistic keys before exposing evidence", () => {
    const padded = { ...payload, statistics: [{ key: "  shots_on_target  ", value: 5, period: "match" as const }] };
    expect(acceptSelectedMatchStatistics(nesine, mackolik, proof, nesine, padded, options).statistics)
      .toEqual([{ key: "shots_on_target", value: 5, period: "match" }]);
  });
  it("rejects empty, non-finite or malformed statistics", () => {
    expect(acceptSelectedMatchStatistics(nesine, mackolik, proof, nesine, { ...payload, statistics: [] }, options).reason)
      .toBe("invalid_statistics");
    expect(acceptSelectedMatchStatistics(nesine, mackolik, proof, nesine, { ...payload, statistics: [{ key: "shots", value: Number.NaN, period: "match" }] }, options).reason)
      .toBe("invalid_statistics");
  });
});
