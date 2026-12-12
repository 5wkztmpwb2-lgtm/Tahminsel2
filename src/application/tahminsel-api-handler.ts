import type { HistoricalTeamMatch, HistoricalProfileOptions } from "../domain/analysis/historical-profile.js";
import type { NesineFixture } from "../domain/matches/match-identity.js";
import type { NesineCodeMappingReviewRecord } from "../domain/bets/nesine-code-mapping.js";
import type { MackolikPublicMatchSource } from "../domain/matches/selected-match-statistics.js";
import { createSelectedMatchAnalysisHandler } from "./selected-match-analysis-handler.js";

export interface TahminselApiDependencies {
  /** Must validate the user's authenticated app session. No permissive default is provided. */
  authorize: (request: Request) => boolean | Promise<boolean>;
  /** Load only the provider's real upcoming Nesine fixtures; no demo rows. */
  loadUpcomingFixtures: () => Promise<NesineFixture[]>;
  createMackolikSource: () => MackolikPublicMatchSource;
  loadHistoricalMatches: (fixture: NesineFixture) => Promise<HistoricalTeamMatch[]>;
  /** Read-only, validated archive listing for the Data Pool screen. */
  loadHistoricalArchive?: () => Promise<HistoricalTeamMatch[]>;
  historyOptions?: HistoricalProfileOptions;
  codeMappingReviews?: readonly NesineCodeMappingReviewRecord[];
  now?: () => Date;
}

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Vary": "Authorization, Cookie",
    },
  });
}

function validUpcomingFixture(value: unknown, nowMs: number): value is NesineFixture & { nesineMatchId: string } {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  const kickoff = typeof item.kickoff === "string" ? Date.parse(item.kickoff) : NaN;
  return typeof item.nesineMatchId === "string" && item.nesineMatchId.trim().length > 0 &&
    typeof item.homeTeam === "string" && item.homeTeam.trim().length > 0 &&
    typeof item.awayTeam === "string" && item.awayTeam.trim().length > 0 &&
    item.homeTeam.trim() !== item.awayTeam.trim() &&
    typeof item.competition === "string" && item.competition.trim().length > 0 &&
    Number.isFinite(kickoff) && kickoff >= nowMs && kickoff <= nowMs + 48 * 60 * 60 * 1000;
}

function isSameProviderFixture(
  submitted: unknown,
  providerFixtures: readonly NesineFixture[],
  nowMs: number,
): submitted is NesineFixture & { nesineMatchId: string } {
  if (!validUpcomingFixture(submitted, nowMs)) return false;
  const canonical = providerFixtures.find(item => item.nesineMatchId === submitted.nesineMatchId);
  if (!canonical || !validUpcomingFixture(canonical, nowMs)) return false;
  return submitted.homeTeam === canonical.homeTeam &&
    submitted.awayTeam === canonical.awayTeam &&
    submitted.competition === canonical.competition &&
    Date.parse(submitted.kickoff) === Date.parse(canonical.kickoff);
}

/**
 * Small framework-neutral API router used by the mobile app.
 * The host server must supply real Nesine/history providers and an authenticated
 * session check. No upstream credentials or provider responses are exposed.
 */
