import { readFile, stat } from "node:fs/promises";
import type { HistoricalTeamMatch } from "../../domain/analysis/historical-profile.js";
import type { NesineFixture } from "../../domain/matches/match-identity.js";

const MAX_ARCHIVE_BYTES = 50 * 1024 * 1024;
const MAX_RECORDS = 100_000;

function normalize(value: string): string {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("tr-TR").replace(/ı/g, "i").trim().replace(/\s+/g, " ");
}

function isFiniteNonNegative(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isHistoricalMatch(value: unknown): value is HistoricalTeamMatch {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  const kickoff = typeof row.kickoff === "string" ? Date.parse(row.kickoff) : NaN;
  return row.status === "completed" &&
    typeof row.matchId === "string" && row.matchId.trim().length > 0 &&
    typeof row.competition === "string" && row.competition.trim().length > 0 &&
    typeof row.homeTeam === "string" && row.homeTeam.trim().length > 0 &&
    typeof row.awayTeam === "string" && row.awayTeam.trim().length > 0 &&
    normalize(row.homeTeam) !== normalize(row.awayTeam) &&
    Number.isFinite(kickoff) && kickoff <= Date.now() &&
    isFiniteNonNegative(row.homeGoals) && Number.isInteger(row.homeGoals) &&
    isFiniteNonNegative(row.awayGoals) && Number.isInteger(row.awayGoals) &&
    (row.homeFirstHalfGoals === undefined ||
      (isFiniteNonNegative(row.homeFirstHalfGoals) && Number.isInteger(row.homeFirstHalfGoals) && row.homeFirstHalfGoals <= (row.homeGoals as number))) &&
    (row.awayFirstHalfGoals === undefined ||
      (isFiniteNonNegative(row.awayFirstHalfGoals) && Number.isInteger(row.awayFirstHalfGoals) && row.awayFirstHalfGoals <= (row.awayGoals as number))) &&
    (row.homeXg === undefined || isFiniteNonNegative(row.homeXg)) &&
    (row.awayXg === undefined || isFiniteNonNegative(row.awayXg)) &&
    (row.homeOpponentStrength === undefined || (isFiniteNonNegative(row.homeOpponentStrength) && row.homeOpponentStrength <= 100)) &&
    (row.awayOpponentStrength === undefined || (isFiniteNonNegative(row.awayOpponentStrength) && row.awayOpponentStrength <= 100));
}

/**
 * Read-only JSONL archive for a persistent host volume (e.g. a mounted Render
 * disk). One completed match per line. Invalid rows are rejected, not repaired.
 * This class never invents records and never writes to the archive.
 */
export class JsonlHistoricalMatchStore {
  private cachedMtimeMs = -1;
  private cachedRows: HistoricalTeamMatch[] = [];

  constructor(private readonly filePath: string) {
    if (!filePath.trim()) throw new Error("history_archive_path_required");
  }

  async loadAllMatches(): Promise<HistoricalTeamMatch[]> {
    let metadata;
    try {
      metadata = await stat(this.filePath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
    if (!metadata.isFile() || metadata.size > MAX_ARCHIVE_BYTES) {
      throw new Error("history_archive_invalid_size_or_type");
    }
    if (metadata.mtimeMs !== this.cachedMtimeMs) {
      const raw = await readFile(this.filePath, "utf8");
      const lines = raw.split(/\r?\n/).filter(line => line.trim().length > 0);
      if (lines.length > MAX_RECORDS) throw new Error("history_archive_record_limit_exceeded");
      const rows: HistoricalTeamMatch[] = [];
      const seen = new Set<string>();
      for (const line of lines) {
        let parsed: unknown;
        try { parsed = JSON.parse(line); } catch { continue; }
        if (!isHistoricalMatch(parsed)) continue;
        const match = parsed as HistoricalTeamMatch;
        if (seen.has(match.matchId)) continue;
        seen.add(match.matchId);
        rows.push(match);
      }
      this.cachedRows = rows;
      this.cachedMtimeMs = metadata.mtimeMs;
    }
    return [...this.cachedRows];
  }

  async loadCompetitionMatches(fixture: Pick<NesineFixture, "competition">): Promise<HistoricalTeamMatch[]> {
    const rows = await this.loadAllMatches();
    const competition = normalize(fixture.competition);
    return rows.filter(row => normalize(row.competition) === competition);
  }
}
