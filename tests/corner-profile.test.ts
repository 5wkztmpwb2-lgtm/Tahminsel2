import { describe, expect, it, vi } from "vitest";
import { loadCornerProfile } from "../src/application/corner-profile.js";

const fixture = { homeTeam: "A", awayTeam: "B", competition: "L", kickoff: "2026-12-20T15:00:00+03:00" };
const mk = (id: string, home: string, away: string, day: number) => ({
  status: "completed", matchId: id, competition: "L", kickoff: "2026-12-" + String(day).padStart(2, "0") + "T15:00:00+03:00",
  homeTeam: home, awayTeam: away, homeGoals: 1, awayGoals: 1, homeFirstHalfGoals: 0, awayFirstHalfGoals: 0,
}) as never;

describe("corner profile", () => {
  const matches = [1, 2, 3, 4].map(i => mk("a" + i, "A", "X", i)).concat([1, 2, 3, 4].map(i => mk("b" + i, "Y", "B", i)));
  const names = (id: string) => ({ homeTeam: "h" + id, awayTeam: "a" + id });

  it("averages corners for and against", async () => {
    const fetchPast = vi.fn(async () => ({ publiclyAccessible: true, statistics: [
      { key: "corners_home", value: 6, period: "match" }, { key: "corners_away", value: 4, period: "match" }] }));
    const p = await loadCornerProfile(fixture, matches, { originalNames: names, fetchPastMatchStatistics: fetchPast }, 1);
    expect(p.profile).not.toBeNull();
    const q = p.profile!;
    expect(p.diagnostics).toContain("korner=4+4");
    expect(q.homeFor).toBe(6); expect(q.homeAgainst).toBe(4);
    expect(q.awayFor).toBe(4); expect(q.awayAgainst).toBe(6);
    expect(q.expectedTotal).toBe(10);
  });

  it("stops at the first refused page and returns no profile", async () => {
    const fetchPast = vi.fn(async () => ({ publiclyAccessible: false, statistics: [] }));
    const p = await loadCornerProfile(fixture, matches, { originalNames: id => names("z" + id), fetchPastMatchStatistics: fetchPast }, 10_000_000_000);
    expect(p.profile).toBeNull();
    expect(p.diagnostics).toContain("sebep=hata");
    expect(fetchPast).toHaveBeenCalledTimes(1);
  });
});
