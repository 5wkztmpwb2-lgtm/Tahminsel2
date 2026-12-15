// One-shot diagnostic that prints the REAL shape of the two public sources the app
// depends on, so the adapters can be verified (and extended) against live data
// instead of guessed. Read-only, a handful of requests, nothing is stored.
//
//   A) Nesine pre-match bulletin: structure, league names, market types, sample odds.
//   B) Mackolik: day-feed rows plus the statistics page of up to 3 matches, and the
//      links on that page that could lead to team form / recent matches.
//
// Usage: node scripts/probe-live-sources.mjs [DD/MM/YYYY]   (default: yesterday, Istanbul)

const NESINE_URL = "https://cdnbulten.nesine.com/api/bulten/getprebultenfull";
const MACKOLIK_BASE = "https://www.mackolik.com";
const FEED_URL = "https://vd.mackolik.com/livedata";
const UA = "Mozilla/5.0 (compatible; Tahminsel/1.0)";

const short = (value, max = 110) => {
  const text = JSON.stringify(value) ?? "undefined";
  return text.length > max ? text.slice(0, max) + "…" : text;
};
const section = title => console.log("\n==== " + title + " ====");

function istanbulYesterday() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Istanbul", day: "2-digit", month: "2-digit", year: "numeric",
  }).formatToParts(new Date(Date.now() - 24 * 3_600_000));
  const get = type => parts.find(part => part.type === type)?.value ?? "";
  return get("day") + "/" + get("month") + "/" + get("year");
}

