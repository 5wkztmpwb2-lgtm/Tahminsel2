import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { createHmac, timingSafeEqual } from "node:crypto";
import { createTahminselRuntime } from "./src/application/create-tahminsel-runtime.js";
import { APPROVED_NESINE_CODE_MAPPINGS } from "./src/domain/bets/approved-nesine-code-mappings.js";
import { createMackolikPublicMatchSource } from "./src/domain/matches/mackolik-public-source.js";
import { combineStatSources, createFootballDataSource } from "./src/domain/matches/football-data-source.js";
import { createApiFootballSource } from "./src/domain/matches/api-football-source.js";
import { loadTeamStatsProfiles } from "./src/application/team-stats-profile.js";
import { loadCornerProfile } from "./src/application/corner-profile.js";
import { createFeedHistoryLoader } from "./src/domain/matches/mackolik-feed-history.js";

const port = Number(process.env.PORT ?? 10000);
const pairingCode = process.env.TAHMINSEL_PAIRING_CODE ?? "";
const sessionSecret = process.env.TAHMINSEL_SESSION_SECRET ?? "";
const loadFeedHistory = createFeedHistoryLoader();
const cornerSource = createMackolikPublicMatchSource();
// Optional: corner/card/shot averages from API-Football when the owner sets API_FOOTBALL_KEY (free plan: 100 requests/day).
const apiFootballSource = process.env.API_FOOTBALL_KEY ? createApiFootballSource({ apiKey: process.env.API_FOOTBALL_KEY }) : null;
// Corner/card/shot averages: free football-data.co.uk CSVs first (major European leagues), API-Football as a fallback.
// Last 8 matches per team from the free CSV files measured better than 4 (see README); API-Football stays at 4 to protect its 100 requests/day.
const footballData = createFootballDataSource({ perTeam: 8 });
const apiFootball = combineStatSources([
  { name: "csv", source: footballData },
  ...(apiFootballSource ? [{ name: "api", source: apiFootballSource }] : []),
]);

if (pairingCode.length < 24 || sessionSecret.length < 32) {
  console.error("Set TAHMINSEL_PAIRING_CODE (24+ chars) and TAHMINSEL_SESSION_SECRET (32+ chars).");
  process.exit(1);
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a); const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
function sign(value: string): string {
  return createHmac('sha256', sessionSecret).update(value).digest('base64url');
}
function issueSession(): string {
  const payload = Buffer.from(JSON.stringify({ sub: 'personal-device', exp: Math.floor(Date.now() / 1000) + 2592000 })).toString('base64url');
  const content = 'v1.' + payload;
  return content + '.' + sign(content);
}
function validSession(token: string): boolean {
  const p = token.split('.'); if (p.length !== 3 || p[0] !== 'v1') return false;
  const content = p[0] + '.' + p[1]; if (!safeEqual(sign(content), p[2])) return false;
  try { const data = JSON.parse(Buffer.from(p[1], 'base64url').toString('utf8')) as {sub?: string; exp?: number}; return data.sub === 'personal-device' && typeof data.exp === 'number' && data.exp > Math.floor(Date.now()/1000); } catch { return false; }
}
const runtime = createTahminselRuntime({
  authorize(request) {
    const h = request.headers.get('authorization') ?? '';
    return validSession(h.startsWith('Bearer ') ? h.slice(7) : '');
  },
  // Per clicked match: the last 12 weeks (read backwards, stops once both teams have enough matches) of Maçkolik's public daily result feed, kept in memory only.
  // Goal history: football-data.co.uk results (fast, covers the major leagues) first; Maçkolik's daily feed fills the gaps (other leagues, early season).
  loadHistoricalMatches: async fixture => {
    const csvRows = await footballData.recentGoalMatches(fixture.homeTeam, fixture.awayTeam, fixture.competition).catch(() => []);
    const count = (team: string) => csvRows.filter(m => m.homeTeam === team || m.awayTeam === team).length;
    if (count(fixture.homeTeam) >= 6 && count(fixture.awayTeam) >= 6) return csvRows;
    const feedRows = await loadFeedHistory(fixture).catch(() => []);
    const keys = new Set(csvRows.map(m => m.kickoff.slice(0, 10) + "|" + m.homeTeam + "|" + m.awayTeam));
    return [...csvRows, ...feedRows.filter(m => !keys.has(m.kickoff.slice(0, 10) + "|" + m.homeTeam + "|" + m.awayTeam))];
  },
  codeMappingReviews: APPROVED_NESINE_CODE_MAPPINGS,
  loadCornerProfile: fixture => loadTeamStatsProfiles(fixture, apiFootball),
  findMatchStats: (home, away, kickoffMs, wantOffsides) => apiFootball.findMatchStats(home, away, kickoffMs, wantOffsides),
});

const pairingAttempts = new Map<string, { count: number; resetAt: number }>();
const PAIRING_WINDOW_MS = 15 * 60 * 1000;
const PAIRING_MAX_ATTEMPTS = 5;

