import type { CanonicalMarket, SourceMarketLabel } from "./types.js";
import type { NesineRawMarketSnapshot } from "../matches/match-identity.js";
import type { NesineMarketQuote } from "../analysis/market-readiness.js";
import { validateProductionMapping } from "./validation.js";

export interface NesineCodeMapping {
  marketTypeId: string | number;
  selectionCode: string | number;
  /** Exact provider SOV value, when the code's meaning depends on it. */
  sourceOverUnderValue?: string | number;
  marketType?: string | number;
  marketSubType?: string | number;
  variantType?: string | number;
  mapping: SourceMarketLabel;
  /** Explicitly reviewed interpretation of SOV; never inferred from the raw field. */
  line?: number;
  threshold?: number;
  firstHalfLine?: number;
  secondHalfLine?: number;
}
export interface NesineCodeMappingReviewRecord {
  record: NesineCodeMapping;
  status: "pending" | "approved" | "rejected";
  reviewerConfirmed: boolean;
  reviewedAt?: string;
}
export interface ApprovedNesineCodeMapping {
  record: NesineCodeMapping;
  reviewKey: string;
}
export interface NesineCodeMappingReviewResult {
  approved: ApprovedNesineCodeMapping[];
  blocked: Array<{ index: number; reason: string }>;
}
export interface NesineCodeQuoteResult {
  accepted: NesineMarketQuote[];
  rejected: Array<{ marketIndex: number; outcomeIndex: number; reason: string }>;
}
function validTimestamp(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
}
function validCode(value: unknown): value is string | number {
  return (typeof value === "string" && value.trim().length > 0) ||
    (typeof value === "number" && Number.isSafeInteger(value));
}
function validSourceValue(value: unknown): value is string | number {
  return (typeof value === "string" && value.trim().length > 0) ||
    (typeof value === "number" && Number.isFinite(value));
}
function keyOf(record: NesineCodeMapping): string {
  return [record.marketTypeId, String(record.selectionCode), record.sourceOverUnderValue ?? "any-sov",
    record.marketType ?? "any-type", record.marketSubType ?? "any-subtype", record.variantType ?? "any-variant"].join("|");
}
/** Exact, manually reviewed provider-code allowlist. Unknown and ambiguous codes fail closed. */
export function buildApprovedNesineCodeMappings(
  records: readonly NesineCodeMappingReviewRecord[],
  catalog: readonly CanonicalMarket[],
): NesineCodeMappingReviewResult {
  const candidates: Array<{ index: number; record: NesineCodeMapping }> = [];
  const blocked: Array<{ index: number; reason: string }> = [];
  if (!Array.isArray(records) || !Array.isArray(catalog)) {
    return { approved: [], blocked: [{ index: -1, reason: "malformed_review_input" }] };
  }
  records.forEach((review, index) => {
    const item = review?.record;
    if (!review || !item || !validCode(item.marketTypeId) ||
        !validCode(item.selectionCode) || !item.mapping || item.mapping.bookmaker !== "nesine" ||
        (item.marketType !== undefined && !validCode(item.marketType)) ||
        (item.marketSubType !== undefined && !validCode(item.marketSubType)) ||
        (item.variantType !== undefined && !validCode(item.variantType))) {
      blocked.push({ index, reason: "malformed_or_non_nesine_code_mapping" }); return;
    }
    if (review.status !== "approved" || review.reviewerConfirmed !== true) {
      blocked.push({ index, reason: "code_mapping_not_explicitly_approved" }); return;
    }
    if (!validTimestamp(review.reviewedAt)) {
      blocked.push({ index, reason: "code_mapping_review_timestamp_invalid" }); return;
    }
    if (item.sourceOverUnderValue !== undefined &&
        !validSourceValue(item.sourceOverUnderValue)) {
      blocked.push({ index, reason: "invalid_source_over_under_value" }); return;
    }
    const mapping: SourceMarketLabel = {
      ...item.mapping,
      rawMarketName: `MTID:${item.marketTypeId}`,
      rawSelectionName: `N:${String(item.selectionCode)}`,
      ...(item.line === undefined ? {} : { line: item.line }),
      ...(item.threshold === undefined ? {} : { threshold: item.threshold }),
      ...(item.firstHalfLine === undefined ? {} : { firstHalfLine: item.firstHalfLine }),
      ...(item.secondHalfLine === undefined ? {} : { secondHalfLine: item.secondHalfLine }),
    };
    const validation = validateProductionMapping(mapping, catalog);
    if (!validation.ready) {
      blocked.push({ index, reason: validation.reason ?? "canonical_code_mapping_invalid" }); return;
    }
    candidates.push({ index, record: item });
  });
  const counts = new Map<string, number>();
  for (const item of candidates) counts.set(keyOf(item.record), (counts.get(keyOf(item.record)) ?? 0) + 1);
  const approved: ApprovedNesineCodeMapping[] = [];
  for (const item of candidates) {
    const key = keyOf(item.record);
    if ((counts.get(key) ?? 0) !== 1) blocked.push({ index: item.index, reason: "duplicate_or_conflicting_provider_code_mapping" });
    else approved.push({ record: item.record, reviewKey: key });
  }
  return { approved, blocked };
}
function matches(record: NesineCodeMapping, market: NesineRawMarketSnapshot): boolean {
  return String(record.marketTypeId) === String(market.marketTypeId) &&
    String(record.marketType) === String(market.marketType) &&
    String(record.marketSubType) === String(market.marketSubType) &&
    String(record.variantType) === String(market.variantType) &&
    String(record.sourceOverUnderValue) === String(market.sourceOverUnderValue);
}
/** Converts only explicitly approved code pairs to canonical quotes; raw codes are never guessed. */
export function normalizeNesineRawMarketCodes(
  markets: readonly NesineRawMarketSnapshot[],
  approvedMappings: readonly ApprovedNesineCodeMapping[],
): NesineCodeQuoteResult {
  const accepted: NesineMarketQuote[] = [];
  const rejected: NesineCodeQuoteResult["rejected"] = [];
  if (!Array.isArray(markets) || !Array.isArray(approvedMappings)) {
    return { accepted, rejected: [{ marketIndex: -1, outcomeIndex: -1, reason: "malformed_code_adapter_input" }] };
  }
  markets.forEach((market, marketIndex) => {
    if (!market || !validCode(market.marketTypeId) || !Array.isArray(market.outcomes)) {
      rejected.push({ marketIndex, outcomeIndex: -1, reason: "malformed_raw_market" }); return;
    }
    market.outcomes.forEach((outcome: NesineRawMarketSnapshot["outcomes"][number], outcomeIndex: number) => {
      if (!outcome || !validCode(outcome.selectionCode) || !outcome.available ||
          typeof outcome.decimalOdds !== "number" || !Number.isFinite(outcome.decimalOdds) || outcome.decimalOdds <= 1) {
        rejected.push({ marketIndex, outcomeIndex, reason: "unavailable_or_invalid_raw_outcome" }); return;
      }
      const candidates = approvedMappings.filter(entry =>
        entry && entry.record && String(entry.record.selectionCode) === String(outcome.selectionCode) &&
        matches(entry.record, market));
      if (candidates.length !== 1) {
        rejected.push({ marketIndex, outcomeIndex, reason: candidates.length === 0
          ? "provider_market_or_selection_code_unmapped"
          : "provider_market_or_selection_code_ambiguous" }); return;
      }
      const record = candidates[0]!.record;
      accepted.push({
        marketId: record.mapping.marketId,
        selectionId: record.mapping.selectionId,
        bookmaker: "nesine",
        available: true,
        mappingVerified: true,
        decimalOdds: outcome.decimalOdds,
        ...(record.line === undefined ? {} : { line: record.line }),
        ...(record.threshold === undefined ? {} : { threshold: record.threshold }),
        ...(record.firstHalfLine === undefined ? {} : { firstHalfLine: record.firstHalfLine }),
        ...(record.secondHalfLine === undefined ? {} : { secondHalfLine: record.secondHalfLine }),
      });
    });
  });
  const counts = new Map<string, number>();
  const identity = (quote: NesineMarketQuote) => [quote.marketId, quote.selectionId, quote.line ?? "", quote.threshold ?? "", quote.firstHalfLine ?? "", quote.secondHalfLine ?? ""].join("|");
  for (const quote of accepted) counts.set(identity(quote), (counts.get(identity(quote)) ?? 0) + 1);
  const unique = accepted.filter(quote => (counts.get(identity(quote)) ?? 0) === 1);
  accepted.forEach((quote, index) => {
    if ((counts.get(identity(quote)) ?? 0) > 1) rejected.push({ marketIndex: -1, outcomeIndex: index, reason: "duplicate_canonical_quote_identity" });
  });
  return { accepted: unique, rejected };
}
