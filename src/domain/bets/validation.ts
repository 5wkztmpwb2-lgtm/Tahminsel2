import type { CanonicalMarket, CanonicalSelection, SourceMarketLabel } from "./types.js";

export interface MappingValidation { ready: boolean; reason?: string }

const OFFICIAL_BOOKMAKER_DOMAINS: Readonly<Record<SourceMarketLabel["bookmaker"], string>> = {
  nesine: "nesine.com",
  iddaa: "iddaa.com",
  bilyoner: "bilyoner.com",
  oley: "oley.com",
  misli: "misli.com",
};

function isOfficialBookmakerUrl(bookmaker: SourceMarketLabel["bookmaker"], sourceUrl: string): boolean {
  try {
    const url = new URL(sourceUrl);
    const host = url.hostname.toLocaleLowerCase("en-US");
    const domain = OFFICIAL_BOOKMAKER_DOMAINS[bookmaker];
    const approvedQuery = url.search.length === 0 ||
      (bookmaker === "nesine" && /^\?code=\d+$/.test(url.search));
    return url.protocol === "https:" &&
      url.username.length === 0 && url.password.length === 0 && url.port.length === 0 &&
      approvedQuery && url.hash.length === 0 &&
      (host === domain || host.endsWith(`.${domain}`));
  } catch {
    return false;
  }
}

type EvidenceRecord = { bookmaker: SourceMarketLabel["bookmaker"]; sourceUrl: string; checkedAt: string };

function isBookmaker(value: unknown): value is SourceMarketLabel["bookmaker"] {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(OFFICIAL_BOOKMAKER_DOMAINS, value);
}

function isIsoTimestamp(value: string): boolean {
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
}

export function isEuropeanHalfLine(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0.5 &&
    Number.isInteger(value * 2) && Math.abs(value * 2 % 2) === 1;
}
export function isEuropeanHandicapLine(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && Number.isInteger(value * 2);
}

function isEvidenceRecord(value: unknown): value is EvidenceRecord {
  if (typeof value !== "object" || value === null) return false;
  const item = value as Record<string, unknown>;
  return isBookmaker(item.bookmaker) &&
    typeof item.sourceUrl === "string" &&
    typeof item.checkedAt === "string";
}

function isEvidenceList(value: unknown): value is EvidenceRecord[] {
  return Array.isArray(value) && value.every(isEvidenceRecord);
}

/** Fail closed: malformed runtime data is rejected before any nested access. */
export interface MappingValidationOptions {
  /** Allow a reusable source-label template during catalog readiness audits; runtime resolution still supplies and validates the actual line/threshold. */
  allowReusableDynamicParameters?: boolean;
}

