import type { HistoricalTeamMatch, HistoricalProfileOptions } from "../domain/analysis/historical-profile.js";
import type { NesineFixture } from "../domain/matches/match-identity.js";
import type { NesineCodeMappingReviewRecord } from "../domain/bets/nesine-code-mapping.js";
import type { MackolikPublicMatchSource } from "../domain/matches/selected-match-statistics.js";
import { runAnalysisForClickedNesineMatch } from "./selected-match-analysis.js";
import { attachNesineOdds } from "./pick-odds.js";
import { attachNamedOdds } from "./named-market-odds.js";
import { buildBotPicks, type CornerProfile, type OddsHint } from "../domain/bot-picks/bot-picks.js";

export interface SelectedMatchAnalysisHandlerDependencies {
  /** Create a request-scoped source; do not share its selection cache across requests. */
  createSource: () => MackolikPublicMatchSource;
  /** Load trusted historical records server-side; never accept them from the client. */
  loadHistoricalMatches: (fixture: NesineFixture) => Promise<HistoricalTeamMatch[]>;
  historyOptions?: HistoricalProfileOptions;
  /** Optional corner averages from the teams' recent matches; failures only remove the corner pick. */
  loadCornerProfile?: (fixture: NesineFixture, matches: HistoricalTeamMatch[]) => Promise<{ profile: CornerProfile | null; diagnostics: string; cards?: CornerProfile | null; shots?: CornerProfile | null; shotsOnTarget?: CornerProfile | null; offsides?: CornerProfile | null }>;
  codeMappingReviews?: readonly NesineCodeMappingReviewRecord[];
}

function isNesineFixture(value: unknown): value is NesineFixture {
  if (!value || typeof value !== "object") return false;
  const fixture = value as Record<string, unknown>;
  return typeof fixture.homeTeam === "string" && fixture.homeTeam.trim().length > 0 &&
    typeof fixture.awayTeam === "string" && fixture.awayTeam.trim().length > 0 &&
    fixture.homeTeam.trim() !== fixture.awayTeam.trim() &&
    typeof fixture.competition === "string" && fixture.competition.trim().length > 0 &&
    typeof fixture.kickoff === "string" && Number.isFinite(Date.parse(fixture.kickoff)) &&
    (fixture.nesineMatchId === undefined ||
      (typeof fixture.nesineMatchId === "string" && fixture.nesineMatchId.trim().length > 0));
}

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

/**
 * Framework-neutral POST handler for the selected-match analysis endpoint.
 * Mount it at the app server's authenticated route (for example, POST
 * /api/matches/analyze-selected). Only the explicitly submitted Nesine
 * fixture is looked up; historical data is loaded by trusted server code.
 */
export function createSelectedMatchAnalysisHandler(
  dependencies: SelectedMatchAnalysisHandlerDependencies,
): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    if (request.method !== "POST") {
      return json({ error: "method_not_allowed" }, 405);
    }
    if (!request.headers.get("content-type")?.toLocaleLowerCase().includes("application/json")) {
      return json({ error: "application_json_required" }, 415);
    }

    let payload: unknown;
    try {
      payload = await request.json();
    } catch {
      return json({ error: "invalid_json" }, 400);
    }

    const fixture = payload && typeof payload === "object"
      ? (payload as Record<string, unknown>).fixture
      : undefined;
    if (!isNesineFixture(fixture)) {
      return json({ error: "invalid_nesine_fixture" }, 400);
    }

    try {
      const [source, historicalMatches] = [
        dependencies.createSource(),
        await dependencies.loadHistoricalMatches(fixture),
      ];
      const result = await runAnalysisForClickedNesineMatch(
        fixture,
        source,
        historicalMatches,
        dependencies.historyOptions,
        dependencies.codeMappingReviews ?? [],
      );
      const cornerResult: { profile: CornerProfile | null; diagnostics: string; cards?: CornerProfile | null; shots?: CornerProfile | null; shotsOnTarget?: CornerProfile | null; offsides?: CornerProfile | null } = dependencies.loadCornerProfile
        ? await dependencies.loadCornerProfile(fixture, historicalMatches).catch(() => ({ profile: null, diagnostics: "istisna" }))
        : { profile: null, diagnostics: "yuklenmedi" };
      const hint: OddsHint = { totalGoalsRange: {}, halfTimeFullTime: {} };
      for (const item of result.marketPipeline.normalization.accepted) {
        const q = item.quote;
        if (!(item.decimalOdds > 1)) continue;
        if (q.marketId === "total-goals-range") (hint.totalGoalsRange as Record<string, number>)[q.selectionId] = item.decimalOdds;
        if (q.marketId === "half-time-full-time") (hint.halfTimeFullTime as Record<string, number>)[q.selectionId] = item.decimalOdds;
      }
      const built = buildBotPicks(result.expertBots.goalProbabilities as never, cornerResult.profile, hint, { cards: cornerResult.cards ?? null, shots: cornerResult.shots ?? null, shotsOnTarget: cornerResult.shotsOnTarget ?? null, offsides: cornerResult.offsides ?? null });
      const botPicks = { ...built, table: attachNamedOdds(attachNesineOdds(built.table, result.marketPipeline.normalization.accepted.map(item => ({ ...item.quote, decimalOdds: item.decimalOdds }))), fixture.rawMarkets ?? [], fixture.homeTeam, fixture.awayTeam), cornerDiagnostics: cornerResult.diagnostics,
        historyCounts: {
          home: historicalMatches.filter(m => m.homeTeam === fixture.homeTeam || m.awayTeam === fixture.homeTeam).length,
          away: historicalMatches.filter(m => m.homeTeam === fixture.awayTeam || m.awayTeam === fixture.awayTeam).length,
        } };
      return json({ ...result, botPicks }, 200);
    } catch {
      // Keep provider internals, cookies, and upstream response bodies private.
      return json({ error: "selected_match_analysis_unavailable" }, 502);
    }
  };
}
