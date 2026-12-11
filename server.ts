import { createServer } from "node:http";
import { createTahminselRuntime } from "./src/application/create-tahminsel-runtime.js";

const port = Number(process.env.PORT ?? 10000);
const apiToken = process.env.TAHMINSEL_APP_TOKEN ?? "";

if (!apiToken || apiToken.length < 32) {
  console.error("TAHMINSEL_APP_TOKEN must be set to a random value of at least 32 characters.");
  process.exit(1);
}

const runtime = createTahminselRuntime({
  authorize(request) {
    const authorization = request.headers.get("authorization") ?? "";
    const supplied = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
    if (supplied.length !== apiToken.length) return false;
    // Constant-time comparison without adding a runtime dependency.
    let mismatch = 0;
    for (let i = 0; i < apiToken.length; i++) mismatch |= supplied.charCodeAt(i) ^ apiToken.charCodeAt(i);
    return mismatch === 0;
  },
  // Historical storage is intentionally not fabricated. Until a trusted
  // archive is connected, the analysis engine receives an empty history set.
  loadHistoricalMatches: async () => [],
});

const server = createServer(async (incoming, outgoing) => {
  if (incoming.url === "/health" && incoming.method === "GET") {
    outgoing.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
    outgoing.end(JSON.stringify({ ok: true, service: "tahminsel2-api" }));
    return;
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
