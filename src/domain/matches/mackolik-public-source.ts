import type { MackolikFixture, NesineFixture } from "./match-identity.js";
import type { MackolikPublicMatchSource, PublicStatisticsResponse } from "./selected-match-statistics.js";

const FEED_URL = "https://vd.mackolik.com/livedata";
const MACKOLIK_BASE_URL = "https://www.mackolik.com";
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
 * Detailed statistics are fetched only from the selected fixture’s public
 * Maçkolik match-statistics page. No bulk match-page requests are performed.
 */

/** Parse the server-rendered, publicly viewable Maçkolik match-statistics page. */
export function parseMackolikStatisticsHtml(html: string): import("./statistics-acceptance.js").MackolikStatistic[] {
  if (typeof html !== "string" || !html.trim()) return [];
  const result = new Map<string, import("./statistics-acceptance.js").MackolikStatistic>();
  const textOnly = (value: string) => value
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .trim();
  const numericValue = (value: string): number | null => {
    const cleaned = textOnly(value).replace(/\s/g, "");
    if (!/^\d+(?:[.,]\d+)?%?$/.test(cleaned)) return null;
    const parsed = Number(cleaned.replace("%", "").replace(",", "."));
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  };
  const statKey = (label: string): string => {
    const normalized = textOnly(label).normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase("tr-TR").replace(/ı/g, "i");
    const known: Array<[RegExp, string]> = [
      [/topa sahip olma|topla oynama|possession/, "possession"],
      [/isabetli sut|shots on target/, "shots_on_target"],
      [/toplam sut|sutlar|shots/, "shots"],
      [/korner|corner/, "corners"],
      [/faul|fouls/, "fouls"],
      [/ofsayt|offsides/, "offsides"],
      [/pas isabet|pass accuracy/, "pass_accuracy"],
      [/paslar|pas say|passes/, "passes"],
      [/sari kart|yellow cards/, "yellow_cards"],
      [/kirmizi kart|red cards/, "red_cards"],
    ];
    return known.find(([pattern]) => pattern.test(normalized))?.[1] ??
      (normalized.replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "unknown_stat");
  };
  // Maçkolik has changed the placement of its statistics tabs over time.
  // Do not require a specific <li nav-item> wrapper: public pages may render
  // the same Opta table outside that navigation container.
  const tables = /<table\b([^>]*)>([\s\S]*?)<\/table>/gi;
  let table: RegExpExecArray | null;
  while ((table = tables.exec(html)) !== null) {
    const tableMarkup = table[1] + table[2];
    const isStatisticsTable = /Opta-Stats-Bars|statistic|istatistik|stats/i.test(tableMarkup) ||
      /<th\b/i.test(table[2]);
    if (!isStatisticsTable) continue;
    const rows = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
    let row: RegExpExecArray | null;
    let label = "";
    while ((row = rows.exec(table[2])) !== null) {
      const heading = row[1].match(/<th\b[^>]*>([\s\S]*?)<\/th>/i);
      if (heading) {
        label = textOnly(heading[1]);
        continue;
      }
      if (!label) continue;
      const cells = [...row[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(cell => cell[1]);
      if (cells.length < 2) continue;
      const key = statKey(label);
      // Public match pages normally show home, label, away. Some render
      // only the two team values; both layouts are accepted.
      const home = numericValue(cells.length >= 3 ? cells[0] : cells[0]);
      const away = numericValue(cells.length >= 3 ? cells[cells.length - 1] : cells[1]);
      if (home !== null) result.set(key + "_home", { key: key + "_home", value: home, period: "match" });
      if (away !== null) result.set(key + "_away", { key: key + "_away", value: away, period: "match" });
    }
  }
  return [...result.values()];
}

export interface MackolikFinishedScore {
  homeFullTime: number;
  awayFullTime: number;
  homeFirstHalf: number;
  awayFirstHalf: number;
}

/**
 * Reads a finished score from a Maçkolik day-feed row. The layout was verified
 * against real matches: [6] status "MS", [7] half-time "H-A", [12]/[13] full-time
 * goals, [29]/[30] string copies of full-time, [31]/[32] string copies of half-time.
 * A score is returned only when every redundant copy agrees; otherwise null, so a
 * shifted or partial row can never settle a coupon.
 */
export function parseMackolikFinishedScore(row: unknown): MackolikFinishedScore | null {
  if (!Array.isArray(row) || row.length < 37) return null;
  if (String(row[6] ?? "").trim() !== "MS") return null;
  const whole = (value: unknown): number | null => {
    const text = typeof value === "number" ? String(value) : typeof value === "string" ? value.trim() : "";
    return /^\d{1,2}$/.test(text) ? Number(text) : null;
  };
  const homeFullTime = whole(row[12]);
  const awayFullTime = whole(row[13]);
  const half = typeof row[7] === "string" ? row[7].trim().match(/^(\d{1,2})\s*-\s*(\d{1,2})$/) : null;
  if (homeFullTime === null || awayFullTime === null || !half) return null;
  const homeFirstHalf = Number(half[1]);
  const awayFirstHalf = Number(half[2]);
  if (whole(row[29]) !== homeFullTime || whole(row[30]) !== awayFullTime) return null;
  if (whole(row[31]) !== homeFirstHalf || whole(row[32]) !== awayFirstHalf) return null;
  if (homeFirstHalf > homeFullTime || awayFirstHalf > awayFullTime) return null;
  return { homeFullTime, awayFullTime, homeFirstHalf, awayFirstHalf };
}

export function buildMackolikStatisticsUrl(homeTeam: string, awayTeam: string, matchId: string): string {
  const slugPart = (value: string) => value.normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("tr-TR").replace(/ı/g, "i")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const slug = slugPart(homeTeam) + "-vs-" + slugPart(awayTeam);
  return MACKOLIK_BASE_URL + "/mac/" + slug + "/istatistik/" + encodeURIComponent(matchId);
}

export type MackolikResultLookup =
  | { status: "played"; score: MackolikFinishedScore }
  | { status: "not_finished" }
  | { status: "not_found" };

export function createMackolikPublicMatchSource(
  options: MackolikPublicSourceOptions = {},
): MackolikPublicMatchSource & {
  findResultForNesineMatch(fixture: NesineFixture): Promise<MackolikResultLookup>;
  /** Public statistics page of one already finished match (single request, no bulk access). */
  fetchPastMatchStatistics(homeTeam: string, awayTeam: string, matchId: string): Promise<PublicStatisticsResponse>;
} {
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? (() => new Date());
  const dayCache = new Map<string, Promise<FeedRow[]>>();
  const selectedIds = new Map<string, { date: string; fixture: MackolikFixture }>();
  let lastLookupDiagnostics: import("./selected-match-statistics.js").MackolikLookupDiagnostics | null = null;
  let sessionCookie = "";

  function normalizeIdentityLabel(value: unknown): string {
    if (typeof value !== "string") return "";
    return value.normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase("tr-TR").replace(/ı/g, "i")
      .replace(/\b(football club|sociedad anonima deportiva|fc|cf|ud|cd|sad|afc)\b/g, " ")
      .replace(/\bdeportivo alaves\b/g, "alaves")
      .replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
  }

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


  async function fetchStatisticsPage(homeTeam: string, awayTeam: string, matchId: string): Promise<PublicStatisticsResponse> {
    try {
      // This is the public match-statistics page, not a private API. The
      // optional session cookie is obtained from the public results page;
      // no login, token, or access-control bypass is attempted.
      await ensurePublicSession();
      const response = await fetchImpl(buildMackolikStatisticsUrl(homeTeam, awayTeam, matchId), {
        headers: {
          Accept: "text/html,application/xhtml+xml",
          "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8",
          "User-Agent": "Mozilla/5.0 (compatible; Tahminsel/1.0)",
          Referer: MACKOLIK_BASE_URL + "/canli-sonuclar",
          ...(sessionCookie ? { Cookie: sessionCookie } : {}),
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!response.ok) return { publiclyAccessible: false, statistics: [], detail: "http_" + response.status };
      const statistics = parseMackolikStatisticsHtml(await response.text());
      return { publiclyAccessible: statistics.length > 0, statistics, ...(statistics.length ? {} : { detail: "no_statistics_in_page" }) };
    } catch {
      return { publiclyAccessible: false, statistics: [], detail: "network_error" };
    }
  }

  async function ensurePublicSession(): Promise<void> {
    if (sessionCookie) return;
    const response = await fetchImpl(MACKOLIK_BASE_URL + "/canli-sonuclar", {
      headers: {
        Accept: "text/html",
        "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8",
        "User-Agent": "Mozilla/5.0 (compatible; Tahminsel/1.0)",
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) return;
    const headers = response.headers as Headers & { getSetCookie?: () => string[] };
    const cookieHeaders = typeof headers.getSetCookie === "function"
      ? headers.getSetCookie()
      : [headers.get("set-cookie") ?? ""];
    sessionCookie = cookieHeaders
      .map(value => value.split(";")[0].trim())
      .find(value => value.startsWith("laravel_session=")) ?? "";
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
      const parsed = rows.map(parse).filter((item): item is MackolikFixture => item !== null);
      const home = normalizeIdentityLabel(fixture.homeTeam);
      const away = normalizeIdentityLabel(fixture.awayTeam);
      const sameHomeTeamRows = parsed.filter(item => normalizeIdentityLabel(item.homeTeam) === home).length;
      const sameAwayTeamRows = parsed.filter(item => normalizeIdentityLabel(item.awayTeam) === away).length;
      const sameTeamsEitherOrderRows = parsed.filter(item => {
        const candidateHome = normalizeIdentityLabel(item.homeTeam);
        const candidateAway = normalizeIdentityLabel(item.awayTeam);
        return (candidateHome === home && candidateAway === away) ||
          (candidateHome === away && candidateAway === home);
      }).length;
      const contains = (a: string, b: string) => {
        if (!a || !b) return false;
        if (a === b) return true;
        const x = new Set(a.split(" ")), y = new Set(b.split(" "));
        const [small, large] = x.size <= y.size ? [x, y] : [y, x];
        return [...small].every(word => large.has(word));
      };
      // Maçkolik uses longer names ("Çaykur Rizespor"); containment on both teams, identity is
      // then verified strictly (kickoff, competition) by the caller.
      const candidates = parsed.filter(item => contains(normalizeIdentityLabel(item.homeTeam), home) &&
        contains(normalizeIdentityLabel(item.awayTeam), away));
      lastLookupDiagnostics = {
        requestedDate: date,
        feedRows: rows.length,
        parsedRows: parsed.length,
        sameHomeTeamRows,
        sameAwayTeamRows,
        sameTeamsEitherOrderRows,
        exactHomeAwayRows: candidates.length,
      };
      for (const item of candidates) selectedIds.set(item.matchId, { date, fixture: item });
      return candidates;
    },

    async findResultForNesineMatch(fixture: NesineFixture): Promise<MackolikResultLookup> {
      const rows = await rowsForDate(trDate(fixture.kickoff), true);
      const home = normalizeIdentityLabel(fixture.homeTeam);
      const away = normalizeIdentityLabel(fixture.awayTeam);
      const kickoffMs = Date.parse(fixture.kickoff);
      // Maçkolik writes longer names ("Çaykur Rizespor", "Başakşehir FK"), so a team
      // matches when its words are all contained in the other name, and the kickoff
      // time must agree within 10 minutes. Exactly one row may qualify.
      const sameTeam = (a: string, b: string) => {
        if (!a || !b) return false;
        if (a === b) return true;
        const x = new Set(a.split(" ")), y = new Set(b.split(" "));
        const [small, large] = x.size <= y.size ? [x, y] : [y, x];
        return [...small].every(word => large.has(word));
      };
      const matches = rows.filter(row => {
        if (!Array.isArray(row) || parse(row) === null) return false;
        if (!sameTeam(normalizeIdentityLabel(row[2]), home) || !sameTeam(normalizeIdentityLabel(row[4]), away)) return false;
        const rowKickoff = Date.parse(kickoff(row[35], row[16]) ?? "");
        return Number.isFinite(rowKickoff) && Math.abs(rowKickoff - kickoffMs) <= 10 * 60 * 1000;
      });
      if (matches.length !== 1) return { status: "not_found" };
      const score = parseMackolikFinishedScore(matches[0]);
      return score ? { status: "played", score } : { status: "not_finished" };
    },

    getLastLookupDiagnostics() {
      return lastLookupDiagnostics;
    },

    async fetchFixture(matchId: string): Promise<MackolikFixture | null> {
      const selected = selectedIds.get(String(matchId));
      if (!selected) return null;
      const rows = await rowsForDate(selected.date, true);
      const current = rows.map(parse).find(item => item?.matchId === String(matchId)) ?? null;
      return current;
    },

    async fetchStatistics(matchId: string): Promise<PublicStatisticsResponse> {
      const selected = selectedIds.get(String(matchId));
      if (!selected || selected.fixture.matchId !== String(matchId)) {
        return { publiclyAccessible: false, statistics: [] };
      }
      return fetchStatisticsPage(selected.fixture.homeTeam, selected.fixture.awayTeam, matchId);
    },

    fetchPastMatchStatistics(homeTeam: string, awayTeam: string, matchId: string): Promise<PublicStatisticsResponse> {
      return fetchStatisticsPage(homeTeam, awayTeam, String(matchId));
    },
  };
}
