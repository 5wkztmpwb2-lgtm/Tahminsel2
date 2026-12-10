import { INITIAL_MARKET_CATALOG } from "./catalog.js";
import type { CanonicalMarket } from "./types.js";

/**
 * Public Tahminsel2 catalog: only verified, market-level Nesine evidence.
 * Selection-level evidence alone cannot publish a market; player markets are
 * excluded by product scope even if a provider documents them.
 */
export const TAHMINSEL2_MARKET_CATALOG: CanonicalMarket[] = INITIAL_MARKET_CATALOG.filter((market) =>
  market.family !== "player_stats" &&
  market.verification === "verified" &&
  market.evidence?.some((item) => item.bookmaker === "nesine") === true
);
