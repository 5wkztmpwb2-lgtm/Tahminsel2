import type { CanonicalMarket, SourceMarketLabel } from "./types.js";
import { BettingMappingRegistry } from "./mapping-registry.js";
import { normalizeDynamicThreshold, normalizeEuropeanHalfLine, normalizeEuropeanHandicapLine } from "./normalize.js";
import type { NesineMarketQuote } from "../analysis/market-readiness.js";

export interface RawNesineMarketRow {
  bookmaker: "nesine";
  marketName: string;
  selectionName: string;
  /** Source-provided line; required only for catalog markets with a line policy. */
  line?: string | number;
  threshold?: string | number;
  firstHalfLine?: string | number;
  secondHalfLine?: string | number;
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
function normalizeSourceLabel(value: string): string {
  return value.trim().toLocaleLowerCase("tr-TR").replace(/\s+/g, " ");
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
  const accepted: NormalizedNesineQuote[] = [];
  const rejected: RejectedNesineRow[] = [];
  const sourceIndexes = new Map<NormalizedNesineQuote, number>();
  if (!Array.isArray(rows) || !Array.isArray(mappings) || !Array.isArray(catalog)) {
    return { accepted, rejected: [{ index: -1, reason: "malformed_adapter_input" }] };
  }
  // Strip malformed top-level registry entries before any resolver traversal.
  // The resolver must never dereference a null catalog/mapping row from runtime data.
  const safeMappings = mappings.filter((item): item is SourceMarketLabel =>
    item !== null && typeof item === "object");
  const safeCatalog = catalog.filter((item): item is CanonicalMarket =>
    item !== null && typeof item === "object");
  const registry = new BettingMappingRegistry(safeMappings, safeCatalog);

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
    const rawMarket = safeCatalog.filter(item =>
      item && typeof item.id === "string" &&
      typeof item.labelTr === "string" && item.labelTr.trim().length > 0 &&
      item.verification === "verified" &&
      Array.isArray(item.evidence) && item.evidence.some(evidence => evidence?.bookmaker === "nesine")
    );
    const hasLineMarket = rawMarket.some(item => item.linePolicy !== undefined &&
      safeMappings.some(mapping => mapping && mapping.bookmaker === "nesine" &&
        typeof mapping.rawMarketName === "string" &&
        normalizeSourceLabel(mapping.rawMarketName) === normalizeSourceLabel(row.marketName) &&
        mapping.marketId === item.id));
    let line: number | undefined;
    if (row.line !== undefined) {
      // Parse exact integer/half-point candidates first; the canonical market
      // policy is enforced by the mapping registry. Quarter lines never pass.
      const parsed = normalizeEuropeanHalfLine(row.line) ?? normalizeEuropeanHandicapLine(row.line);
      if (parsed === null) {
        rejected.push({ index, reason: "invalid_european_line" });
        return;
      }
      line = parsed;
    } else if (hasLineMarket) {
      rejected.push({ index, reason: "required_source_line_missing" });
      return;
    }

    const matchingMarketIds = [...new Set(safeMappings
      .filter(item => item && item.bookmaker === "nesine" &&
        typeof item.rawMarketName === "string" && typeof item.marketId === "string" &&
        normalizeSourceLabel(item.rawMarketName) === normalizeSourceLabel(row.marketName))
      .map(item => item.marketId))];
    if (matchingMarketIds.length !== 1) {
      rejected.push({ index, reason: matchingMarketIds.length === 0 ? "source_market_not_registered" : "source_market_mapping_conflicted" });
      return;
    }
    const marketContract = safeCatalog.find(item => item.id === matchingMarketIds[0]);
    if (!marketContract) {
      rejected.push({ index, reason: "canonical_market_missing" });
      return;
    }
    const threshold = row.threshold === undefined
      ? undefined
      : marketContract.thresholdPolicy
        ? normalizeDynamicThreshold(row.threshold, marketContract.thresholdPolicy) ?? undefined
        : undefined;
    if (row.threshold !== undefined && threshold === undefined) {
      rejected.push({ index, reason: "invalid_or_unsupported_dynamic_threshold" });
      return;
    }
    const normalizedFirstHalfLine = row.firstHalfLine === undefined ? undefined : normalizeEuropeanHalfLine(row.firstHalfLine);
    const normalizedSecondHalfLine = row.secondHalfLine === undefined ? undefined : normalizeEuropeanHalfLine(row.secondHalfLine);
    if ((row.firstHalfLine !== undefined && normalizedFirstHalfLine == null) ||
        (row.secondHalfLine !== undefined && normalizedSecondHalfLine == null) ||
        ((normalizedFirstHalfLine == null) !== (normalizedSecondHalfLine == null))) {
      rejected.push({ index, reason: "invalid_or_incomplete_half_lines" });
      return;
    }
    const firstHalfLine = normalizedFirstHalfLine ?? undefined;
    const secondHalfLine = normalizedSecondHalfLine ?? undefined;
    const mapping = registry.resolve("nesine", row.marketName, row.selectionName, line, threshold,
      firstHalfLine !== undefined && secondHalfLine !== undefined
        ? { firstHalf: firstHalfLine, secondHalf: secondHalfLine }
        : undefined);
    if (mapping.status !== "matched" || !mapping.marketId || !mapping.selectionId) {
      rejected.push({ index, reason: mapping.reason ?? "source_label_not_verified" });
      return;
    }
    const market = safeCatalog.find(item => item.id === mapping.marketId);
    if (!market || (market.linePolicy === undefined && line !== undefined) ||
        (market.linePolicy !== undefined && line === undefined) ||
        (market.selectionModel === "both_halves_over_under" &&
          (firstHalfLine === undefined || secondHalfLine === undefined)) ||
        (market.selectionModel !== "both_halves_over_under" &&
          (firstHalfLine !== undefined || secondHalfLine !== undefined))) {
      rejected.push({ index, reason: "line_policy_mismatch" });
      return;
    }
    const normalizedItem: NormalizedNesineQuote = {
      quote: {
        marketId: mapping.marketId,
        selectionId: mapping.selectionId,
        bookmaker: "nesine",
        available: row.available,
        mappingVerified: true,
        decimalOdds: row.decimalOdds,
        ...(line === undefined ? {} : { line }),
        ...(mapping.threshold === undefined ? {} : { threshold: mapping.threshold }),
        ...(mapping.firstHalfLine === undefined ? {} : { firstHalfLine: mapping.firstHalfLine }),
        ...(mapping.secondHalfLine === undefined ? {} : { secondHalfLine: mapping.secondHalfLine }),
      },
      decimalOdds: row.decimalOdds,
    };
    accepted.push(normalizedItem);
    sourceIndexes.set(normalizedItem, index);
  });

  // A single Nesine market/outcome/line identity must have one unambiguous price.
  // Conflicting duplicate source rows are all rejected rather than averaged or arbitrarily selected.
  const identityOf = (item: NormalizedNesineQuote): string => [
    item.quote.marketId,
    item.quote.selectionId,
    item.quote.line ?? "no-line",
    item.quote.threshold ?? "no-threshold",
    item.quote.firstHalfLine ?? "no-first-half-line",
    item.quote.secondHalfLine ?? "no-second-half-line",
  ].join("|");
  const grouped = new Map<string, NormalizedNesineQuote[]>();
  for (const item of accepted) {
    const key = identityOf(item);
    const group = grouped.get(key) ?? [];
    group.push(item);
    grouped.set(key, group);
  }
  const conflictedRows = new Set<number>();
  for (const group of grouped.values()) {
    if (group.length > 1) {
      for (const item of group) {
        const sourceRowIndex = sourceIndexes.get(item) ?? -1;
        conflictedRows.add(sourceRowIndex);
        rejected.push({ index: sourceRowIndex, reason: "duplicate_nesine_quote_identity" });
      }
    }
  }
  const unambiguousAccepted = accepted.filter(item => !conflictedRows.has(sourceIndexes.get(item) ?? -1));
  return { accepted: unambiguousAccepted, rejected };
}
