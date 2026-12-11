import type { NesineFixture } from "./match-identity.js";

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

function hasAvailableMarket(event: UnknownRecord): boolean {
  if (!Array.isArray(event.MA)) return false;
  return event.MA.some(market => {
    if (!record(market) || !Array.isArray(market.OCA)) return false;
    return market.OCA.some(outcome =>
      record(outcome) && typeof outcome.O === "number" &&
      Number.isFinite(outcome.O) && outcome.O > 1.01,
    );
  });
}

/**
 * Read-only adapter for the public Nesine pre-match bulletin.
 * The endpoint/schema is unofficial and empirically mapped. It is fetched
 * once per cache interval; no account credentials or private API are used.
 * Only upcoming football events with at least one currently offered price
 * and a resolvable competition name are returned as fixtures.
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
        if (!record(event) || event.GT !== 1 || !hasAvailableMarket(event)) continue;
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
            homeTeam === awayTeam || !competition || !Number.isFinite(timestamp)) continue;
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
