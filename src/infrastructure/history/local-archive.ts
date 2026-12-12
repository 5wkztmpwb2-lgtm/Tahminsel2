import { Platform } from "react-native";
import type { HistoricalTeamMatch } from "../../domain/analysis/historical-profile.js";

const DB_NAME = "tahminsel-data-pool.db";
const WEB_KEY = "tahminsel_data_pool_v1";
const MAX_IMPORT_BYTES = 20 * 1024 * 1024;
const MAX_IMPORT_ROWS = 100_000;

export type ArchiveImportResult = { imported: number; skipped: number; total: number };
let databasePromise: Promise<import("expo-sqlite").SQLiteDatabase> | null = null;

function normalize(value: string): string {
  return value.normalize("NFKD").replace(/[\\u0300-\\u036f]/g, "")
    .toLocaleLowerCase("tr-TR").replace(/ı/g, "i").trim().replace(/\\s+/g, " ");
}
function validRecord(value: unknown): value is HistoricalTeamMatch {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  const kickoff = typeof row.kickoff === "string" ? Date.parse(row.kickoff) : NaN;
  const nonnegative = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
  return row.status === "completed" &&
    typeof row.matchId === "string" && !!row.matchId.trim() &&
    typeof row.competition === "string" && !!row.competition.trim() &&
    typeof row.homeTeam === "string" && !!row.homeTeam.trim() &&
    typeof row.awayTeam === "string" && !!row.awayTeam.trim() &&
    normalize(row.homeTeam) !== normalize(row.awayTeam) &&
    Number.isFinite(kickoff) && kickoff <= Date.now() &&
    nonnegative(row.homeGoals) && Number.isInteger(row.homeGoals) &&
    nonnegative(row.awayGoals) && Number.isInteger(row.awayGoals) &&
    (row.homeFirstHalfGoals === undefined || (nonnegative(row.homeFirstHalfGoals) && Number.isInteger(row.homeFirstHalfGoals) && row.homeFirstHalfGoals <= row.homeGoals)) &&
    (row.awayFirstHalfGoals === undefined || (nonnegative(row.awayFirstHalfGoals) && Number.isInteger(row.awayFirstHalfGoals) && row.awayFirstHalfGoals <= row.awayGoals)) &&
    (row.homeXg === undefined || nonnegative(row.homeXg)) &&
    (row.awayXg === undefined || nonnegative(row.awayXg)) &&
    (row.homeOpponentStrength === undefined || (nonnegative(row.homeOpponentStrength) && row.homeOpponentStrength <= 100)) &&
    (row.awayOpponentStrength === undefined || (nonnegative(row.awayOpponentStrength) && row.awayOpponentStrength <= 100));
}
async function db() {
  if (Platform.OS === "web") throw new Error("web_uses_local_storage");
  if (!databasePromise) databasePromise = import("expo-sqlite").then(async SQLite => {
    const database = await SQLite.openDatabaseAsync(DB_NAME);
    await database.execAsync(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS historical_matches (
        match_id TEXT PRIMARY KEY NOT NULL,
        competition TEXT NOT NULL,
        kickoff TEXT NOT NULL,
        home_team TEXT NOT NULL,
        away_team TEXT NOT NULL,
        payload TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_historical_kickoff ON historical_matches(kickoff DESC);
      CREATE INDEX IF NOT EXISTS idx_historical_competition ON historical_matches(competition);
    `);
    return database;
  });
  return databasePromise;
}
function readWeb(): HistoricalTeamMatch[] {
  try {
    const parsed: unknown = JSON.parse(globalThis.localStorage.getItem(WEB_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter(validRecord) : [];
  } catch { return []; }
}
async function allRecords(): Promise<HistoricalTeamMatch[]> {
  if (Platform.OS === "web") return readWeb();
  const database = await db();
  const rows = await database.getAllAsync<{ payload: string }>("SELECT payload FROM historical_matches ORDER BY kickoff DESC");
  return rows.flatMap(row => { try { const value: unknown = JSON.parse(row.payload); return validRecord(value) ? [value] : []; } catch { return []; } });
}
export async function listLocalArchive(filters: { query?: string; competition?: string } = {}): Promise<HistoricalTeamMatch[]> {
  const rows = await allRecords();
  const query = normalize(filters.query ?? "");
  const competition = normalize(filters.competition ?? "");
  return rows.filter(row => (!competition || normalize(row.competition) === competition) &&
    (!query || [row.matchId, row.competition, row.homeTeam, row.awayTeam].some(value => normalize(value).includes(query))));
}
export async function importLocalArchive(records: unknown[]): Promise<ArchiveImportResult> {
  if (records.length > MAX_IMPORT_ROWS) throw new Error("İçe aktarma en fazla 100.000 satır olabilir.");
  const unique = new Map<string, HistoricalTeamMatch>();
  let skipped = 0;
  for (const item of records) {
    if (!validRecord(item)) { skipped++; continue; }
    if (unique.has(item.matchId)) { skipped++; continue; }
    unique.set(item.matchId, item);
  }
  const accepted = [...unique.values()];
  let imported = 0;
  if (Platform.OS === "web") {
    const existing = readWeb();
    const merged = new Map(existing.map(row => [row.matchId, row]));
    for (const row of accepted) if (!merged.has(row.matchId)) { merged.set(row.matchId, row); imported++; } else skipped++;
    globalThis.localStorage.setItem(WEB_KEY, JSON.stringify([...merged.values()]));
    return { imported, skipped, total: merged.size };
  }
  const database = await db();
  await database.withTransactionAsync(async () => {
    for (const row of accepted) {
      const result = await database.runAsync(
        "INSERT OR IGNORE INTO historical_matches (match_id, competition, kickoff, home_team, away_team, payload) VALUES (?, ?, ?, ?, ?, ?)",
        row.matchId, row.competition, row.kickoff, row.homeTeam, row.awayTeam, JSON.stringify(row),
      );
      if (result.changes > 0) imported++; else skipped++;
    }
  });
  const count = await database.getFirstAsync<{ total: number }>("SELECT COUNT(*) AS total FROM historical_matches");
  return { imported, skipped, total: count?.total ?? 0 };
}
export async function exportLocalArchive(): Promise<HistoricalTeamMatch[]> {
  return allRecords();
}
export function parseArchiveImport(source: string): unknown[] {
  if (source.length > MAX_IMPORT_BYTES) throw new Error("Dosya metni 20 MB sınırını aşıyor.");
  const trimmed = source.trim();
  if (!trimmed) throw new Error("İçe aktarılacak veri boş.");
  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    const parsed: unknown = JSON.parse(trimmed);
    const rows = Array.isArray(parsed) ? parsed : parsed && typeof parsed === "object" && Array.isArray((parsed as { records?: unknown }).records) ? (parsed as { records: unknown[] }).records : null;
    if (!rows) throw new Error("JSON, maç dizisi veya records dizisi içermeli.");
    return rows;
  }
  const lines = trimmed.split(/\\r?\\n/).filter(Boolean);
  if (lines.length < 2 || lines.length > MAX_IMPORT_ROWS + 1) throw new Error("CSV satır sayısı geçersiz.");
  const parseLine = (line: string): string[] => {
    const cells: string[] = []; let cell = ""; let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"' && quoted && line[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = !quoted;
      else if ((ch === "," || ch === ";") && !quoted) { cells.push(cell.trim()); cell = ""; }
      else cell += ch;
    }
    cells.push(cell.trim()); return cells;
  };
  const headers = parseLine(lines[0]).map(x => normalize(x).replace(/[ _-]+/g, ""));
  const aliases: Record<string, string[]> = {
    matchId: ["matchid", "id"], competition: ["competition", "league", "lig"], kickoff: ["kickoff", "date", "tarih"],
    homeTeam: ["hometeam", "home", "evsahibi"], awayTeam: ["awayteam", "away", "deplasman"],
    homeGoals: ["homegoals", "homescore", "evgol"], awayGoals: ["awaygoals", "awayscore", "depgol"],
    homeFirstHalfGoals: ["homefirsthalfgoals", "homeht", "eviy"], awayFirstHalfGoals: ["awayfirsthalfgoals", "awayht", "depiy"],
    homeXg: ["homexg", "evxg"], awayXg: ["awayxg", "depxg"],
  };
  const indexes = Object.fromEntries(Object.entries(aliases).map(([key, names]) => [key, headers.findIndex(h => names.includes(h))])) as Record<string, number>;
  const required = ["matchId", "competition", "kickoff", "homeTeam", "awayTeam", "homeGoals", "awayGoals"];
  if (required.some(key => indexes[key] < 0)) throw new Error("CSV başlıkları gerekli alanları içermiyor: matchId, competition, kickoff, homeTeam, awayTeam, homeGoals, awayGoals.");
  const numeric = new Set(["homeGoals", "awayGoals", "homeFirstHalfGoals", "awayFirstHalfGoals", "homeXg", "awayXg"]);
  return lines.slice(1).map(line => {
    const cells = parseLine(line); const row: Record<string, unknown> = { status: "completed" };
    for (const [key, index] of Object.entries(indexes)) if (index >= 0 && cells[index] !== undefined && cells[index] !== "") {
      row[key] = numeric.has(key) ? Number(cells[index].replace(",", ".")) : cells[index];
    }
    return row;
  });
}
