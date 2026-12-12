import type { HistoricalTeamMatch } from "../../domain/analysis/historical-profile.js";

const WEB_KEY = "tahminsel_data_pool_v1";
const MAX_IMPORT_BYTES = 20 * 1024 * 1024;
const MAX_IMPORT_ROWS = 100_000;
export type ArchiveImportResult = { imported: number; skipped: number; total: number };

function normalize(value: string): string {
  return value.normalize("NFKD").replace(/[\\u0300-\\u036f]/g, "")
    .toLocaleLowerCase("tr-TR").replace(/ı/g, "i").trim().replace(/\\s+/g, " ");
}
function validRecord(value: unknown): value is HistoricalTeamMatch {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  const kickoff = typeof row.kickoff === "string" ? Date.parse(row.kickoff) : NaN;
  const nonnegative = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
  return row.status === "completed" && typeof row.matchId === "string" && !!row.matchId.trim() &&
    typeof row.competition === "string" && !!row.competition.trim() &&
    typeof row.homeTeam === "string" && !!row.homeTeam.trim() &&
    typeof row.awayTeam === "string" && !!row.awayTeam.trim() &&
    normalize(row.homeTeam) !== normalize(row.awayTeam) && Number.isFinite(kickoff) && kickoff <= Date.now() &&
    nonnegative(row.homeGoals) && Number.isInteger(row.homeGoals) &&
    nonnegative(row.awayGoals) && Number.isInteger(row.awayGoals) &&
    (row.homeFirstHalfGoals === undefined || (nonnegative(row.homeFirstHalfGoals) && Number.isInteger(row.homeFirstHalfGoals) && row.homeFirstHalfGoals <= row.homeGoals)) &&
    (row.awayFirstHalfGoals === undefined || (nonnegative(row.awayFirstHalfGoals) && Number.isInteger(row.awayFirstHalfGoals) && row.awayFirstHalfGoals <= row.awayGoals)) &&
    (row.homeXg === undefined || nonnegative(row.homeXg)) && (row.awayXg === undefined || nonnegative(row.awayXg)) &&
    (row.homeOpponentStrength === undefined || (nonnegative(row.homeOpponentStrength) && row.homeOpponentStrength <= 100)) &&
    (row.awayOpponentStrength === undefined || (nonnegative(row.awayOpponentStrength) && row.awayOpponentStrength <= 100));
}
function readWeb(): HistoricalTeamMatch[] {
  try {
    const parsed: unknown = JSON.parse(globalThis.localStorage.getItem(WEB_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter(validRecord) : [];
  } catch { return []; }
}
export async function listLocalArchive(filters: { query?: string; competition?: string } = {}): Promise<HistoricalTeamMatch[]> {
  const query = normalize(filters.query ?? ""), competition = normalize(filters.competition ?? "");
  return readWeb().filter(row => (!competition || normalize(row.competition) === competition) &&
    (!query || [row.matchId, row.competition, row.homeTeam, row.awayTeam].some(value => normalize(value).includes(query))));
}
export async function importLocalArchive(records: unknown[]): Promise<ArchiveImportResult> {
  if (records.length > MAX_IMPORT_ROWS) throw new Error("İçe aktarma en fazla 100.000 satır olabilir.");
  const existing = readWeb(), merged = new Map(existing.map(row => [row.matchId, row]));
  let imported = 0, skipped = 0;
  for (const item of records) {
    if (!validRecord(item) || merged.has(item.matchId)) { skipped++; continue; }
    merged.set(item.matchId, item); imported++;
  }
  globalThis.localStorage.setItem(WEB_KEY, JSON.stringify([...merged.values()]));
  return { imported, skipped, total: merged.size };
}
export async function exportLocalArchive(): Promise<HistoricalTeamMatch[]> { return readWeb(); }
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
    const cells: string[] = []; let cell = "", quoted = false;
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
    matchId:["matchid","id"], competition:["competition","league","lig"], kickoff:["kickoff","date","tarih"],
    homeTeam:["hometeam","home","evsahibi"], awayTeam:["awayteam","away","deplasman"],
    homeGoals:["homegoals","homescore","evgol"], awayGoals:["awaygoals","awayscore","depgol"],
    homeFirstHalfGoals:["homefirsthalfgoals","homeht","eviy"], awayFirstHalfGoals:["awayfirsthalfgoals","awayht","depiy"],
    homeXg:["homexg","evxg"], awayXg:["awayxg","depxg"]
  };
  const indexes = Object.fromEntries(Object.entries(aliases).map(([key,names]) => [key,headers.findIndex(h => names.includes(h))])) as Record<string,number>;
  const required = ["matchId","competition","kickoff","homeTeam","awayTeam","homeGoals","awayGoals"];
  if (required.some(key => indexes[key] < 0)) throw new Error("CSV başlıkları gerekli alanları içermiyor: matchId, competition, kickoff, homeTeam, awayTeam, homeGoals, awayGoals.");
  const numeric = new Set(["homeGoals","awayGoals","homeFirstHalfGoals","awayFirstHalfGoals","homeXg","awayXg"]);
  return lines.slice(1).map(line => {
    const cells = parseLine(line), row: Record<string,unknown> = {status:"completed"};
    for (const [key,index] of Object.entries(indexes)) if (index >= 0 && cells[index] !== undefined && cells[index] !== "") row[key] = numeric.has(key) ? Number(cells[index].replace(",", ".")) : cells[index];
    return row;
  });
}
