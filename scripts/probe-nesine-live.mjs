const url = "https://cdnbulten.nesine.com/api/bulten/getprebultenfull";
const controller = new AbortController();
const timeout = setTimeout(() => controller.abort(), 15000);
try {
  const response = await fetch(url, {
    method: "GET",
    headers: {
      accept: "application/json",
      "accept-language": "tr-TR,tr;q=0.9,en;q=0.8",
      referer: "https://www.nesine.com/iddaa",
      "user-agent": "Mozilla/5.0 (compatible; Tahminsel/1.0)"
    },
    signal: controller.signal
  });
  console.log("HTTP_STATUS", response.status);
  console.log("CONTENT_TYPE", response.headers.get("content-type"));
  console.log("CONTENT_ENCODING", response.headers.get("content-encoding"));
  if (!response.ok) throw new Error("Nesine bulletin returned HTTP " + response.status);
  const payload = await response.json();
  if (!payload || typeof payload !== "object" || !payload.sg ||
      !Array.isArray(payload.sg.EA) || !Array.isArray(payload.sg.LA)) {
    console.log("TOP_LEVEL_KEYS", Object.keys(payload ?? {}));
    console.log("SCHEMA_INVALID");
    process.exitCode = 2;
  } else {
    const events = payload.sg.EA;
    const leagues = payload.sg.LA;
    const footballEvents = events.filter(event => event && typeof event === "object" && event.GT === 1);
    const sample = footballEvents.find(event => event && typeof event === "object");
    console.log("EVENT_COUNT", events.length);
    console.log("FOOTBALL_EVENT_COUNT", footballEvents.length);
    console.log("LEAGUE_COUNT", leagues.length);
    console.log("SAMPLE_EVENT_KEYS", sample ? Object.keys(sample).sort().join(",") : "none");
    if (sample) {
      const strings = Object.fromEntries(Object.entries(sample).filter(([, value]) => typeof value === "string"));
      const nestedKeys = Object.fromEntries(Object.entries(sample)
        .filter(([, value]) => value && typeof value === "object" && !Array.isArray(value))
        .map(([key, value]) => [key, Object.keys(value)]));
      console.log("SAMPLE_EVENT_STRING_FIELDS", JSON.stringify(strings));
      console.log("SAMPLE_EVENT_NESTED_KEYS", JSON.stringify(nestedKeys));
      console.log("SAMPLE_FIELD_TYPES", JSON.stringify({
        C: typeof sample.C, GT: typeof sample.GT, TYPE: typeof sample.TYPE,
        HN: typeof sample.HN, AN: typeof sample.AN, LC: typeof sample.LC,
        ESD: typeof sample.ESD, D: typeof sample.D, T: typeof sample.T,
        EV: typeof sample.EV, ENN: typeof sample.ENN,
        MA: Array.isArray(sample.MA) ? "array" : typeof sample.MA
      }));
    }
    console.log("SCHEMA_VALID", true);
  }
} catch (error) {
  console.log("LIVE_PROBE_ERROR", error?.name ?? "Error", error?.message ?? String(error));
  process.exitCode = 1;
} finally {
  clearTimeout(timeout);
}