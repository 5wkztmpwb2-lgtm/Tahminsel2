import type { HistoricalTeamMatch, HistoricalProfileOptions } from "../domain/analysis/historical-profile.js";
import type { NesineFixture } from "../domain/matches/match-identity.js";
import type { NesineCodeMappingReviewRecord } from "../domain/bets/nesine-code-mapping.js";
import type { MackolikPublicMatchSource } from "../domain/matches/selected-match-statistics.js";
import { runAnalysisForClickedNesineMatch } from "./selected-match-analysis.js";
import { attachNesineOdds } from "./pick-odds.js";
import { buildRiskTable, coherentFirstHalf } from "./risk-picks.js";
import { attachNamedOdds, priceByCode, MTID_BOTH_HALVES_KG, BOTH_HALVES_KG_CODE, MTID_FIRST_HALF_CORNER_RANGE, FIRST_HALF_CORNER_CODE } from "./named-market-odds.js";
import { buildBotPicks, bothHalvesKgLabel, firstHalfCornerProbs, type CornerProfile, type OddsHint } from "../domain/bot-picks/bot-picks.js";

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
  const recent = new Map<string, { at: number; body: unknown }>();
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

    const cacheKey = JSON.stringify(fixture);
    const cached = recent.get(cacheKey);
    if (cached && Date.now() - cached.at < 5 * 60_000) return json(cached.body, 200);
    try {
      const startedAt = Date.now();
      const withDeadline = <T,>(work: Promise<T>, ms: number, fallback: T): Promise<T> => new Promise<T>(resolve => {
        const timer = setTimeout(() => resolve(fallback), ms);
        work.then(value => { clearTimeout(timer); resolve(value); }, () => { clearTimeout(timer); resolve(fallback); });
      });
      type CornerResult = { profile: CornerProfile | null; diagnostics: string; cards?: CornerProfile | null; shots?: CornerProfile | null; shotsOnTarget?: CornerProfile | null; offsides?: CornerProfile | null };
      // History (Maçkolik feed) and team statistics (football-data / API-Football) do not depend on each other: load them together,
      // each with its own deadline, so one slow source can never hold the whole analysis (Render cuts requests after ~100 s).
      let statsMs = 0;
      const statsPromise: Promise<CornerResult> = dependencies.loadCornerProfile
        ? withDeadline(dependencies.loadCornerProfile(fixture, []).then(value => { statsMs = Date.now() - startedAt; return value; }), 25_000, { profile: null, diagnostics: "zaman_asimi" })
        : Promise.resolve({ profile: null, diagnostics: "yuklenmedi" });
      let historyMs = 0;
      const historicalMatches = await withDeadline(dependencies.loadHistoricalMatches(fixture).then(value => { historyMs = Date.now() - startedAt; return value; }), 20_000, [] as HistoricalTeamMatch[]);
      const source = dependencies.createSource();
      const result = await runAnalysisForClickedNesineMatch(
        fixture,
        source,
        historicalMatches,
        dependencies.historyOptions,
        dependencies.codeMappingReviews ?? [],
      );
      const cornerResult: CornerResult = await statsPromise;
      const seconds = (ms: number) => (ms ? (ms / 1000).toFixed(1) : "yok") + "s";
      const timing = ` süre: geçmiş=${seconds(historyMs)} istatistik=${seconds(statsMs)} toplam=${((Date.now() - startedAt) / 1000).toFixed(1)}s`;
      console.log("analyze", fixture.homeTeam, "-", fixture.awayTeam, timing);
      cornerResult.diagnostics = (cornerResult.diagnostics ?? "") + timing;
      const hint: OddsHint = { totalGoalsRange: {}, halfTimeFullTime: {} };
      for (const item of result.marketPipeline.normalization.accepted) {
        const q = item.quote;
        if (!(item.decimalOdds > 1)) continue;
        if (q.marketId === "total-goals-range") (hint.totalGoalsRange as Record<string, number>)[q.selectionId] = item.decimalOdds;
        if (q.marketId === "half-time-full-time") (hint.halfTimeFullTime as Record<string, number>)[q.selectionId] = item.decimalOdds;
      }
      const built = buildBotPicks(result.expertBots.goalProbabilities as never, cornerResult.profile, hint, { cards: cornerResult.cards ?? null, shots: cornerResult.shots ?? null, shotsOnTarget: cornerResult.shotsOnTarget ?? null, offsides: cornerResult.offsides ?? null });
      const { book, ...visible } = built;
      const quotes = result.marketPipeline.normalization.accepted.map(item => ({ ...item.quote, decimalOdds: item.decimalOdds }));
      const rawMarkets = fixture.rawMarkets ?? [];
      const table = attachNamedOdds(coherentFirstHalf(attachNesineOdds(built.table, quotes), book?.cornerMu ?? null), rawMarkets, fixture.homeTeam, fixture.awayTeam);
      // Model chances of two markets the bot almost never picks outright, so they can be ranked across matches.
      const bothHalvesP = book ? book.dist.reduce((sum, o) => sum + (bothHalvesKgLabel(o.ht, o.ft) === "Evet/Evet" ? o.p : 0), 0) : null;
      const cornerSeven = book?.cornerMu ? firstHalfCornerProbs(book.cornerMu)["7+"] : null;
      const chances = {
        bothHalvesYes: bothHalvesP === null ? null : { probability: bothHalvesP, odds: priceByCode(rawMarkets, MTID_BOTH_HALVES_KG, BOTH_HALVES_KG_CODE["Evet/Evet"]!) ?? null },
        firstHalfCorner7: cornerSeven === null ? null : { probability: cornerSeven, odds: priceByCode(rawMarkets, MTID_FIRST_HALF_CORNER_RANGE, FIRST_HALF_CORNER_CODE["7+"]!) ?? null },
      };
      const botPicks = { ...visible, chances, table, riskTable: buildRiskTable(table, book, rawMarkets, fixture.homeTeam, fixture.awayTeam), cornerDiagnostics: cornerResult.diagnostics,
        historyCounts: {
          home: historicalMatches.filter(m => m.homeTeam === fixture.homeTeam || m.awayTeam === fixture.homeTeam).length,
          away: historicalMatches.filter(m => m.homeTeam === fixture.awayTeam || m.awayTeam === fixture.awayTeam).length,
        } };
      const body = { ...result, botPicks };
      if (historicalMatches.length > 0 || cornerResult.profile) { recent.set(cacheKey, { at: Date.now(), body }); if (recent.size > 30) recent.delete(recent.keys().next().value as string); }
      return json(body, 200);
    } catch {
      // Keep provider internals, cookies, and upstream response bodies private.
      return json({ error: "selected_match_analysis_unavailable" }, 502);
    }
  };
}
