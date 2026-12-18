import type { NesineRawMarketSnapshot } from "../domain/matches/match-identity.js";
import {
  bothHalvesKgLabel, cornerDistribution, firstHalfCornerProbs, overProbability, type PickOdds, type PickTable, type ProbabilityBook, type TeamCounts,
} from "../domain/bot-picks/bot-picks.js";
import {
  BOTH_HALVES_KG_CODE, BOTH_HALVES_KG_ID, FIRST_HALF_CORNER_CODE, HTFT_SCORE_LABELS, MS_BTTS_CODE, MTID_BOTH_HALVES_KG, MTID_CARD_POINTS,
  MTID_FIRST_HALF_CORNER_RANGE, MTID_HTFT_SCORE, MTID_MS_AND_BTTS, MTID_TEAM_OFFSIDES, MTID_TEAM_SHOTS, MTID_TEAM_SHOTS_ON_TARGET,
  htftScoreSelection, marketsOf, parseScoreOdds, parseTeamLines, priceByCode,
} from "./named-market-odds.js";

/**
 * Risk mode. For every row the bot looks at all the Nesine options of that market, scores each one with
 * (model probability x Nesine odds) and takes the best one, instead of always taking the most likely (shortest-priced) option.
 * Options the model gives less than MIN_PROBABILITY are never chosen, and prices below MIN_ODDS are avoided when a better one exists.
 */
export const MIN_PROBABILITY = 0.22;
export const MIN_ODDS = 1.7;

export interface Candidate<T> { value: T; odds: PickOdds; p: number }

export function chooseRisky<T>(candidates: readonly Candidate<T>[], minP = MIN_PROBABILITY): Candidate<T> | null {
  const score = (c: Candidate<T>) => c.p * c.odds.decimalOdds;
  const pools = [
    candidates.filter(c => c.p >= minP && c.odds.decimalOdds >= MIN_ODDS),
    candidates.filter(c => c.p >= minP),
    candidates.filter(c => c.p >= 0.1),
    [...candidates],
  ];
  const pool = pools.find(p => p.length > 0);
  if (!pool) return null;
  return pool.reduce((best, c) => (score(c) > score(best) || (score(c) === score(best) && c.odds.decimalOdds > best.odds.decimalOdds) ? c : best));
}

const sideOf = (h: number, a: number) => (h > a ? "1" : h === a ? "X" : "2");
const parse = (score: string) => score.split("-").map(Number) as [number, number];

function sumP(book: ProbabilityBook, pred: (ht: [number, number], ft: [number, number]) => boolean): number {
  return book.dist.reduce((t, o) => t + (pred(parse(o.ht), parse(o.ft)) ? o.p : 0), 0);
}

const TGA_IDS = ["0-1", "2-3", "4-5", "6-plus"] as const;
const TGA_LABEL = { "0-1": "0-1 Gol", "2-3": "2-3 Gol", "4-5": "4-5 Gol", "6-plus": "6+ Gol" } as const;
const tgaOf = (t: number) => (t <= 1 ? "0-1" : t <= 3 ? "2-3" : t <= 5 ? "4-5" : "6-plus");

/** Team-line market ("Bayern 22+"): best line per side, each side chosen on its own. */
function teamPick(
  raw: readonly NesineRawMarketSnapshot[], mtid: number, marketId: string, prefix: string, mu: { home: number; away: number } | null,
  base: TeamCounts | null, homeTeam: string, awayTeam: string, odds: Record<string, PickOdds>, dispersion: number,
): TeamCounts | null {
  if (!mu || !base) return base;
  const lines = parseTeamLines(raw, mtid, homeTeam, awayTeam);
  if (!lines) return base;
  const out = { ...base };
  const sides = [["Home", "home", mu.home, homeTeam], ["Away", "away", mu.away, awayTeam], ["Total", "total", mu.home + mu.away, "Toplam"]] as const;
  for (const [key, side, mean, name] of sides) {
    const pmf = cornerDistribution(Math.max(mean, 0.5), dispersion);
    const best = chooseRisky(lines[side].map(l => ({ value: l.line, p: overProbability(pmf, l.line - 0.5), odds: { decimalOdds: l.odds, marketId, selectionId: side + "-" + l.line, label: name + " " + l.line + "+", line: l.line } })));
    if (best) { out[side] = best.value; odds[prefix + key] = best.odds; }
  }
  return out;
}

