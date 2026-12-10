import type { CanonicalMarket, SourceMarketLabel } from "./types.js";
import { BettingMappingRegistry } from "./mapping-registry.js";
import { normalizeEuropeanHalfLine } from "./normalize.js";
import type { NesineMarketQuote } from "../analysis/market-readiness.js";

export interface RawNesineMarketRow {
  bookmaker: "nesine";
  marketName: string;
  selectionName: string;
  /** Source-provided line; required only for catalog markets with a line policy. */
  line?: string | number;
  /** Decimal odds as supplied by the selected Nesine feed. */
  decimalOdds: number;
  available: boolean;
}
export interface NormalizedNesineQuote {
  quote: NesineMarketQuote;
  decimalOdds: number;
}
export interface RejectedNesineRow {
  index: number;
  reason: string;
}
export interface NesineNormalizationResult {
  accepted: NormalizedNesineQuote[];
  rejected: RejectedNesineRow[];
}

/**
 * Converts already-retrieved Nesine rows through the exact, reviewed label registry.
 * This module performs no HTTP, scraping, browser automation, or provider access.
 */
export function normalizeNesineMarketRows(
  rows: readonly RawNesineMarketRow[],
  mappings: readonly SourceMarketLabel[],
  catalog: readonly CanonicalMarket[],
): NesineNormalizationResult {
  const registry = new BettingMappingRegistry(mappings, catalog);
  const accepted: NormalizedNesineQuote[] = [];
  const rejected: RejectedNesineRow[] = [];
  if (!Array.isArray(rows) || !Array.isArray(mappings) || !Array.isArray(catalog)) {
    return { accepted, rejected: [{ index: -1, reason: "malformed_adapter_input" }] };
  }

  rows.forEach((row, index) => {
    if (!row || row.bookmaker !== "nesine" ||
        typeof row.marketName !== "string" || !row.marketName.trim() ||
        typeof row.selectionName !== "string" || !row.selectionName.trim() ||
        typeof row.available !== "boolean" ||
        typeof row.decimalOdds !== "number" || !Number.isFinite(row.decimalOdds) ||
        row.decimalOdds <= 1) {
      rejected.push({ index, reason: "malformed_or_unsupported_nesine_row" });
      return;
    }
    const rawMarket = catalog.filter(item =>
      item.verification === "verified" &&
      item.evidence?.some(evidence => evidence.bookmaker === "nesine") &&
      item.labelTr.length > 0
    );
    const hasLineMarket = rawMarket.some(item => item.linePolicy !== undefined &&
      mappings.some(mapping => mapping.bookmaker === "nesine" &&
        mapping.rawMarketName.trim().toLocaleLowerCase("tr-TR") === row.marketName.trim().toLocaleLowerCase("tr-TR") &&
        mapping.marketId === item.id));
    let line: number | undefined;
    if (row.line !== undefined) {
      const parsed = normalizeEuropeanHalfLine(row.line);
      if (parsed === null) {
        rejected.push({ index, reason: "invalid_european_half_line" });
        return;
      }
      line = parsed;
    } else if (hasLineMarket) {
      rejected.push({ index, reason: "required_source_line_missing" });
      return;
    }

    const mapping = registry.resolve("nesine", row.marketName, row.selectionName, line);
    if (mapping.status !== "matched" || !mapping.marketId || !mapping.selectionId) {
      rejected.push({ index, reason: mapping.reason ?? "source_label_not_verified" });
      return;
    }
    const market = catalog.find(item => item.id === mapping.marketId);
    if (!market || (market.linePolicy === undefined && line !== undefined) ||
        (market.linePolicy !== undefined && line === undefined)) {
      rejected.push({ index, reason: "line_policy_mismatch" });
      return;
    }
    accepted.push({
      quote: {
        marketId: mapping.marketId,
        selectionId: mapping.selectionId,
        bookmaker: "nesine",
        available: row.available,
        mappingVerified: true,
        ...(line === undefined ? {} : { line }),
      },
      decimalOdds: row.decimalOdds,
    });
  });
  return { accepted, rejected };
}