async function probeNesine() {
  section("A. NESINE BULLETIN");
  const response = await fetch(NESINE_URL, {
    headers: {
      Accept: "application/json", "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8",
      Referer: "https://www.nesine.com/iddaa", "User-Agent": UA,
    },
    signal: AbortSignal.timeout(20000),
  });
  console.log("NESINE_HTTP", response.status, response.headers.get("content-type"));
  if (!response.ok) return;
  const payload = await response.json();
  console.log("NESINE_TOP_KEYS", Object.keys(payload).join(","));
  const sg = payload.sg ?? {};
  console.log("NESINE_SG_KEYS", Object.keys(sg).join(","));
  const events = Array.isArray(sg.EA) ? sg.EA : [];
  const leagues = Array.isArray(sg.LA) ? sg.LA : [];
  console.log("NESINE_EVENT_COUNT", events.length, "LEAGUE_COUNT", leagues.length);

  const leagueName = new Map(leagues.map(league => [String(league.LID), league.N]));
  console.log("NESINE_LEAGUE_SAMPLE", short(leagues.slice(0, 3), 300));
  const eventKeys = new Set();
  const byLeague = new Map();
  const byType = new Map();
  for (const event of events) {
    Object.keys(event).forEach(key => eventKeys.add(key));
    const name = leagueName.get(String(event.LID)) ?? "(league " + event.LID + ")";
    byLeague.set(name, (byLeague.get(name) ?? 0) + 1);
    for (const market of Array.isArray(event.MA) ? event.MA : []) {
      const key = [market.MTID, market.MT, market.MST].join(" | ");
      byType.set(key, (byType.get(key) ?? 0) + 1);
    }
  }
  console.log("NESINE_EVENT_KEYS", [...eventKeys].join(","));
  console.log("NESINE_LEAGUES_TOP", short([...byLeague].sort((a, b) => b[1] - a[1]).slice(0, 25), 900));
  console.log("NESINE_MARKET_TYPES (MTID | MT | MST : events)");
  for (const [key, count] of [...byType].sort((a, b) => b[1] - a[1]).slice(0, 40)) console.log("  " + key + " : " + count);

  // Structure of every market type: outcome count, SOV (line) values and one sample
  // outcome list next to the same event's 1X2 odds, so mappings can be verified from data.
  const typeInfo = new Map();
  for (const event of events) {
    const ma = Array.isArray(event.MA) ? event.MA : [];
    const x12 = ma.find(m => m.MTID === 1);
    for (const market of ma) {
      const info = typeInfo.get(market.MTID) ?? { count: 0, sizes: new Set(), sov: new Set(), samples: [] };
      info.count += 1;
      info.sizes.add((market.OCA ?? []).length);
      info.sov.add(market.SOV);
      if (info.samples.length < 2) info.samples.push({
        odds: (market.OCA ?? []).map(o => o.N + ":" + o.O).join(" "),
        x12: x12 ? (x12.OCA ?? []).map(o => o.N + ":" + o.O).join(" ") : "-",
        match: event.HN + " v " + event.AN,
      });
      typeInfo.set(market.MTID, info);
    }
  }
  console.log("NESINE_TYPE_STRUCTURE (MTID count sizes sov | samples)");
  for (const [mtid, info] of [...typeInfo].sort((a, b) => b[1].count - a[1].count).slice(0, 120)) {
    console.log("  MTID " + mtid + " n=" + info.count + " sizes=" + [...info.sizes].join("/") + " sov=" + [...info.sov].slice(0, 6).join(",") +
      " | " + info.samples.map(x => "[" + x.odds + "] 1X2[" + x.x12 + "] " + x.match).join(" || "));
  }

  // Exact provider field combinations (MT|MST|VT|SOV) per candidate market type, plus the
  // outcome-N ordering evidence needed to review code mappings.
  const combos = new Map();
  for (const event of events) for (const market of Array.isArray(event.MA) ? event.MA : []) {
    const size = (market.OCA ?? []).length;
    if (![2, 4, 9].includes(size)) continue;
    const key = market.MTID + " size=" + size;
    const set = combos.get(key) ?? new Map();
    const combo = [market.MT, market.MST, market.VT, market.SOV].join("|");
    set.set(combo, (set.get(combo) ?? 0) + 1);
    combos.set(key, set);
  }
  console.log("NESINE_FIELD_COMBOS (MTID size: MT|MST|VT|SOV x count)");
  for (const [key, set] of [...combos].sort()) console.log("  " + key + ": " + [...set].slice(0, 4).map(([c, n]) => c + " x" + n).join(" ; "));

  // Mean implied probability per outcome N, to identify total-goal-range style markets.
  const stats = new Map();
  for (const event of events) for (const market of Array.isArray(event.MA) ? event.MA : []) {
    const oca = market.OCA ?? [];
    if (oca.length !== 4 || !oca.every(o => o.O > 1.01)) continue;
    const sum = oca.reduce((t, o) => t + 1 / o.O, 0);
    const entry = stats.get(market.MTID) ?? { n: 0, p: [0, 0, 0, 0] };
    entry.n += 1;
    oca.forEach((o, i) => { entry.p[i] += 1 / o.O / sum; });
    stats.set(market.MTID, entry);
  }
  console.log("NESINE_FOUR_OUTCOME_MEAN_PROB (MTID n: p1 p2 p3 p4)");
  for (const [mtid, e] of [...stats].filter(([, e]) => e.n >= 20).sort((a, b) => b[1].n - a[1].n))
    console.log("  " + mtid + " n=" + e.n + ": " + e.p.map(v => (v / e.n).toFixed(3)).join(" "));

  const sample = events.find(event => Array.isArray(event.MA) && event.MA.length > 3) ?? events[0];
  if (sample) {
    const scalars = Object.fromEntries(Object.entries(sample).filter(([, value]) => typeof value !== "object"));
    console.log("NESINE_SAMPLE_EVENT_SCALARS", short(scalars, 600));
    for (const market of (sample.MA ?? []).slice(0, 4)) {
      const { OCA, ...rest } = market;
      console.log("NESINE_SAMPLE_MARKET", short(rest, 260), "OUTCOMES", short((OCA ?? []).slice(0, 4).map(o => ({ N: o.N, O: o.O })), 200));
    }
  }
}

async function probeNesineDictionary() {
  section("C. NESINE MARKET DICTIONARY (public GetOutcomeGroupFilters)");
  const response = await fetch("https://bulten.nesine.com/api/bulten/GetOutcomeGroupFilters?sportId=1", {
    headers: { Accept: "application/json", "Accept-Language": "tr-TR,tr;q=0.9" },
    signal: AbortSignal.timeout(30000),
  });
  console.log("NESINE_DICT_HTTP", response.status);
  if (!response.ok) return;
  const data = await response.json();
  const groups = [];
  const queue = [data];
  const seen = new Set();
  while (queue.length) {
    const cur = queue.shift();
    if (!cur || typeof cur !== "object" || seen.has(cur)) continue;
    seen.add(cur);
    if (Array.isArray(cur)) { queue.push(...cur); continue; }
    if (Array.isArray(cur.outcomeGroups)) groups.push(...cur.outcomeGroups);
    queue.push(...Object.values(cur));
  }
  console.log("NESINE_DICT_GROUPS", groups.length);
  const seenKeys = new Set();
  for (const g of groups) {
    const id = [g.key, g.title, g.ctitle].join("|");
    if (seenKeys.has(id)) continue;
    seenKeys.add(id);
    console.log("NESINE_DICT_ALL key=" + g.key + " | " + (g.title ?? "") + " | " + (g.ctitle ?? "") + " | " +
      (g.outcomeMasks ?? []).map(o => o.title).join(" ; ").slice(0, 140));
  }
}

