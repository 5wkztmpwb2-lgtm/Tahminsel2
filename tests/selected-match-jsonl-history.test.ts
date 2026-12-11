import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { JsonlHistoricalMatchStore } from "../src/infrastructure/history/jsonl-historical-match-store.js";

const directories: string[] = [];
afterEach(async () => {
  await Promise.all(directories.splice(0).map(path => rm(path, { recursive: true, force: true })));
});

describe("JsonlHistoricalMatchStore", () => {
  it("returns only valid completed records for the requested competition", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tahminsel-history-"));
    directories.push(directory);
    const path = join(directory, "history.jsonl");
    const rows = [
      { status:"completed", matchId:"m-1", competition:"Premier League", kickoff:"2026-01-01T18:00:00.000Z", homeTeam:"Arsenal", awayTeam:"Chelsea", homeGoals:2, awayGoals:1, homeFirstHalfGoals:1, awayFirstHalfGoals:0 },
      { status:"completed", matchId:"m-2", competition:"La Liga", kickoff:"2026-01-02T18:00:00.000Z", homeTeam:"Real Madrid", awayTeam:"Sevilla", homeGoals:3, awayGoals:0 },
      { status:"scheduled", matchId:"bad", competition:"Premier League", kickoff:"2026-01-03T18:00:00.000Z", homeTeam:"A", awayTeam:"B", homeGoals:0, awayGoals:0 },
      { status:"completed", matchId:"m-1", competition:"Premier League", kickoff:"2026-01-04T18:00:00.000Z", homeTeam:"Arsenal", awayTeam:"Chelsea", homeGoals:0, awayGoals:0 },
    ];
    await writeFile(path, rows.map(row => JSON.stringify(row)).join("\\n"), "utf8");
    const store = new JsonlHistoricalMatchStore(path);
    const result = await store.loadCompetitionMatches({ competition: " premier league " } as never);
    expect(result).toHaveLength(1);
    expect(result[0]?.matchId).toBe("m-1");
    expect(result[0]?.homeFirstHalfGoals).toBe(1);
  });

  it("returns an empty history when the archive file does not exist", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tahminsel-history-"));
    directories.push(directory);
    const store = new JsonlHistoricalMatchStore(join(directory, "missing.jsonl"));
    await expect(store.loadCompetitionMatches({ competition: "League" } as never)).resolves.toEqual([]);
  });
});
