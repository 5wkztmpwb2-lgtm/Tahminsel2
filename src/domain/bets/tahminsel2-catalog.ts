import { INITIAL_MARKET_CATALOG } from "./catalog.js";
import type { CanonicalMarket } from "./types.js";

/** Public catalog exposed by Tahminsel2: Nesine evidence only; player markets excluded. */
export const TAHMINSEL2_MARKET_CATALOG: CanonicalMarket[] = INITIAL_MARKET_CATALOG.filter((market) =>
  market.family !== "player_stats" && (
    market.evidence?.some((item) => item.bookmaker === "nesine") === true ||
    market.selections.some((selection) => selection.evidence.some((item) => item.bookmaker === "nesine")) ||
    market.selectionTemplates?.some((selection) => selection.evidence.some((item) => item.bookmaker === "nesine")) === true
  )
);
