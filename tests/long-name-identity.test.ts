import { describe, expect, it } from "vitest";
import { verifyManualMatchSelection } from "../src/domain/matches/match-identity.js";

const nesine = { nesineMatchId: "n", homeTeam: "Rizespor", awayTeam: "Başakşehir", competition: "Türkiye Süper Lig", kickoff: "2026-12-15T13:00:00.000Z" };
const mackolik = { matchId: "4542782", homeTeam: "Çaykur Rizespor", awayTeam: "Başakşehir FK", competition: "Süper Lig", kickoff: "2026-12-15T13:00:00.000Z" };

describe("identity with Maçkolik's longer names", () => {
  it("verifies when team words are contained and kickoff matches", () => {
    expect(verifyManualMatchSelection(nesine, mackolik, { nesineSelectionConfirmed: true }).status).toBe("verified");
  });
  it("still rejects a different opponent or a different kickoff", () => {
    expect(verifyManualMatchSelection(nesine, { ...mackolik, awayTeam: "Konyaspor" }, { nesineSelectionConfirmed: true }).status).toBe("rejected");
    expect(verifyManualMatchSelection(nesine, { ...mackolik, kickoff: "2026-12-15T17:00:00.000Z" }, { nesineSelectionConfirmed: true }).status).toBe("rejected");
  });
});