export function validateProductionMapping(
  mapping: SourceMarketLabel,
  catalog: readonly CanonicalMarket[],
  options: MappingValidationOptions = {},
): MappingValidation {
  if (typeof mapping !== "object" || mapping === null ||
      typeof mapping.rawMarketName !== "string" || typeof mapping.rawSelectionName !== "string" ||
      typeof mapping.marketId !== "string" || typeof mapping.selectionId !== "string" ||
      !isBookmaker(mapping.bookmaker) || !isEvidenceList(mapping.evidence) ||
      !Array.isArray(catalog)) {
    return { ready: false, reason: "Mapping or catalog data is malformed" };
  }
  if (!mapping.rawMarketName.trim() || !mapping.rawSelectionName.trim()) {
    return { ready: false, reason: "Raw source market and selection labels are required" };
  }
  const matchingMarkets = catalog.filter((item: CanonicalMarket) =>
    typeof item === "object" && item !== null && item.id === mapping.marketId
  );
  if (matchingMarkets.length !== 1) {
    return { ready: false, reason: matchingMarkets.length === 0
      ? "Canonical market does not exist or is malformed"
      : "Canonical market ID is ambiguous" };
  }
  const market = matchingMarkets[0]!;
  if (market.linePolicy !== undefined && market.linePolicy !== "european_half" && market.linePolicy !== "european_handicap") {
    return { ready: false, reason: "Canonical market line policy is unsupported" };
  }
  if (mapping.line !== undefined && !(market.linePolicy === "european_half" ? isEuropeanHalfLine(mapping.line) : market.linePolicy === "european_handicap" ? isEuropeanHandicapLine(mapping.line) : false)) {
    return { ready: false, reason: "Mapping line must follow the canonical European line policy" };
  }
  const dynamic = market.selectionModel !== undefined;
  if (market.selectionModel === "player_selection") {
    if (mapping.line !== undefined || mapping.threshold !== undefined) {
      return { ready: false, reason: "Player-name selections do not accept numeric thresholds or lines" };
    }
  } else if (market.selectionModel === "over_under_line") {
    if (mapping.threshold !== undefined || (mapping.line === undefined && !options.allowReusableDynamicParameters) || market.linePolicy !== "european_half") {
      return { ready: false, reason: "Over/under line mappings require a European half line and no separate threshold" };
    }
  } else if (market.selectionModel === "both_halves_over_under") {
    const hasFirst = mapping.firstHalfLine !== undefined;
    const hasSecond = mapping.secondHalfLine !== undefined;
    if (mapping.line !== undefined || mapping.threshold !== undefined || hasFirst !== hasSecond ||
        (hasFirst && (!isEuropeanHalfLine(mapping.firstHalfLine) || !isEuropeanHalfLine(mapping.secondHalfLine)))) {
      return { ready: false, reason: "Both-halves markets require two independent European half-goal lines when runtime lines are supplied" };
    }
  } else if (market.selectionModel === "handicap_result") {
    if (mapping.threshold !== undefined || market.linePolicy !== "european_handicap" ||
        !["1", "X", "2"].includes(mapping.selectionId) ||
        (mapping.line !== undefined && !isEuropeanHandicapLine(mapping.line)) ||
        (mapping.selectionId === "X" && mapping.line !== undefined && !Number.isInteger(mapping.line))) {
      return { ready: false, reason: "Handicap result mappings require an integer/half handicap; draw is unavailable on half lines" };
    }
  } else if (dynamic) {
    const thresholdIsValid = mapping.threshold !== undefined && (
      (market.thresholdPolicy === "integer_at_least" && Number.isInteger(mapping.threshold) && mapping.threshold >= 0) ||
      (market.thresholdPolicy === "percentage_point" && Number.isInteger(mapping.threshold) && mapping.threshold >= 0 && mapping.threshold <= 100)
    );
    if (mapping.line !== undefined || market.thresholdPolicy === undefined || (!thresholdIsValid && !(options.allowReusableDynamicParameters && mapping.threshold === undefined))) {
      return { ready: false, reason: "Dynamic mapping requires an explicit threshold matching the market policy" };
    }
  } else if (mapping.threshold !== undefined) {
    return { ready: false, reason: "Static market does not accept a dynamic threshold" };
  }
  const canonicalSelections = dynamic ? market.selectionTemplates : market.selections;
  if (!Array.isArray(canonicalSelections)) return { ready: false, reason: "Canonical selection definitions are malformed" };
  const matchingSelections = canonicalSelections.filter((item: CanonicalMarket["selections"][number]) =>
    typeof item === "object" && item !== null && item.id === mapping.selectionId
  );
  if (matchingSelections.length !== 1) {
    return { ready: false, reason: matchingSelections.length === 0
      ? "Canonical selection does not exist or is malformed"
      : "Canonical selection ID is ambiguous" };
  }
  const selection = matchingSelections[0]!;
  if (!isEvidenceList(selection.evidence)) return { ready: false, reason: "Canonical selection does not exist or is malformed" };
  if (mapping.verification !== "verified" || market.verification !== "verified" || selection.verification !== "verified") {
    return { ready: false, reason: "Mapping, market, and selected outcome must all be verified" };
  }
  if (market.evidence !== undefined && !isEvidenceList(market.evidence)) {
    return { ready: false, reason: "Canonical market evidence is malformed" };
  }
  const marketEvidence = (market.evidence ?? []).filter((item: EvidenceRecord) => item.bookmaker === mapping.bookmaker);
  const selectionEvidence = selection.evidence.filter((item: EvidenceRecord) => item.bookmaker === mapping.bookmaker);
  if (mapping.evidence.length === 0 || marketEvidence.length === 0 || selectionEvidence.length === 0) {
    return { ready: false, reason: "Bookmaker-specific evidence is required on mapping, market, and selection" };
  }
  const evidence = [...mapping.evidence, ...marketEvidence, ...selectionEvidence];
  if (evidence.some((item: EvidenceRecord) =>
    !isOfficialBookmakerUrl(mapping.bookmaker, item.sourceUrl) ||
    !isIsoTimestamp(item.checkedAt) ||
    item.bookmaker !== mapping.bookmaker,
  )) return { ready: false, reason: "Evidence must use the bookmaker's official domain and a valid checked-at timestamp" };
  return { ready: true };
}

