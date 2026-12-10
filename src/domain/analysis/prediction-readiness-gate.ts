import type { MarketReadiness } from "./market-readiness.js";

/**
 * The single allowlist boundary for any future prediction engine.
 * Only a fully-ready, identified outcome with no outstanding evidence may
 * cross this boundary. All other readiness states fail closed.
 */
export function selectPredictionEligibleOutcomes(
  readiness: readonly MarketReadiness[],
): MarketReadiness[] {
  if (!Array.isArray(readiness)) return [];
  return readiness.filter((item) =>
    item !== null &&
    typeof item === "object" &&
    item.status === "ready" &&
    typeof item.marketId === "string" &&
    item.marketId.trim().length > 0 &&
    typeof item.selectionId === "string" &&
    item.selectionId.trim().length > 0 &&
    Array.isArray(item.missingHistoricalEvidence) &&
    item.missingHistoricalEvidence.length === 0 &&
    Array.isArray(item.missingMackolikStatisticKeys) &&
    item.missingMackolikStatisticKeys.length === 0
  );
}
