import type { MackolikFixture, NesineFixture } from "./match-identity.js";
import type { MackolikPublicMatchSource, PublicStatisticsResponse } from "./selected-match-statistics.js";

const FEED_URL = "https://vd.mackolik.com/livedata";
const REQUEST_TIMEOUT_MS = 12_000;

type FeedRow = unknown[];
type FeedPayload = { m?: FeedRow[] };

export interface MackolikPublicSourceOptions {
  fetchImpl?: typeof fetch;
  now?: () => Date;
}

/**
 * Read-only adapter for Maçkolik's publicly served daily fixture feed.
 * It downloads the selected match's calendar day once, keeps the response
 * in memory only, and returns only the row matching the clicked fixture.
 * No other fixture is persisted or imported into the app.
 *
 * The public feed contains fixtures/scores, not match statistics. Until a
 * public statistics endpoint is verified, fetchStatistics fails closed.
 */
export function createMackolikPublicMatchSource(
  options: MackolikPublicSourceOptions = {},
): MackolikPublicMatchSource {
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? (() => new Date());
  const dayCache = new Map<string, Promise<FeedRow[]>>();
  const selectedIds = new Map<string, { date: string; fixture: MackolikFixture }>();

  function trDate(value: string): string {
    const timestamp = Date.parse(value);
    if (!Number.isFinite(timestamp)) throw new Error("Nesine maçının başlama tarihi geçersiz.");
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Istanbul",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    }).formatToParts(new Date(timestamp));
    const part = (type: string) => parts.find(item => item.type === type)?.value ?? "";
    return part("day") + "/" + part("month") + "/" + part("year");
  }

  function kickoff(date: unknown, time: unknown): string | null {
    const dateMatch = String(date ?? "").match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    const timeMatch = String(time ?? "").match(/^(\d{1,2}):(\d{2})$/);
    if (!dateMatch || !timeMatch) return null;
    const iso = dateMatch[3] + "-" + dateMatch[2] + "-" + dateMatch[1] +
      "T" + timeMatch[1].padStart(2, "0") + ":" + timeMatch[2] + ":00+03:00";
    const parsed = new Date(iso);
    return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : null;
  }

  function parse(row: FeedRow): MackolikFixture | null {
    if (!Array.isArray(row) || row.length < 37) return null;
    const matchId = String(row[0] ?? "").trim();
    const iddaaCode = String(row[14] ?? "").trim();
    const homeTeam = String(row[2] ?? "").trim();
    const awayTeam = String(row[4] ?? "").trim();
    const group = Array.isArray(row[36]) ? row[36] as unknown[] : [];
    const competition = String(group[1] ?? "").trim();
    const date = kickoff(row[35], row[16]);
    if (!matchId || !homeTeam || !awayTeam || !competition || !date) return null;
    return { matchId, ...(iddaaCode ? { iddaaCode } : {}), homeTeam, awayTeam, competition, kickoff: date };
  }

  async function rowsForDate(date: string, forceRefresh = false): Promise<FeedRow[]> {
    if (!forceRefresh) {
      const cached = dayCache.get(date);
      if (cached) return cached;
    }
    const request = (async () => {
      const url = FEED_URL + "?date=" + encodeURIComponent(date) + "&_=" + now().getTime();
      const response = await fetchImpl(url, {
        headers: { Accept: "application/json", "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8" },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!response.ok) throw new Error("Maçkolik herkese açık fikstür akışı HTTP " + response.status);
      const payload = await response.json() as FeedPayload;
      return Array.isArray(payload?.m) ? payload.m : [];
    })();
    dayCache.set(date, request);
    try {
      return await request;
    } catch (error) {
      if (dayCache.get(date) === request) dayCache.delete(date);
      throw error;
    }
  }

  return {
    async findFixturesForSelectedNesineMatch(fixture: NesineFixture): Promise<MackolikFixture[]> {
      const date = trDate(fixture.kickoff);
      const rows = await rowsForDate(date);
      const candidates = rows.map(parse).filter((item): item is MackolikFixture => item !== null)
        .filter(item => item.homeTeam === fixture.homeTeam && item.awayTeam === fixture.awayTeam);
      for (const item of candidates) selectedIds.set(item.matchId, { date, fixture: item });
      return candidates;
    },

    async fetchFixture(matchId: string): Promise<MackolikFixture | null> {
      const selected = selectedIds.get(String(matchId));
      if (!selected) return null;
      const rows = await rowsForDate(selected.date, true);
      const current = rows.map(parse).find(item => item?.matchId === String(matchId)) ?? null;
      return current;
    },

    async fetchStatistics(_matchId: string): Promise<PublicStatisticsResponse> {
      // The publicly documented livedata feed has no detailed match-statistics
      // fields. Never fabricate statistics or silently substitute another source.
      return { publiclyAccessible: false, statistics: [] };
    },
  };
}
