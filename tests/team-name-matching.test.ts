import { describe, expect, it } from "vitest";
import { normalize, sameTeam } from "../src/domain/matches/mackolik-feed-history.js";

const same = (a: string, b: string) => sameTeam(normalize(a), normalize(b));

describe("team name matching between Nesine and Maçkolik", () => {
  it("matches abbreviations and short forms", () => {
    expect(same("PSG", "Paris Saint Germain")).toBe(true);
    expect(same("PSG", "Paris SG")).toBe(true);
    expect(same("Man City", "Manchester City")).toBe(true);
    expect(same("B. Dortmund", "Borussia Dortmund")).toBe(true);
    expect(same("Mamelodi", "Mamelodi Sundowns")).toBe(true);
    expect(same("Rizespor", "Çaykur Rizespor")).toBe(true);
  });
  it("does not merge different clubs", () => {
    expect(same("PSG", "Porto")).toBe(false);
    expect(same("Man City", "Man United")).toBe(false);
    expect(same("Ajax", "Ajax U19")).toBe(false);
    expect(same("Barcelona", "Barcelona B")).toBe(false);
    expect(same("Ajax U19", "Ajax U19")).toBe(true);
    expect(same("Arsenal", "Aston Villa")).toBe(false);
    expect(same("Inter", "Milan")).toBe(false);
    expect(same("Real Madrid", "Real Sociedad")).toBe(false);
  });
});
