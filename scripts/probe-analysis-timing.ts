// Times each stage of the analysis path for a Bayern fixture and a non-big-league fixture.
import { createNesinePublicFixtureSource } from "../src/domain/matches/nesine-public-fixture-source.js";
import { createFeedHistoryLoader } from "../src/domain/matches/mackolik-feed-history.js";
import { createFootballDataSource, combineStatSources } from "../src/domain/matches/football-data-source.js";
import { loadTeamStatsProfiles } from "../src/application/team-stats-profile.js";

const t = async <T>(label: string, work: () => Promise<T>): Promise<T | null> => {
  const s = Date.now();
  try { const v = await Promise.race([work(), new Promise<never>((_, r) => setTimeout(() => r(new Error("TIMEOUT 60s")), 60_000))]); console.log("TIMING", label, "ok", (Date.now() - s) + "ms"); return v; }
  catch (e) { console.log("TIMING", label, "ERROR", (e as Error).message, (Date.now() - s) + "ms"); return null; }
};
const all = await t("nesine bulletin", () => createNesinePublicFixtureSource().loadUpcomingFixtures()) ?? [];
console.log("TIMING fixtures", all.length);
const bayern = all.find(f => /bayern|m[uü]nih/i.test(f.homeTeam + " " + f.awayTeam)) ?? all[0];
const other = all.find(f => /almanya 3|3\. liga|3\.liga/i.test(f.competition)) ?? all[5];
const loader = createFeedHistoryLoader();
const csv = combineStatSources([{ name: "csv", source: createFootballDataSource() }]);
for (const f of [bayern, other]) {
  if (!f) continue;
  console.log("TIMING case", f.homeTeam, "-", f.awayTeam, "|", f.competition);
  await t("feed history", () => loader(f));
  const r = await t("team stats (csv)", () => loadTeamStatsProfiles(f, csv));
  console.log("TIMING diag", r?.diagnostics);
}