export function createTahminselApiHandler(
  dependencies: TahminselApiDependencies,
): (request: Request) => Promise<Response> {
  const selectedAnalysis = createSelectedMatchAnalysisHandler({
    createSource: dependencies.createMackolikSource,
    loadHistoricalMatches: dependencies.loadHistoricalMatches,
    historyOptions: dependencies.historyOptions,
    codeMappingReviews: dependencies.codeMappingReviews,
  });

  return async (request: Request): Promise<Response> => {
    let authorized = false;
    try {
      authorized = await dependencies.authorize(request);
    } catch {
      authorized = false;
    }
    if (!authorized) return json({ error: "unauthorized" }, 401);

    const url = new URL(request.url);
    if (url.pathname === "/api/archive") {
      if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405);
      if (!dependencies.loadHistoricalArchive) return json({ error: "archive_not_configured" }, 503);
      try {
        const rows = await dependencies.loadHistoricalArchive();
        if (!Array.isArray(rows)) return json({ error: "archive_provider_invalid_response" }, 502);
        const params = url.searchParams;
        const query = (params.get("q") ?? "").normalize("NFKD").replace(/[\\u0300-\\u036f]/g, "").toLocaleLowerCase("tr-TR").replace(/ı/g, "i").trim();
        const competition = (params.get("competition") ?? "").trim();
        const requestedLimit = Number(params.get("limit") ?? 50);
        const requestedOffset = Number(params.get("offset") ?? 0);
        if (!Number.isInteger(requestedLimit) || requestedLimit < 1 || requestedLimit > 100 ||
            !Number.isInteger(requestedOffset) || requestedOffset < 0) {
          return json({ error: "invalid_archive_pagination" }, 400);
        }
        const norm = (value: string) => value.normalize("NFKD").replace(/[\\u0300-\\u036f]/g, "").toLocaleLowerCase("tr-TR").replace(/ı/g, "i");
        const filtered = rows.filter(row => (!competition || norm(row.competition) === norm(competition)) &&
          (!query || [row.homeTeam, row.awayTeam, row.competition, row.matchId].some(value => norm(value).includes(query))));
        filtered.sort((a, b) => Date.parse(b.kickoff) - Date.parse(a.kickoff));
        const competitions = [...new Set(rows.map(row => row.competition))].sort((a, b) => a.localeCompare(b, "tr"));
        return json({
          total: filtered.length,
          offset: requestedOffset,
          limit: requestedLimit,
          competitions,
          summary: { matches: rows.length, competitions: competitions.length, firstRecord: rows.length ? rows.reduce((v, row) => Date.parse(row.kickoff) < Date.parse(v) ? row.kickoff : v, rows[0].kickoff) : null, lastRecord: rows.length ? rows.reduce((v, row) => Date.parse(row.kickoff) > Date.parse(v) ? row.kickoff : v, rows[0].kickoff) : null },
          records: filtered.slice(requestedOffset, requestedOffset + requestedLimit),
          availableFields: ["matchId", "competition", "kickoff", "homeTeam", "awayTeam", "homeGoals", "awayGoals", "homeFirstHalfGoals", "awayFirstHalfGoals", "homeXg", "awayXg"],
        }, 200);
      } catch {
        return json({ error: "historical_archive_unavailable" }, 502);
      }
    }
    if (url.pathname === "/api/fixtures") {
      if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405);
      if (url.searchParams.get("windowHours") !== "48") {
        return json({ error: "only_48_hour_fixture_window_supported" }, 400);
      }
      try {
        const now = dependencies.now?.() ?? new Date();
        const rows = await dependencies.loadUpcomingFixtures();
        if (!Array.isArray(rows)) return json({ error: "fixture_provider_invalid_response" }, 502);
        const fixtures = rows.filter(item => validUpcomingFixture(item, now.getTime()))
          .sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff));
        // Raw market rows stay server-side; the mobile fixture list receives only match identity.
        return json({ fixtures: fixtures.map(({ rawMarkets: _rawMarkets, ...fixture }) => fixture) }, 200);
      } catch {
        return json({ error: "nesine_fixtures_unavailable" }, 502);
      }
    }

    if (url.pathname === "/api/matches/analyze-selected") {
      if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
      if (!request.headers.get("content-type")?.toLocaleLowerCase().includes("application/json")) {
        return json({ error: "application_json_required" }, 415);
      }
      let payload: unknown;
      try {
        payload = await request.clone().json();
      } catch {
        return json({ error: "invalid_json" }, 400);
      }
      const submitted = payload && typeof payload === "object"
        ? (payload as Record<string, unknown>).fixture
        : undefined;
      let providerFixtures: NesineFixture[];
      try {
        const now = dependencies.now?.() ?? new Date();
        providerFixtures = await dependencies.loadUpcomingFixtures();
        if (!Array.isArray(providerFixtures) ||
            !isSameProviderFixture(submitted, providerFixtures, now.getTime())) {
          return json({ error: "selected_fixture_not_in_current_nesine_bulletin" }, 409);
        }
      } catch {
        return json({ error: "nesine_fixtures_unavailable" }, 502);
      }
      const canonicalFixture = providerFixtures.find(item =>
        item.nesineMatchId === (submitted as { nesineMatchId?: string } | undefined)?.nesineMatchId);
      if (!canonicalFixture) return json({ error: "selected_fixture_not_in_current_nesine_bulletin" }, 409);
      const headers = new Headers(request.headers);
      headers.delete("content-length");
      const canonicalRequest = new Request(request.url, {
        method: "POST",
        headers,
        body: JSON.stringify({ ...(payload as Record<string, unknown>), fixture: canonicalFixture }),
      });
      return selectedAnalysis(canonicalRequest);
    }

    return json({ error: "not_found" }, 404);
  };
}
