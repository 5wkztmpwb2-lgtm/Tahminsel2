import { describe, expect, it } from "vitest";
import {
  BOTH_HALVES_KG_CODE, FIRST_HALF_CORNER_CODE, MTID_BOTH_HALVES_KG, MTID_FIRST_HALF_CORNER_RANGE,
} from "../src/application/named-market-odds.js";

describe("Nesine market codes verified against the live bulletin", () => {
  it("1.Y/2.Y KG (MTID 801)", () => {
    expect(MTID_BOTH_HALVES_KG).toBe(801);
    expect(BOTH_HALVES_KG_CODE).toEqual({ "Evet/Evet": 3, "Evet/Hayır": 2, "Hayır/Evet": 4, "Hayır/Hayır": 1 });
  });
  it("1.Y korner aralığı (MTID 340)", () => {
    expect(MTID_FIRST_HALF_CORNER_RANGE).toBe(340);
    expect(FIRST_HALF_CORNER_CODE).toEqual({ "0-4": 1, "5-6": 2, "7+": 3 });
  });
});
