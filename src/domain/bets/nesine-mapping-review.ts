import type { CanonicalMarket, SourceMarketLabel } from "./types.js";
import { TAHMINSEL2_MARKET_CATALOG } from "./tahminsel2-catalog.js";
import { findConflictingRawLabels, validateProductionMapping } from "./validation.js";

export type NesineMappingReviewStatus = "pending" | "approved" | "rejected";
export interface NesineMappingReviewRecord {
  mapping: SourceMarketLabel;
  status: NesineMappingReviewStatus;
  reviewerConfirmed: boolean;
  reviewedAt?: string;
  reviewerNote?: string;
}
export interface NesineMappingReviewIssue {
  index: number;
  code: "not_nesine" | "not_approved" | "reviewer_confirmation_missing" | "review_timestamp_invalid" | "mapping_invalid" | "raw_label_conflict" | "duplicate_raw_label_mapping";
  reason: string;
}
export interface NesineMappingReviewResult {
  approvedMappings: SourceMarketLabel[];
  issues: NesineMappingReviewIssue[];
  counts: { total: number; approved: number; pending: number; rejected: number; blocked: number };
}
function validIsoTimestamp(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(Z|([+-])(\d{2}):(\d{2}))$/.exec(value);
  if (!match) return false;
  const [, yearText, monthText, dayText, hourText, minuteText, secondText, zone, , offsetHourText, offsetMinuteText] = match;
  const year = Number(yearText), month = Number(monthText), day = Number(dayText);
  const hour = Number(hourText), minute = Number(minuteText), second = Number(secondText);
  if (month < 1 || month > 12 || day < 1 || hour > 23 || minute > 59 || second > 59) return false;
  const calendar = new Date(0);
  calendar.setUTCFullYear(year, month - 1, day);
  calendar.setUTCHours(0, 0, 0, 0);
  if (calendar.getUTCFullYear() !== year || calendar.getUTCMonth() !== month - 1 || calendar.getUTCDate() !== day) return false;
  if (zone !== "Z" && (Number(offsetHourText) > 14 || Number(offsetMinuteText) > 59 ||
      (Number(offsetHourText) === 14 && Number(offsetMinuteText) !== 0))) return false;
  return Number.isFinite(Date.parse(value));
}/** Only explicitly reviewed, confirmed and production-valid Nesine mappings enter the runtime allowlist. */
export function buildApprovedNesineMappings(
  records: readonly NesineMappingReviewRecord[],
  catalog: readonly CanonicalMarket[] = TAHMINSEL2_MARKET_CATALOG,
): NesineMappingReviewResult {
  const approvedMappings: SourceMarketLabel[] = [];
  const issues: NesineMappingReviewIssue[] = [];
  const candidates: Array<{ index: number; mapping: SourceMarketLabel }> = [];
  let pending = 0, rejected = 0, blocked = 0;
  if (!Array.isArray(records) || !Array.isArray(catalog)) {
    return { approvedMappings: [], issues: [{ index: -1, code: "mapping_invalid", reason: "Review records or catalog are malformed" }],
      counts: { total: 0, approved: 0, pending: 0, rejected: 0, blocked: 1 } };
  }
  records.forEach((record, index) => {
    if (!record || typeof record !== "object" || !record.mapping || typeof record.mapping !== "object") {
      issues.push({ index, code: "mapping_invalid", reason: "Review record is malformed" }); blocked++; return;
    }
    if (record.mapping.bookmaker !== "nesine") {
      issues.push({ index, code: "not_nesine", reason: "Tahminsel2 accepts only Nesine source mappings" }); blocked++; return;
    }
    if (record.status === "pending") {
      pending++; issues.push({ index, code: "not_approved", reason: "Mapping is pending manual review" }); return;
    }
    if (record.status === "rejected") {
      rejected++; issues.push({ index, code: "not_approved", reason: "Mapping was explicitly rejected during review" }); return;
    }
    if (record.status !== "approved") {
      issues.push({ index, code: "not_approved", reason: "Unknown review status; mapping remains blocked" }); blocked++; return;
    }
    if (record.reviewerConfirmed !== true) {
      issues.push({ index, code: "reviewer_confirmation_missing", reason: "Explicit reviewer confirmation is required" }); blocked++; return;
    }
    if (!validIsoTimestamp(record.reviewedAt)) {
      issues.push({ index, code: "review_timestamp_invalid", reason: "Approved mapping requires a valid reviewedAt timestamp" }); blocked++; return;
    }
    const validation = validateProductionMapping(record.mapping, catalog);
    if (!validation.ready) {
      issues.push({ index, code: "mapping_invalid", reason: validation.reason ?? "Production mapping validation failed" }); blocked++; return;
    }
    candidates.push({ index, mapping: record.mapping });
  });
  const conflicts = findConflictingRawLabels(candidates.map(item => item.mapping), catalog);
  const keyOf = (mapping: SourceMarketLabel) => [
    mapping.bookmaker,
    mapping.rawMarketName.trim().toLocaleLowerCase("tr-TR").replace(/\s+/g, " "),
    mapping.rawSelectionName.trim().toLocaleLowerCase("tr-TR").replace(/\s+/g, " "),
  ].join("::");
  const conflictKeys = new Set(conflicts.map(keyOf));
  const keyCounts = new Map<string, number>();
  for (const candidate of candidates) keyCounts.set(keyOf(candidate.mapping), (keyCounts.get(keyOf(candidate.mapping)) ?? 0) + 1);
  for (const candidate of candidates) {
    const key = keyOf(candidate.mapping);
    if (conflictKeys.has(key)) {
      issues.push({ index: candidate.index, code: "raw_label_conflict", reason: "The same exact Nesine label resolves to conflicting canonical outcomes" });
      blocked++;
    } else if ((keyCounts.get(key) ?? 0) > 1) {
      issues.push({ index: candidate.index, code: "duplicate_raw_label_mapping", reason: "The same Nesine market and selection label has multiple approved mapping records" });
      blocked++;
    } else approvedMappings.push(candidate.mapping);
  }
  return { approvedMappings, issues, counts: { total: records.length, approved: approvedMappings.length, pending, rejected, blocked } };
}