/** Detect one raw operator label being assigned to multiple canonical outcomes. */
export function findConflictingRawLabels(mappings: readonly SourceMarketLabel[], catalog?: readonly CanonicalMarket[]): SourceMarketLabel[] {
  if (!Array.isArray(mappings)) return [];
  const validMappings = mappings.filter((mapping): mapping is SourceMarketLabel =>
    typeof mapping === "object" && mapping !== null &&
    ["nesine", "iddaa", "bilyoner", "oley", "misli"].includes(mapping.bookmaker) &&
    typeof mapping.rawMarketName === "string" && mapping.rawMarketName.trim().length > 0 &&
    typeof mapping.rawSelectionName === "string" && mapping.rawSelectionName.trim().length > 0 &&
    typeof mapping.marketId === "string" && mapping.marketId.length > 0 &&
    typeof mapping.selectionId === "string" && mapping.selectionId.length > 0,
  );
  const keyOf = (mapping: SourceMarketLabel): string => [
    mapping.bookmaker,
    mapping.rawMarketName.trim().toLocaleLowerCase("tr-TR").replace(/\s+/g, " "),
    mapping.rawSelectionName.trim().toLocaleLowerCase("tr-TR").replace(/\s+/g, " "),
  ].join("::");
  const destinations = new Map<string, Set<string>>();
  for (const mapping of validMappings) {
    const key = keyOf(mapping);
    const destination = `${mapping.marketId}::${mapping.selectionId}`;
    const set = destinations.get(key) ?? new Set<string>();
    set.add(destination);
    destinations.set(key, set);
  }
  const conflictingKeys=[...destinations.entries()].filter(([,set])=>set.size>1).map(([key])=>key);
  const safeDynamicKeys=new Set<string>();
  if(catalog){
    for(const key of conflictingKeys){
      const rows=validMappings.filter(mapping=>keyOf(mapping)===key);
      const models=rows.map(mapping=>catalog.find(market=>market.id===mapping.marketId)?.selectionModel);
      const modelSet=new Set(models);
      const scopeSpecificDynamicPair=rows.length===2 &&
        rows.every(mapping=>mapping.rawSelectionName==="*") &&
        modelSet.size===2 && modelSet.has("player_threshold") && modelSet.has("match_threshold");
      if(scopeSpecificDynamicPair)safeDynamicKeys.add(key);
    }
  }
  return validMappings.filter((mapping) => (destinations.get(keyOf(mapping))?.size ?? 0) > 1 && !safeDynamicKeys.has(keyOf(mapping)));
}


/** Returns the finite outcomes or reusable dynamic outcome templates for a market. */
export function getCanonicalMarketSelections(market: CanonicalMarket): readonly CanonicalSelection[] {
  return market.selectionModel !== undefined ? (market.selectionTemplates ?? []) : market.selections;
}

/** Checks market-level official evidence. The selected outcome is validated separately,
 * so one conflicted option does not disable other independently verified outcomes.
 */
export function hasVerifiedCatalogEvidence(
  market: CanonicalMarket,
  bookmaker: SourceMarketLabel["bookmaker"],
  selectionId?: string,
): boolean {
  if (typeof market !== "object" || market === null ||
      market.verification !== "verified" ||
      (market.selectionModel === undefined && !Array.isArray(market.selections)) ||
      (market.selectionModel !== undefined && (!Array.isArray(market.selectionTemplates) || market.selectionTemplates.length === 0 || !Array.isArray(market.selections) || market.selections.length !== 0)) ||
      (market.evidence !== undefined && !isEvidenceList(market.evidence))) return false;
  const canonicalSelections = market.selectionModel !== undefined ? market.selectionTemplates! : market.selections;
  if (canonicalSelections.length === 0 ||
      canonicalSelections.some((selection) => typeof selection.id !== "string" || !selection.id.trim()) ||
      new Set(canonicalSelections.map((selection) => selection.id)).size !== canonicalSelections.length) return false;
  const marketEvidence = (market.evidence ?? []).filter((item: EvidenceRecord) => item.bookmaker === bookmaker);
  if (marketEvidence.length === 0 || !marketEvidence.every((item: EvidenceRecord) =>
    isOfficialBookmakerUrl(bookmaker, item.sourceUrl) && isIsoTimestamp(item.checkedAt)
  )) return false;

  // A conflicted market is blocked as a whole; per-outcome evidence cannot override it.
  if (selectionId === undefined) {
    return canonicalSelections.every((selection) => {
      if (selection.verification !== "verified" || !isEvidenceList(selection.evidence)) return false;
      const evidence = selection.evidence.filter((item: EvidenceRecord) => item.bookmaker === bookmaker);
      return evidence.length > 0 && evidence.every((item: EvidenceRecord) =>
        isOfficialBookmakerUrl(bookmaker, item.sourceUrl) && isIsoTimestamp(item.checkedAt)
      );
    });
  }

  const selected = canonicalSelections.filter((selection) => selection.id === selectionId);
  if (selected.length !== 1 || selected[0]!.verification !== "verified" ||
      !isEvidenceList(selected[0]!.evidence)) return false;
  const selectionEvidence = selected[0]!.evidence.filter((item: EvidenceRecord) => item.bookmaker === bookmaker);
  return selectionEvidence.length > 0 && selectionEvidence.every((item: EvidenceRecord) =>
    isOfficialBookmakerUrl(bookmaker, item.sourceUrl) && isIsoTimestamp(item.checkedAt)
  );
}


