import type { NesineRawMarketSnapshot } from "../domain/matches/match-identity.js";
import type { PickOdds, PickTable, TeamCounts } from "../domain/bot-picks/bot-picks.js";

/** Newer Nesine markets keep their meaning in the outcome text ("Bayern Münih 22+", "2:0"), not in a code dictionary. */
const MTID_EXACT_SCORE = 777; // "Maç Skoru" (full time), outcome text "2:0"
const MTID_CARD_POINTS = 301; // "Kart Puanı Alt/Üst": line in SOV, 1=Alt 2=Üst
const MTID_TEAM_SHOTS = 805; // "Takım Şut"
const MTID_TEAM_SHOTS_ON_TARGET = 806; // "Takım İsabetli Şut"
const MTID_TEAM_OFFSIDES = 808; // "Takım Ofsayt"
// Older markets whose outcomes carry only a code. Order verified against the Nesine app (Bayern - Werder, 2026-12-18).
const MTID_MS_AND_BTTS = 414; // "Maç Sonucu ve Karşılıklı Gol": 1=MS1&Var 2=MS1&Yok 3=MSX&Var 4=MSX&Yok 5=MS2&Var 6=MS2&Yok
const MTID_FIRST_HALF_CORNER_RANGE = 340; // "1. Yarı Korner Aralığı": 1=0-4 2=5-6 3=7+
// "İlk Yarı / Maç Skoru" (46 outcomes, codes only). The code order is the order the Nesine app shows: one group per half-time
// score; inside a group the full-time scores with the same or more goals per side and at most 3 goals in total, in
// lexicographic order, then "4+" (= 4 or more goals in total at full time). That rule reproduces the sizes of the first five
// groups seen in the app (11, 7, 7, 4, 4) and their prices; the sums of the prices also reproduce the full-time score prices.
// The last groups (0-2, 2-1, 1-2, 3-0, 0-3, "diğer") are not bound until their order is confirmed.
const MTID_HTFT_SCORE = 571;
const HTFT_GROUPS = ["0-0", "1-0", "0-1", "2-0", "1-1"] as const;
function htftScoreOutcomes(ht: string): string[] {
  const [h, a] = ht.split("-").map(Number) as [number, number];
  const list: string[] = [];
  for (let home = h; home <= 3; home += 1) for (let away = a; away <= 3; away += 1) if (home + away <= 3) list.push(home + "-" + away);
  return [...list, "4+"];
}
/** Outcome code of an İY/MS skor pick such as "1-0/3-1" (maps to "4+" when the exact score is not offered), or null. */
export function htftScoreCode(pick: string): { code: number; selection: string } | null {
  const m = /^(\d+)-(\d+)\/(\d+)-(\d+)$/.exec(pick);
  if (!m) return null;
  const ht = m[1] + "-" + m[2], ft = m[3] + "-" + m[4];
  let code = 1;
  for (const group of HTFT_GROUPS) {
    const outcomes = htftScoreOutcomes(group);
    if (group === ht) {
      const exact = outcomes.indexOf(ft);
      if (exact >= 0 && ft !== "4+") return { code: code + exact, selection: ht + "/" + ft };
      if (Number(m[3]) + Number(m[4]) >= 4 && Number(m[3]) >= Number(m[1]) && Number(m[4]) >= Number(m[2])) return { code: code + outcomes.length - 1, selection: ht + "/4+" };
      return null;
    }
    code += outcomes.length;
  }
  return null;
}
const MS_BTTS_CODE: Record<string, number> = { "1 ve Var": 1, "1 ve Yok": 2, "X ve Var": 3, "X ve Yok": 4, "2 ve Var": 5, "2 ve Yok": 6 };
const FIRST_HALF_CORNER_CODE: Record<string, number> = { "0-4": 1, "5-6": 2, "7+": 3 };

interface Line { line: number; odds: number }
interface TeamLines { home: Line[]; away: Line[]; total: Line[] }

const fold = (text: string) => text.toLocaleLowerCase("tr-TR").replace(/\s+/g, " ").trim();
const marketsOf = (raw: readonly NesineRawMarketSnapshot[], mtid: number) =>
  raw.filter(m => Number(m.marketTypeId) === mtid);

export function parseTeamLines(raw: readonly NesineRawMarketSnapshot[], mtid: number, homeTeam: string, awayTeam: string): TeamLines | null {
  const result: TeamLines = { home: [], away: [], total: [] };
  const home = fold(homeTeam), away = fold(awayTeam);
  for (const market of marketsOf(raw, mtid)) {
    for (const outcome of market.outcomes) {
      if (!outcome.label || !outcome.available || !outcome.decimalOdds) continue;
      const match = /^(.*\S)\s+(\d+)\+$/.exec(outcome.label);
      if (!match) continue;
      const who = fold(match[1]!);
      const entry = { line: Number(match[2]), odds: outcome.decimalOdds };
      if (who === "toplam") result.total.push(entry);
      else if (who === home) result.home.push(entry);
      else if (who === away) result.away.push(entry);
    }
    if (result.home.length + result.away.length + result.total.length > 0) break;
  }
  return result.home.length + result.away.length + result.total.length > 0 ? result : null;
}

