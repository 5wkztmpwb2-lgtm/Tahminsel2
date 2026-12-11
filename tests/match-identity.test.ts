import { describe, expect, it } from "vitest";
import {
  recheckVerifiedMatchIdentity,
  verifyManualMatchSelection,
  type MackolikFixture,
  type NesineFixture,
} from "../src/domain/matches/match-identity.js";

const nesine: NesineFixture = {
  nesineMatchId: "N-100",
  homeTeam: "Fenerbahçe",
  awayTeam: "Galatasaray",
  competition: "Türkiye Süper Lig",
  kickoff: "2026-12-10T17:00:00.000Z",
};

const mackolik: MackolikFixture = {
  matchId: "MK-900",
  homeTeam: "FENERBAHCE",
  awayTeam: "Galatasaray",
  competition: "Turkiye Super Lig",
  kickoff: "2026-12-10T17:04:00.000Z",
};

const confirmed = { manualSelectionConfirmed: true };

describe("manual Nesine–Maçkolik identity verification", () => {
  it("verifies the same fixture and exposes the ID only after verification", () => {
    expect(verifyManualMatchSelection(nesine, mackolik, confirmed)).toMatchObject({
      status: "verified",
      reason: "identity_verified",
      verifiedMatchId: "MK-900",
    });
  });

  it("normalizes case, accents and whitespace without fuzzy matching", () => {
    const selected = { ...mackolik, homeTeam: "  FENERBAHCE  ", competition: " TÜRKIYE   SÜPER LIG " };
    expect(verifyManualMatchSelection(nesine, selected, confirmed).status).toBe("verified");
  });

  it("accepts official club suffix and supported league-name variants", () => {
    const result = verifyManualMatchSelection(
      { ...nesine, homeTeam: "Levante", awayTeam: "Alaves", competition: "İspanya La Liga" },
      { ...mackolik, homeTeam: "Levante UD", awayTeam: "Deportivo Alavés", competition: "LaLiga" },
      confirmed,
    );
    expect(result.status).toBe("verified");
  });

  it("accepts Maçkolik country-only competition labels for the same country", () => {
    const result = verifyManualMatchSelection(
      { ...nesine, homeTeam: "Levante", awayTeam: "Alaves", competition: "İspanya La Liga", kickoff: "2026-12-12T13:00:00.000Z" },
      { ...mackolik, homeTeam: "Levante", awayTeam: "Alaves", competition: "İspanya", kickoff: "2026-12-12T13:00:00.000Z" },
      confirmed,
    );
    expect(result).toMatchObject({ status: "verified", reason: "identity_verified", verifiedMatchId: "MK-900" });
  });

  it("rejects a fixture that names the same team as both home and away", () => {
    expect(verifyManualMatchSelection({ ...nesine, awayTeam: nesine.homeTeam }, mackolik, confirmed).reason)
      .toBe("teams_not_distinct");
    expect(verifyManualMatchSelection(nesine, { ...mackolik, awayTeam: mackolik.homeTeam }, confirmed).reason)
      .toBe("teams_not_distinct");
  });

  it("rejects reversed home and away teams", () => {
    expect(verifyManualMatchSelection(nesine, {
      ...mackolik, homeTeam: mackolik.awayTeam, awayTeam: mackolik.homeTeam,
    }, confirmed).reason).toBe("home_team_mismatch");
  });

  it("rejects a different team", () => {
    expect(verifyManualMatchSelection(nesine, { ...mackolik, awayTeam: "Başakşehir" }, confirmed).reason)
      .toBe("away_team_mismatch");
  });

  it("rejects a different competition", () => {
    expect(verifyManualMatchSelection(nesine, { ...mackolik, competition: "Türkiye Kupası" }, confirmed).reason)
      .toBe("competition_mismatch");
  });

  it("rejects kickoff outside the five-minute default tolerance", () => {
    const result = verifyManualMatchSelection(nesine, {
      ...mackolik, kickoff: "2026-12-10T17:06:00.000Z",
    }, confirmed);
    expect(result.reason).toBe("kickoff_outside_tolerance");
    expect(result.verifiedMatchId).toBeUndefined();
  });

  it("rejects missing team, competition, kickoff and match ID", () => {
    expect(verifyManualMatchSelection({ ...nesine, homeTeam: "" }, mackolik, confirmed).reason)
      .toBe("missing_nesine_team");
    expect(verifyManualMatchSelection(nesine, { ...mackolik, awayTeam: "" }, confirmed).reason)
      .toBe("missing_mackolik_team");
    expect(verifyManualMatchSelection(nesine, { ...mackolik, competition: "" }, confirmed).reason)
      .toBe("missing_competition");
    expect(verifyManualMatchSelection(nesine, { ...mackolik, kickoff: "" }, confirmed).reason)
      .toBe("missing_kickoff");
    expect(verifyManualMatchSelection(nesine, { ...mackolik, matchId: " " }, confirmed).reason)
      .toBe("missing_mackolik_match_id");
  });

  it("marks an unconfirmed manual selection as ambiguous", () => {
    const result = verifyManualMatchSelection(nesine, mackolik, { manualSelectionConfirmed: false });
    expect(result).toMatchObject({ status: "ambiguous", reason: "manual_selection_not_confirmed" });
    expect(result.verifiedMatchId).toBeUndefined();
  });

  it("rechecks identity before allowing statistics to attach", () => {
    expect(recheckVerifiedMatchIdentity(nesine, mackolik, mackolik, confirmed).status).toBe("verified");
    const changed = { ...mackolik, matchId: "MK-WRONG" };
    const result = recheckVerifiedMatchIdentity(nesine, mackolik, changed, confirmed);
    expect(result).toMatchObject({ status: "rejected", reason: "verified_identity_changed" });
    expect(result.verifiedMatchId).toBeUndefined();
  });

  it("never returns a verified ID for a mismatch", () => {
    const result = verifyManualMatchSelection(nesine, { ...mackolik, homeTeam: "Beşiktaş" }, confirmed);
    expect(result.status).toBe("rejected");
    expect(result.verifiedMatchId).toBeUndefined();
  });
  it("fails closed on null fixtures and malformed runtime options", () => {
    expect(verifyManualMatchSelection(null as unknown as NesineFixture, mackolik, confirmed).status)
      .toBe("rejected");
    expect(verifyManualMatchSelection(nesine, null as unknown as MackolikFixture, confirmed).status)
      .toBe("rejected");
    expect(verifyManualMatchSelection(nesine, mackolik, null as never).reason)
      .toBe("manual_selection_not_confirmed");
  });

  it("rejects non-string identity fields without throwing", () => {
    const malformed = { ...mackolik, homeTeam: 42 } as unknown as MackolikFixture;
    expect(verifyManualMatchSelection(nesine, malformed, confirmed).reason)
      .toBe("missing_mackolik_team");
    const badKickoff = { ...mackolik, kickoff: 42 } as unknown as MackolikFixture;
    expect(verifyManualMatchSelection(nesine, badKickoff, confirmed).reason)
      .toBe("missing_kickoff");
  });

  it("rejects invalid kickoff tolerances", () => {
    expect(verifyManualMatchSelection(nesine, mackolik, {
      manualSelectionConfirmed: true, kickoffToleranceMs: Number.NaN,
    }).status).toBe("rejected");
    expect(verifyManualMatchSelection(nesine, mackolik, {
      manualSelectionConfirmed: true, kickoffToleranceMs: -1,
    }).status).toBe("rejected");
    expect(verifyManualMatchSelection(nesine, mackolik, {
      manualSelectionConfirmed: true, kickoffToleranceMs: "300000" as unknown as number,
    }).status).toBe("rejected");
  });

});