async function probeMackolik(date) {
  section("B. MACKOLIK FEED + STATISTICS PAGE (" + date + ")");
  const response = await fetch(FEED_URL + "?date=" + encodeURIComponent(date) + "&_=" + Date.now(), {
    headers: { Accept: "application/json", "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8" },
    signal: AbortSignal.timeout(20000),
  });
  console.log("MACKOLIK_FEED_HTTP", response.status);
  if (!response.ok) return;
  const rows = ((await response.json())?.m ?? []).filter(Array.isArray);
  console.log("MACKOLIK_FEED_ROWS", rows.length);
  for (const row of rows.slice(0, 2)) {
    console.log("---- feed row " + String(row[2]) + " vs " + String(row[4]) + " (" + row.length + " columns)");
    row.forEach((value, index) => console.log("  [" + index + "] " + short(value, 90)));
  }

  const slug = value => String(value).normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .toLocaleLowerCase("tr-TR").replace(/ı/g, "i").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  let analysed = false;
  for (const row of rows.slice(0, 3)) {
    const url = MACKOLIK_BASE + "/mac/" + slug(row[2]) + "-vs-" + slug(row[4]) + "/istatistik/" + encodeURIComponent(String(row[0]));
    try {
      const page = await fetch(url, {
        headers: {
          Accept: "text/html,application/xhtml+xml", "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8",
          "User-Agent": UA, Referer: MACKOLIK_BASE + "/canli-sonuclar",
        },
        signal: AbortSignal.timeout(20000),
      });
      const html = await page.text();
      console.log("MACKOLIK_STATS_PAGE", page.status, "bytes", html.length, url);
      if (analysed || !page.ok || html.length < 5000) continue;
      analysed = true;
      const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.replace(/\s+/g, " ").trim();
      console.log("MACKOLIK_TITLE", short(title ?? "missing"));
      console.log("MACKOLIK_MARKERS", short({
        nextData: /__NEXT_DATA__/.test(html), opta: /opta/i.test(html),
        challenge: /captcha|cloudflare|access denied/i.test(html.slice(0, 12000)),
      }));
      const links = new Map();
      for (const match of html.matchAll(/<a\b[^>]*href="([^"#]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
        const text = match[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
        if (/takim|team|form|son-?mac|karsilastirma|h2h|puan|fikstur|istatistik/i.test(match[1] + " " + text)) {
          links.set(match[1], text.slice(0, 40));
        }
      }
      console.log("MACKOLIK_PAGE_LINKS (href : text) — possible team form / recent-match pages");
      for (const [href, text] of [...links].slice(0, 40)) console.log("  " + href + " : " + text);
      const plain = html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ")
        .replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
      const at = plain.search(/istatistik|topla oynama|şut|sut/i);
      console.log("MACKOLIK_TEXT_AROUND_STATS", short(plain.slice(Math.max(0, at - 80), at + 500), 640));
    } catch (error) {
      console.log("MACKOLIK_STATS_PAGE_ERROR", url, error?.message ?? String(error));
    }
  }
}

const date = process.argv[2] ?? istanbulYesterday();
if (!/^\d{2}\/\d{2}\/\d{4}$/.test(date)) { console.error("Date must be DD/MM/YYYY"); process.exit(2); }
let failed = false;
for (const run of [probeNesine, probeNesineDictionary, () => probeMackolik(date)]) {
  try { await run(); } catch (error) { failed = true; console.log("PROBE_ERROR", error?.cause?.code ?? "", error?.message ?? String(error)); }
}
process.exit(failed ? 1 : 0);
