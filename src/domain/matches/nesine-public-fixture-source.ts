import type { NesineFixture, NesineRawMarketSnapshot, NesineRawMarketOutcome } from "./match-identity.js";

const BULLETIN_URL = "https://cdnbulten.nesine.com/api/bulten/getprebultenfull";
const REQUEST_TIMEOUT_MS = 12_000;
const DEFAULT_CACHE_TTL_MS = 60_000;

type UnknownRecord = Record<string, unknown>;
export interface NesinePublicFixtureSourceOptions {
  fetchImpl?: typeof fetch;
  now?: () => number;
  cacheTtlMs?: number;
}

function record(value: unknown): value is UnknownRecord {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function sourceScalar(value: unknown): string | number | undefined {
  return typeof value === "string" || (typeof value === "number" && Number.isFinite(value))
    ? value : undefined;
}

function parseRawMarkets(event: UnknownRecord): NesineRawMarketSnapshot[] {
  if (!Array.isArray(event.MA)) return [];
  const markets: NesineRawMarketSnapshot[] = [];
  for (const value of event.MA) {
    if (!record(value) || !Array.isArray(value.OCA)) continue;
    const outcomes: NesineRawMarketOutcome[] = [];
    for (const rawOutcome of value.OCA) {
      if (!record(rawOutcome)) continue;
      const decimalOdds = typeof rawOutcome.O === "number" && Number.isFinite(rawOutcome.O) && rawOutcome.O > 1.01
        ? rawOutcome.O : undefined;
      outcomes.push({
        ...(sourceScalar(rawOutcome.N) === undefined ? {} : { selectionCode: sourceScalar(rawOutcome.N) }),
        ...(decimalOdds === undefined ? {} : { decimalOdds }),
        ...(typeof rawOutcome.ON === "string" && rawOutcome.ON ? { label: rawOutcome.ON } : {}),
        available: decimalOdds !== undefined,
      });
    }
    markets.push({
      ...(sourceScalar(value.ID) === undefined ? {} : { sourceMarketRowId: sourceScalar(value.ID) }),
      ...(sourceScalar(value.NO) === undefined ? {} : { sourceMarketNumber: sourceScalar(value.NO) }),
      ...(sourceScalar(value.MV) === undefined ? {} : { sourceMarketValue: sourceScalar(value.MV) }),
      ...(sourceScalar(value.MTID) === undefined ? {} : { marketTypeId: sourceScalar(value.MTID) }),
      ...(sourceScalar(value.MBS) === undefined ? {} : { marketBaseStatus: sourceScalar(value.MBS) }),
      ...(sourceScalar(value.SOV) === undefined ? {} : { sourceOverUnderValue: sourceScalar(value.SOV) }),
      ...(sourceScalar(value.MS) === undefined ? {} : { marketStatus: sourceScalar(value.MS) }),
      ...(sourceScalar(value.MSD) === undefined ? {} : { marketStartAt: sourceScalar(value.MSD) }),
      ...(sourceScalar(value.MED) === undefined ? {} : { marketEndAt: sourceScalar(value.MED) }),
      ...(sourceScalar(value.MT) === undefined ? {} : { marketType: sourceScalar(value.MT) }),
      ...(sourceScalar(value.MST) === undefined ? {} : { marketSubType: sourceScalar(value.MST) }),
      ...(sourceScalar(value.VT) === undefined ? {} : { variantType: sourceScalar(value.VT) }),
      outcomes,
    });
  }
  return markets;
}

function hasAvailableMarket(markets: readonly NesineRawMarketSnapshot[]): boolean {
  return markets.some(market => market.outcomes.some(outcome => outcome.available));
}

/**
 * Read-only adapter for the public Nesine pre-match bulletin.
 * Raw market and outcome codes are preserved as uninterpreted source evidence;
 * this adapter never assigns canonical betting meanings to those codes.
 */
export function createNesinePublicFixtureSource(
  options: NesinePublicFixtureSourceOptions = {},
): { loadUpcomingFixtures: () => Promise<NesineFixture[]> } {
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? Date.now;
  const cacheTtlMs = options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
  let cached: { expiresAt: number; promise: Promise<NesineFixture[]> } | null = null;

  async function loadUpcomingFixtures(): Promise<NesineFixture[]> {
    const currentTime = now();
    if (cached && cached.expiresAt > currentTime) return cached.promise;

    const promise = (async () => {
      const response = await fetchImpl(BULLETIN_URL, {
        method: "GET",
        headers: {
          Accept: "application/json",
          "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8",
          "Referer": "https://www.nesine.com/iddaa",
          "User-Agent": "Mozilla/5.0 (compatible; Tahminsel/1.0)",
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!response.ok) throw new Error("Nesine public bulletin HTTP " + response.status);
      const payload: unknown = await response.json();
      if (!record(payload) || !record(payload.sg) ||
          !Array.isArray(payload.sg.EA) || !Array.isArray(payload.sg.LA)) {
        throw new Error("Nesine public bulletin schema is invalid");
      }

      const leagueNames = new Map<string, string>();
      for (const league of payload.sg.LA) {
        if (!record(league)) continue;
        const id = league.LID;
        const name = league.N;
        if ((typeof id === "number" || typeof id === "string") &&
            typeof name === "string" && name.trim()) {
          leagueNames.set(String(id), name.trim());
        }
      }

      const fixtures: NesineFixture[] = [];
      const seen = new Set<string>();
      for (const event of payload.sg.EA) {
        if (!record(event) || event.GT !== 1) continue;
        const rawMarkets = parseRawMarkets(event);
        if (!hasAvailableMarket(rawMarkets)) continue;
        if (typeof event.C !== "number" && typeof event.C !== "string") continue;
        const nesineMatchId = String(event.C).trim();
        const homeTeam = typeof event.HN === "string" ? event.HN.trim() : "";
        const awayTeam = typeof event.AN === "string" ? event.AN.trim() : "";
        const competitionId = event.LC;
        const competition = (typeof competitionId === "number" || typeof competitionId === "string")
          ? leagueNames.get(String(competitionId)) ?? ""
          : "";
        const timestamp = typeof event.ESD === "number" ? event.ESD : NaN;
        if (!nesineMatchId || seen.has(nesineMatchId) || !homeTeam || !awayTeam ||
            homeTeam === awayTeam || !competition ||
            !Number.isFinite(timestamp)) continue;
        const kickoff = new Date(timestamp);
        if (!Number.isFinite(kickoff.getTime())) continue;
        const kickoffMs = kickoff.getTime();
        if (kickoffMs < currentTime || kickoffMs > currentTime + 48 * 60 * 60 * 1000) continue;
        seen.add(nesineMatchId);
        fixtures.push({
          nesineMatchId,
          homeTeam,
          awayTeam,
          competition,
          kickoff: kickoff.toISOString(),
          rawMarkets,
        });
      }
      fixtures.sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff));
      return fixtures;
    })();

    cached = { expiresAt: currentTime + cacheTtlMs, promise };
    try {
      return await promise;
    } catch (error) {
      if (cached?.promise === promise) cached = null;
      throw error;
    }
  }

  return { loadUpcomingFixtures };
}
