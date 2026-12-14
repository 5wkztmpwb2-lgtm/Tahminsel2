// Prints the raw column layout of rows in Mackolik's public day feed so the
// score columns (half-time / full-time) can be identified from real data instead
// of guessed. It makes ONE request, the same one the app already makes for a day,
// and prints a few rows. Nothing is stored.
//
// Usage: node scripts/probe-mackolik-row-layout.mjs [DD/MM/YYYY] [team-name-filter]
// Pick a day whose matches are finished and, if you know one, filter by a team name.

const FEED_URL = "https://vd.mackolik.com/livedata";
const MAX_ROWS = 3;

function istanbulYesterday() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Istanbul", day: "2-digit", month: "2-digit", year: "numeric",
  }).formatToParts(new Date(Date.now() - 24 * 3_600_000));
  const get = type => parts.find(part => part.type === type)?.value ?? "";
  return get("day") + "/" + get("month") + "/" + get("year");
}

const date = process.argv[2] ?? istanbulYesterday();
const filter = (process.argv[3] ?? "").trim().toLocaleLowerCase("tr-TR");
if (!/^\d{2}\/\d{2}\/\d{4}$/.test(date)) {
  console.error("Date must look like DD/MM/YYYY, got: " + date);
  process.exit(2);
}

const response = await fetch(FEED_URL + "?date=" + encodeURIComponent(date) + "&_=" + Date.now(), {
  headers: { Accept: "application/json", "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8" },
  signal: AbortSignal.timeout(15000),
});
console.log("PROBE_HTTP", response.status, "date", date, "filter", JSON.stringify(filter));
if (!response.ok) process.exit(1);
const payload = await response.json();
const rows = Array.isArray(payload?.m) ? payload.m : [];
console.log("PROBE_ROW_COUNT", rows.length);

const text = value => JSON.stringify(value) ?? "undefined";
const matches = rows.filter(row => Array.isArray(row) && (
  !filter || [row[2], row[4]].some(name => String(name ?? "").toLocaleLowerCase("tr-TR").includes(filter))
));
console.log("PROBE_MATCHING_ROWS", matches.length, "(showing up to " + MAX_ROWS + ")");
for (const row of matches.slice(0, MAX_ROWS)) {
  console.log("---- row for " + String(row[2]) + " vs " + String(row[4]) + " (" + row.length + " columns)");
  row.forEach((value, index) => {
    const printed = text(value);
    console.log("  [" + index + "] " + (printed.length > 90 ? printed.slice(0, 90) + "…" : printed));
  });
}