const server = createServer(async (incoming, outgoing) => {
  const requestUrl = new URL(incoming.url ?? "/", `http://${incoming.headers.host ?? "localhost"}`);
  if (requestUrl.pathname === "/api/pair" && incoming.method === "POST") {
    const ip = incoming.socket.remoteAddress ?? 'unknown';
    const now = Date.now();
    const current = pairingAttempts.get(ip);
    const bucket = !current || current.resetAt <= now
      ? { count: 0, resetAt: now + PAIRING_WINDOW_MS }
      : current;
    if (bucket.count >= PAIRING_MAX_ATTEMPTS) {
      outgoing.writeHead(429, {'content-type':'application/json','cache-control':'no-store','retry-after':String(Math.ceil((bucket.resetAt-now)/1000))});
      outgoing.end(JSON.stringify({error:'pairing_rate_limited'})); return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of incoming) {
      const part = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += part.length;
      if (size > 4096) {
        outgoing.writeHead(413, {'content-type':'application/json','cache-control':'no-store'});
        outgoing.end(JSON.stringify({error:'payload_too_large'})); return;
      }
      chunks.push(part);
    }
    try {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {code?: unknown};
      if (typeof body.code !== 'string' || !safeEqual(body.code, pairingCode)) {
        bucket.count += 1; pairingAttempts.set(ip, bucket);
        outgoing.writeHead(401, {'content-type':'application/json','cache-control':'no-store'});
        outgoing.end(JSON.stringify({error:'pairing_rejected'})); return;
      }
      pairingAttempts.delete(ip);
      outgoing.writeHead(200, {'content-type':'application/json','cache-control':'no-store'});
      outgoing.end(JSON.stringify({token:issueSession(),expiresIn:2592000})); return;
    } catch {
      outgoing.writeHead(400, {'content-type':'application/json','cache-control':'no-store'});
      outgoing.end(JSON.stringify({error:'invalid_json'})); return;
    }
  }
  if ((requestUrl.pathname === "/health" || requestUrl.pathname === "/health/") && incoming.method === "GET") {
    outgoing.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
    outgoing.end(JSON.stringify({ ok: true, service: "tahminsel2-api" }));
    return;
  }

  if ((incoming.method === "GET" || incoming.method === "HEAD") && !requestUrl.pathname.startsWith("/api/")) {
    const webRoot = resolve(process.cwd(), "dist");
    const relativePath = requestUrl.pathname === "/" ? "index.html" : decodeURIComponent(requestUrl.pathname).replace(/^\/+/, "");
    const candidate = resolve(webRoot, relativePath);
    const safePath = candidate === resolve(webRoot, "index.html") || candidate.startsWith(webRoot + sep);
    if (safePath) {
      try {
        const file = await readFile(candidate);
        const contentTypes: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".woff": "font/woff", ".woff2": "font/woff2" };
        outgoing.writeHead(200, { "content-type": contentTypes[extname(candidate)] ?? "application/octet-stream", "cache-control": candidate.endsWith("index.html") || candidate.endsWith("sw.js") ? "no-cache" : "public, max-age=3600", "service-worker-allowed": "/" });
        outgoing.end(incoming.method === "HEAD" ? undefined : file);
        return;
      } catch {
        if (requestUrl.pathname !== "/" && !requestUrl.pathname.includes(".")) {
          try {
            const index = await readFile(resolve(webRoot, "index.html"));
            outgoing.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" });
            outgoing.end(incoming.method === "HEAD" ? undefined : index);
            return;
          } catch { /* Web build is absent; continue to the API handler. */ }
        }
      }
    }
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of incoming) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > 1_000_000) {
      outgoing.writeHead(413, { "content-type": "application/json; charset=utf-8" });
      outgoing.end(JSON.stringify({ error: "payload_too_large" }));
      return;
    }
    chunks.push(buffer);
  }

  const headers = new Headers();
  for (const [name, value] of Object.entries(incoming.headers)) {
    if (Array.isArray(value)) headers.set(name, value.join(", "));
    else if (value !== undefined) headers.set(name, value);
  }
  const method = incoming.method ?? "GET";
  const body = method === "GET" || method === "HEAD" ? undefined : Buffer.concat(chunks);
  try {
    const request = new Request(new URL(incoming.url ?? "/", `http://${incoming.headers.host ?? "localhost"}`), {
      method,
      headers,
      ...(body ? { body } : {}),
    });
    const response = await runtime(request);
    const responseHeaders: Record<string, string> = {};
    response.headers.forEach((value, key) => { responseHeaders[key] = value; });
    outgoing.writeHead(response.status, responseHeaders);
    outgoing.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    console.error("Request failed:", error instanceof Error ? error.message : "unknown");
    outgoing.writeHead(500, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
    outgoing.end(JSON.stringify({ error: "internal_server_error" }));
  }
});

server.listen(port, "0.0.0.0", () => {
  console.log(`Tahminsel2 API listening on 0.0.0.0:${port}`);
});