export function parseScoreOdds(raw: readonly NesineRawMarketSnapshot[]): Map<string, number> {
  const scores = new Map<string, number>();
  for (const mtid of [MTID_EXACT_SCORE]) {
    for (const market of marketsOf(raw, mtid)) {
      for (const outcome of market.outcomes) {
        const match = outcome.label ? /^(\d{1,2}):(\d{1,2})$/.exec(outcome.label) : null;
        if (match && outcome.available && outcome.decimalOdds && !scores.has(match[1] + "-" + match[2])) scores.set(match[1] + "-" + match[2], outcome.decimalOdds);
      }
    }
  }
  return scores;
}

const priceByCode = (raw: readonly NesineRawMarketSnapshot[], mtid: number, code: number): number | undefined => {
  for (const market of marketsOf(raw, mtid)) {
    const hit = market.outcomes.find(o => Number(o.selectionCode) === code && o.available && o.decimalOdds);
    if (hit?.decimalOdds) return hit.decimalOdds;
  }
  return undefined;
};

const nearest = (lines: readonly Line[], target: number): Line | undefined =>
  lines.reduce<Line | undefined>((best, l) => (!best || Math.abs(l.line - target) < Math.abs(best.line - target) ? l : best), undefined);

/** Adds Nesine prices for the exact score, team shots and team shots on target to the table. */
export function attachNamedOdds(table: PickTable, raw: readonly NesineRawMarketSnapshot[], homeTeam: string, awayTeam: string): PickTable {
  const odds: Record<string, PickOdds> = { ...(table.odds ?? {}) };

  if (table.score) {
    const price = parseScoreOdds(raw).get(table.score);
    if (price) odds.score = { decimalOdds: price, marketId: "correct-score", selectionId: table.score, label: "Skor " + table.score };
  }

  if (table.msKg && MS_BTTS_CODE[table.msKg] !== undefined) {
    const price = priceByCode(raw, MTID_MS_AND_BTTS, MS_BTTS_CODE[table.msKg]!);
    const [side, btts] = table.msKg.split(" ve ") as [string, string];
    if (price) odds.msKg = { decimalOdds: price, marketId: "match-result-and-btts", selectionId: side + "-" + (btts === "Var" ? "yes" : "no"), label: "MS " + side + " & KG " + btts };
  }
  let cards = table.cards;
  const cardPick = table.cards ? /^Toplam (\d+(?:\.\d)?) (Üst|Alt)$/.exec(table.cards) : null;
  if (cardPick) {
    const wanted = Number(cardPick[1]);
    const offered = marketsOf(raw, MTID_CARD_POINTS).flatMap(m => (Number.isFinite(Number(m.sourceOverUnderValue)) ? [{ line: Number(m.sourceOverUnderValue), market: m }] : []));
    const best = offered.reduce<typeof offered[number] | undefined>((b, o) => (!b || Math.abs(o.line - wanted) < Math.abs(b.line - wanted) ? o : b), undefined);
    const over = cardPick[2] === "Üst";
    const hit = best?.market.outcomes.find(o => Number(o.selectionCode) === (over ? 2 : 1) && o.available && o.decimalOdds);
    if (best && hit?.decimalOdds) {
      cards = "Toplam " + best.line.toFixed(1) + " " + cardPick[2];
      odds.cards = { decimalOdds: hit.decimalOdds, marketId: "card-points-over-under", selectionId: over ? "over" : "under", label: "Kart puanı " + best.line.toFixed(1) + " " + cardPick[2], line: best.line };
    }
  }
  const htft = table.htftScore ? htftScoreCode(table.htftScore) : null;
  if (htft) {
    const price = priceByCode(raw, MTID_HTFT_SCORE, htft.code);
    if (price) odds.htftScore = { decimalOdds: price, marketId: "half-time-full-time-score", selectionId: htft.selection, label: "İY/MS skor " + htft.selection.replace("/4+", " / 4+ gol (toplam)") };
  }
  if (table.firstHalfCorners && FIRST_HALF_CORNER_CODE[table.firstHalfCorners] !== undefined) {
    const price = priceByCode(raw, MTID_FIRST_HALF_CORNER_RANGE, FIRST_HALF_CORNER_CODE[table.firstHalfCorners]!);
    if (price) odds.firstHalfCorners = { decimalOdds: price, marketId: "first-half-corner-range", selectionId: table.firstHalfCorners, label: "1. yarı korner " + table.firstHalfCorners };
  }

  const team = (prefix: string, marketId: string, mtid: number, counts: TeamCounts | null) => {
    if (!counts) return;
    const lines = parseTeamLines(raw, mtid, homeTeam, awayTeam);
    if (!lines) return;
    const set = (key: string, name: string, side: "home" | "away" | "total", target: number) => {
      const hit = nearest(lines[side], target);
      if (hit) odds[prefix + key] = { decimalOdds: hit.odds, marketId, selectionId: side + "-" + hit.line, label: name + " " + hit.line + "+", line: hit.line };
    };
    set("Home", homeTeam, "home", counts.home);
    set("Away", awayTeam, "away", counts.away);
    set("Total", "Toplam", "total", counts.total);
  };
  team("shots", "team-shots", MTID_TEAM_SHOTS, table.shots);
  team("sot", "team-shots-on-target", MTID_TEAM_SHOTS_ON_TARGET, table.shotsOnTarget);
  team("off", "team-offsides", MTID_TEAM_OFFSIDES, table.offsides);
  return { ...table, cards, odds };
}