/** Builds the risk-mode table from the safe table: every row with a Nesine market is re-chosen by expected value. */
export function buildRiskTable(safe: PickTable, book: ProbabilityBook | undefined, raw: readonly NesineRawMarketSnapshot[], homeTeam: string, awayTeam: string): PickTable {
  if (!book) return safe;
  const table: PickTable = { ...safe };
  const odds: Record<string, PickOdds> = { ...(safe.odds ?? {}) };
  const hasGoals = book.dist.length > 0;

  if (hasGoals) {
    // One match story: choose the half-time/full-time score pair by expected value (İY/MS skor market), then derive
    // every other goal row from that same pair so the rows can never contradict each other.
    const pairs = HTFT_SCORE_LABELS.flatMap((label, i) => {
      const price = priceByCode(raw, MTID_HTFT_SCORE, i + 1);
      if (!price) return [];
      const inside = book.dist.filter(o => htftScoreSelection(o.ht + "/" + o.ft) === label).sort((x, y) => y.p - x.p);
      const best = inside[0];
      if (!best) return [];
      return [{ value: best, p: inside.reduce((t, o) => t + o.p, 0), odds: { decimalOdds: price, marketId: "half-time-full-time-score", selectionId: label, label: "İY/MS skor " + label.replace("/", " / ").replaceAll("-", ":") } }];
    });
    const story = chooseRisky(pairs, 0.04);
    if (story) {
      const { ht, ft } = story.value;
      const [hh, ha] = parse(ht), [fh, fa] = parse(ft);
      const msSide = sideOf(fh, fa), htSide = sideOf(hh, ha), kg = fh > 0 && fa > 0;
      const put = (key: string, price: number | undefined, marketId: string, selectionId: string, label: string) => {
        if (price) odds[key] = { decimalOdds: price, marketId, selectionId, label }; else delete odds[key];
      };
      table.htftScore = ht + "/" + ft; odds.htftScore = story.odds;
      table.ms = msSide;
      put("ms", priceByCode(raw, 1, ["1", "X", "2"].indexOf(msSide) + 1), "match-result", msSide, "MS " + msSide);
      table.msKg = msSide + " ve " + (kg ? "Var" : "Yok");
      put("msKg", priceByCode(raw, MTID_MS_AND_BTTS, MS_BTTS_CODE[table.msKg]!), "match-result-and-btts", msSide + "-" + (kg ? "yes" : "no"), "MS " + msSide + " & KG " + (kg ? "Var" : "Yok"));
      table.htft = htSide + "/" + msSide;
      put("htft", priceByCode(raw, 5, ["1-1", "1-X", "1-2", "X-1", "X-X", "X-2", "2-1", "2-X", "2-2"].indexOf(htSide + "-" + msSide) + 1), "half-time-full-time", htSide + "-" + msSide, "İY/MS " + htSide + "/" + msSide);
      const range = tgaOf(fh + fa);
      table.tga = TGA_LABEL[range];
      put("tga", priceByCode(raw, 43, TGA_IDS.indexOf(range) + 1), "total-goals-range", range, TGA_LABEL[range]);
      table.score = ft;
      put("score", parseScoreOdds(raw).get(ft), "correct-score", ft, "Skor " + ft);
      table.bothHalvesKg = bothHalvesKgLabel(ht, ft);
      put("bothHalvesKg", priceByCode(raw, MTID_BOTH_HALVES_KG, BOTH_HALVES_KG_CODE[table.bothHalvesKg]!), "both-halves-btts", BOTH_HALVES_KG_ID[table.bothHalvesKg]!, "1.Y/2.Y KG " + table.bothHalvesKg);
    }
  }

  if (book.cornerMu !== null) {
    const pmf = cornerDistribution(Math.max(book.cornerMu, 0.5), 1.35);
    const cands = marketsOf(raw, 216).flatMap(m => {
      const line = Number(m.sourceOverUnderValue);
      if (!Number.isFinite(line)) return [];
      return ([[1, "Alt", "under"], [2, "Üst", "over"]] as const).flatMap(([code, word, id]) => {
        const hit = m.outcomes.find(o => Number(o.selectionCode) === code && o.available && o.decimalOdds);
        return hit?.decimalOdds ? [{ value: line.toFixed(1) + " " + word, p: id === "over" ? overProbability(pmf, line) : 1 - overProbability(pmf, line), odds: { decimalOdds: hit.decimalOdds, marketId: "total-corners-over-under", selectionId: id, line, label: "Korner " + line.toFixed(1) + " " + word } }] : [];
      });
    });
    const pick = chooseRisky(cands);
    if (pick) { table.corners = pick.value; odds.corners = pick.odds; }

    const probs = firstHalfCornerProbs(book.cornerMu);
    const fh = chooseRisky((Object.keys(FIRST_HALF_CORNER_CODE) as Array<keyof typeof probs>).flatMap(range => {
      const price = priceByCode(raw, MTID_FIRST_HALF_CORNER_RANGE, FIRST_HALF_CORNER_CODE[range]!);
      return price ? [{ value: range, p: probs[range], odds: { decimalOdds: price, marketId: "first-half-corner-range", selectionId: range, label: "1. yarı korner " + range } }] : [];
    }));
    if (fh) { table.firstHalfCorners = fh.value; odds.firstHalfCorners = fh.odds; }
  }

  if (book.cardMu !== null) {
    const pmf = cornerDistribution(Math.max(book.cardMu, 0.5), 1.2);
    const cands = marketsOf(raw, MTID_CARD_POINTS).flatMap(m => {
      const line = Number(m.sourceOverUnderValue);
      if (!Number.isFinite(line)) return [];
      return ([[1, "Alt", "under"], [2, "Üst", "over"]] as const).flatMap(([code, word, id]) => {
        const hit = m.outcomes.find(o => Number(o.selectionCode) === code && o.available && o.decimalOdds);
        return hit?.decimalOdds ? [{ value: "Toplam " + line.toFixed(1) + " " + word, p: id === "over" ? overProbability(pmf, line) : 1 - overProbability(pmf, line), odds: { decimalOdds: hit.decimalOdds, marketId: "card-points-over-under", selectionId: id, line, label: "Kart puanı " + line.toFixed(1) + " " + word } }] : [];
      });
    });
    const pick = chooseRisky(cands);
    if (pick) { table.cards = pick.value; odds.cards = pick.odds; }
  }

  table.shots = teamPick(raw, MTID_TEAM_SHOTS, "team-shots", "shots", book.team.shots, safe.shots, homeTeam, awayTeam, odds, 1.5);
  table.shotsOnTarget = teamPick(raw, MTID_TEAM_SHOTS_ON_TARGET, "team-shots-on-target", "sot", book.team.shotsOnTarget, safe.shotsOnTarget, homeTeam, awayTeam, odds, 1.5);
  table.offsides = teamPick(raw, MTID_TEAM_OFFSIDES, "team-offsides", "off", book.team.offsides, safe.offsides, homeTeam, awayTeam, odds, 1.5);
  return { ...table, odds };
}
