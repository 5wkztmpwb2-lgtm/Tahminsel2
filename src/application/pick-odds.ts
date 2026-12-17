import type { PickOdds, PickTable } from "../domain/bot-picks/bot-picks.js";

export interface QuoteLike { marketId: string; selectionId: string; decimalOdds?: number; line?: number; available?: boolean }

const cornerLine = (text: string) => {
  const m = /^(\d+(?:\.\d)?) (Üst|Alt)$/.exec(text);
  return m ? { line: Number(m[1]), direction: m[2] === "Üst" ? "over" as const : "under" as const } : null;
};

/**
 * Attaches the live Nesine price to every pick whose market exists there. A corner line that Nesine does not offer
 * is moved to the nearest offered line (same direction) so the pick can actually be played.
 */
export function attachNesineOdds(table: PickTable, quotes: readonly QuoteLike[]): PickTable {
  const priced = quotes.filter(q => typeof q.decimalOdds === "number" && q.decimalOdds > 1 && q.available !== false);
  const find = (marketId: string, selectionId: string, line?: number) =>
    priced.find(q => q.marketId === marketId && q.selectionId === selectionId && (line === undefined || q.line === line));
  const odds: Record<string, PickOdds> = {};
  const put = (key: string, label: string, q: QuoteLike | undefined) => {
    if (q && q.decimalOdds) odds[key] = { decimalOdds: q.decimalOdds, marketId: q.marketId, selectionId: q.selectionId, label, ...(q.line === undefined ? {} : { line: q.line }) };
  };
  const next: PickTable = { ...table };

  if (table.ms) put("ms", "MS " + table.ms, find("match-result", table.ms));
  if (table.htft) put("htft", "İY/MS " + table.htft, find("half-time-full-time", table.htft.replace("/", "-")));
  if (table.tga) put("tga", table.tga, find("total-goals-range", table.tga.replace(" Gol", "").replace("6+", "6-plus")));

  const corner = table.corners ? cornerLine(table.corners) : null;
  if (corner) {
    const offered = [...new Set(priced.filter(q => q.marketId === "total-corners-over-under" && q.line !== undefined).map(q => q.line!))];
    if (offered.length) {
      const line = offered.reduce((best, l) => (Math.abs(l - corner.line) < Math.abs(best - corner.line) ? l : best));
      next.corners = line.toFixed(1) + " " + (corner.direction === "over" ? "Üst" : "Alt");
      put("corners", "Korner " + next.corners, find("total-corners-over-under", corner.direction, line));
    }
  }
  // Ranges 0-4 and 7+ are exactly "Alt 4.5" and "Üst 6.5"; 5-6 has no single Nesine price.
  if (table.firstHalfCorners === "0-4") put("firstHalfCorners", "1. yarı korner Alt 4.5", find("first-half-corners-over-under", "under", 4.5));
  if (table.firstHalfCorners === "7+") put("firstHalfCorners", "1. yarı korner Üst 6.5", find("first-half-corners-over-under", "over", 6.5));

  next.odds = odds;
  return next;
}