export type CatalogAuditIssueCode =
  | "invalid_market_identity" | "duplicate_market_id" | "invalid_market_verification"
  | "verified_market_missing_evidence" | "verified_market_missing_selections" | "dynamic_market_missing_selection_templates"
  | "duplicate_selection_id" | "invalid_selection_identity" | "invalid_selection_verification"
  | "verified_selection_missing_evidence" | "invalid_line_policy" | "invalid_settlement_policy" | "invalid_selection_model" | "invalid_threshold_policy" | "dynamic_market_has_static_selections" | "dynamic_market_missing_threshold_policy" | "invalid_time_scope" | "invalid_official_evidence";

export interface CatalogAuditIssue {
  code: CatalogAuditIssueCode;
  marketId?: string;
  selectionId?: string;
  message: string;
}

function isVerifiedOfficialEvidenceList(value: unknown): value is EvidenceRecord[] {
  return Array.isArray(value) && value.length > 0 && value.every((item) =>
    isEvidenceRecord(item) &&
    isOfficialBookmakerUrl(item.bookmaker, item.sourceUrl) &&
    isIsoTimestamp(item.checkedAt),
  );
}

/** Whole-catalog structural and evidence audit; this does not activate provider mappings. */
export function auditCanonicalMarketCatalog(catalog: readonly CanonicalMarket[]): CatalogAuditIssue[] {
  if (!Array.isArray(catalog)) return [{ code: "invalid_market_identity", message: "Catalog must be an array" }];
  const counts = new Map<string, number>();
  for (const market of catalog) {
    if (typeof market === "object" && market !== null && typeof market.id === "string" && market.id.trim()) {
      counts.set(market.id, (counts.get(market.id) ?? 0) + 1);
    }
  }
  const issues: CatalogAuditIssue[] = [];
  for (const market of catalog) {
    if (typeof market !== "object" || market === null || typeof market.id !== "string" ||
        !market.id.trim() || typeof market.labelTr !== "string" || !market.labelTr.trim()) {
      issues.push({ code: "invalid_market_identity", message: "Market ID and Turkish label are required" });
      continue;
    }
    const marketId = market.id;
    if ((counts.get(marketId) ?? 0) > 1) issues.push({ code: "duplicate_market_id", marketId, message: "Canonical market ID is duplicated" });
    if (!["unverified", "verified", "conflicted"].includes(market.verification)) {
      issues.push({ code: "invalid_market_verification", marketId, message: "Market verification status is invalid" });
    }
    const dynamicSelectionModels = ["team_or_total_threshold", "team_threshold", "match_threshold", "percentage_threshold", "player_threshold", "player_selection", "over_under_line", "handicap_result", "both_halves_over_under"];
    if (market.selectionModel !== undefined && !dynamicSelectionModels.includes(market.selectionModel)) {
      issues.push({ code: "invalid_selection_model", marketId, message: "Dynamic selection model is unsupported" });
    }
    if (market.thresholdPolicy !== undefined && !["integer_at_least", "percentage_point"].includes(market.thresholdPolicy)) {
      issues.push({ code: "invalid_threshold_policy", marketId, message: "Threshold policy is unsupported" });
    }
    if (market.selectionModel !== undefined) {
      if (Array.isArray(market.selections) && market.selections.length > 0) {
        issues.push({ code: "dynamic_market_has_static_selections", marketId, message: "Dynamic threshold market cannot invent a static selection list" });
      }
      if (market.selectionModel !== "player_selection" && market.selectionModel !== "over_under_line" && market.selectionModel !== "handicap_result" && market.selectionModel !== "both_halves_over_under" && market.thresholdPolicy === undefined) {
        issues.push({ code: "dynamic_market_missing_threshold_policy", marketId, message: "Dynamic threshold market requires an explicit threshold policy" });
      }
      if ((market.selectionModel === "player_selection" || market.selectionModel === "over_under_line" || market.selectionModel === "both_halves_over_under") && market.thresholdPolicy !== undefined) {
        issues.push({ code: "invalid_threshold_policy", marketId, message: "Player-name and over/under line markets must not declare a numeric threshold policy" });
      }
      if (market.selectionModel === "both_halves_over_under" && market.linePolicy !== undefined) {
        issues.push({ code: "invalid_line_policy", marketId, message: "Both-halves markets carry separate first- and second-half lines and must not declare a single line policy" });
      }
      if (market.selectionModel === "over_under_line" && market.linePolicy !== "european_half") {
        issues.push({ code: "invalid_line_policy", marketId, message: "Over/under line markets require the European half-line policy" });
      }
      if (!Array.isArray(market.selectionTemplates) || market.selectionTemplates.length === 0) {
        issues.push({ code: "dynamic_market_missing_selection_templates", marketId, message: "Dynamic threshold market requires reusable semantic selection templates" });
      }
    } else if (market.selectionTemplates !== undefined) {
      issues.push({ code: "dynamic_market_missing_selection_templates", marketId, message: "Static market cannot declare dynamic selection templates" });
    }
    if (market.timeScope !== undefined && !["regulation_90_plus_stoppage", "first_half_plus_stoppage", "second_half_plus_stoppage", "first_half_added_time_only", "second_half_added_time_only", "half_time_interval_only", "remaining_match_only", "pre_match_only", "regulation_plus_extra_time", "extra_time_only", "regulation_plus_extra_time_and_shootout"].includes(market.timeScope)) {
      issues.push({ code: "invalid_time_scope", marketId, message: "Market time scope is unsupported" });
    }
    if (market.settlementPolicy !== undefined && market.settlementPolicy !== "iddaa_card_count" && market.settlementPolicy !== "nesine_card_count" && market.settlementPolicy !== "source_card_count") {
      issues.push({ code: "invalid_settlement_policy", marketId, message: "Market settlement policy is unsupported" });
    }
    if (market.linePolicy !== undefined && market.linePolicy !== "european_half" && market.linePolicy !== "european_handicap") {
      issues.push({ code: "invalid_line_policy", marketId, message: "Market line policy is unsupported" });
    }
    if (market.verification === "verified") {
      if (!isVerifiedOfficialEvidenceList(market.evidence)) {
        issues.push({ code: "verified_market_missing_evidence", marketId, message: "Verified market requires valid official market evidence" });
      }
      const verifiedSelections = market.selectionModel !== undefined ? market.selectionTemplates : market.selections;
      if (!Array.isArray(verifiedSelections) || verifiedSelections.length === 0) {
        issues.push({ code: "verified_market_missing_selections", marketId, message: "Verified market requires at least one canonical selection definition" });
        continue;
      }
    }
    const selectionDefinitions = market.selectionModel !== undefined ? market.selectionTemplates : market.selections;
    if (!Array.isArray(selectionDefinitions)) continue;
    const selectionCounts = new Map<string, number>();
    for (const selection of selectionDefinitions) {
      if (typeof selection === "object" && selection !== null && typeof selection.id === "string" && selection.id.trim()) {
        selectionCounts.set(selection.id, (selectionCounts.get(selection.id) ?? 0) + 1);
      }
    }
    for (const selection of selectionDefinitions) {
      if (typeof selection !== "object" || selection === null || typeof selection.id !== "string" ||
          !selection.id.trim() || typeof selection.labelTr !== "string" || !selection.labelTr.trim()) {
        issues.push({ code: "invalid_selection_identity", marketId, message: "Selection ID and Turkish label are required" });
        continue;
      }
      const selectionId = selection.id;
      if ((selectionCounts.get(selectionId) ?? 0) > 1) {
        issues.push({ code: "duplicate_selection_id", marketId, selectionId, message: "Canonical selection ID is duplicated within its market" });
      }
      if (!["unverified", "verified", "conflicted"].includes(selection.verification)) {
        issues.push({ code: "invalid_selection_verification", marketId, selectionId, message: "Selection verification status is invalid" });
      }
      if (market.verification === "verified" && selection.verification !== "verified") {
        issues.push({ code: "invalid_selection_verification", marketId, selectionId, message: "Verified market cannot contain an unverified or conflicted selection" });
      }
      if (market.verification === "verified" && !isVerifiedOfficialEvidenceList(selection.evidence)) {
        issues.push({ code: "verified_selection_missing_evidence", marketId, selectionId, message: "Verified selection requires valid official selection evidence" });
      }
    }
  }
  return issues;
}
