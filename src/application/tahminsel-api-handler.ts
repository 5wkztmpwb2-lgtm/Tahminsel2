import type { SelectedMatchAnalysisHandlerDependencies } from "./selected-match-analysis-handler.js";
import type { HistoricalTeamMatch, HistoricalProfileOptions } from "../domain/analysis/historical-profile.js";
import type { NesineFixture } from "../domain/matches/match-identity.js";
import type { NesineCodeMappingReviewRecord } from "../domain/bets/nesine-code-mapping.js";
import type { MackolikPublicMatchSource } from "../domain/matches/selected-match-statistics.js";
import type { MackolikResultLookup } from "../domain/matches/mackolik-public-source.js";
import { MTID_BOTH_HALVES_KG, BOTH_HALVES_KG_CODE, priceByCode } from "./named-market-odds.js";
import { createSelectedMatchAnalysisHandler } from "./selected-match-analysis-handler.js";

export interface TahminselApiDependencies {
  /** Must validate the user's authenticated app session. No permissive default is provided. */
  authorize: (request: Request) => boolean | Promise<boolean>;
  /** Load only the provider's real upcoming Nesine fixtures; no demo rows. */
  loadUpcomingFixtures: () => Promise<NesineFixture[]>;
  createMackolikSource: () => MackolikPublicMatchSource & {
    findResultForNesineMatch?: (fixture: NesineFixture) => Promise<MackolikResultLookup>;
  };
  loadHistoricalMatches: (fixture: NesineFixture) => Promise<HistoricalTeamMatch[]>;
  historyOptions?: HistoricalProfileOptions;
  loadCornerProfile?: SelectedMatchAnalysisHandlerDependencies["loadCornerProfile"];
  codeMappingReviews?: readonly NesineCodeMappingReviewRecord[];
  /** Finished-match statistics (corners, cards, shots) used to settle coupon legs; optional. */
  findMatchStats?: (homeTeam: string, awayTeam: string, kickoffMs: number, wantOffsides?: boolean) => Promise<object | null>;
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
    loadCornerProfile: dependencies.loadCornerProfile,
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
        return json({
          fixtures: fixtures.map(({ rawMarkets, ...fixture }) => {
            // Which matches carry Nesine's "1.Y / 2.Y Karşılıklı Gol" market, and the Evet/Evet price.
            const yes = Array.isArray(rawMarkets) ? priceByCode(rawMarkets, MTID_BOTH_HALVES_KG, BOTH_HALVES_KG_CODE["Evet/Evet"]!) : undefined;
            return yes ? { ...fixture, bothHalvesYesOdds: yes } : fixture;
          }),
        }, 200);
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

    if (url.pathname === "/api/matches/results") {
      if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
      let payload: unknown;
      try {
        payload = await request.json();
      } catch {
        return json({ error: "invalid_json" }, 400);
      }
      const list = payload && typeof payload === "object" ? (payload as Record<string, unknown>).fixtures : undefined;
      if (!Array.isArray(list) || list.length === 0 || list.length > 20) {
        return json({ error: "between_1_and_20_fixtures_required" }, 400);
      }
      const nowMs = (dependencies.now?.() ?? new Date()).getTime();
      const source = dependencies.createMackolikSource();
      if (typeof source.findResultForNesineMatch !== "function") return json({ error: "results_unavailable" }, 501);
      const results: Array<Record<string, unknown>> = [];
      const seen = new Set<string>();
      for (const item of list) {
        const f = item as Record<string, unknown> | null;
        const kickoffMs = f && typeof f.kickoff === "string" ? Date.parse(f.kickoff) : NaN;
        if (!f || typeof f.nesineMatchId !== "string" || !f.nesineMatchId.trim() ||
            typeof f.homeTeam !== "string" || !f.homeTeam.trim() ||
            typeof f.awayTeam !== "string" || !f.awayTeam.trim() ||
            typeof f.competition !== "string" || !Number.isFinite(kickoffMs) || seen.has(f.nesineMatchId)) {
          return json({ error: "invalid_fixture" }, 400);
        }
        seen.add(f.nesineMatchId);
        if (kickoffMs > nowMs) { results.push({ nesineMatchId: f.nesineMatchId, status: "not_finished" }); continue; }
        try {
          const found = await source.findResultForNesineMatch({
            nesineMatchId: f.nesineMatchId, homeTeam: f.homeTeam, awayTeam: f.awayTeam,
            competition: f.competition, kickoff: f.kickoff as string,
          } as NesineFixture);
          let stats: object | null = null;
          if (dependencies.findMatchStats && (found as { status?: string }).status === "played") {
            try { stats = await dependencies.findMatchStats(f.homeTeam, f.awayTeam, kickoffMs, f.wantOffsides === true); } catch { stats = null; }
          }
          results.push({ nesineMatchId: f.nesineMatchId, ...found, ...(stats ? { stats } : {}) });
        } catch {
          results.push({ nesineMatchId: f.nesineMatchId, status: "unavailable" });
        }
      }
      return json({ results }, 200);
    }

    return json({ error: "not_found" }, 404);
  };
}
