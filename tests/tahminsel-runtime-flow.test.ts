import { describe, expect, it, vi } from "vitest";
import { createTahminselRuntime } from "../src/application/create-tahminsel-runtime.js";

const now = new Date("2026-12-11T03:00:00.000Z");
const kickoff = Date.parse("2026-12-11T18:00:00.000Z");

function mackolikRow(): unknown[] {
  const row: unknown[] = Array(37).fill("");
  row[0] = "mackolik-9001";
  row[2] = "Home FC";
  row[4] = "Away FC";
  row[14] = "iddaa-12345";
  row[16] = "21:02";
  row[35] = "11/12/2026";
  row[36] = [0, "İngiltere Premier Lig"];
  return row;
}

function nesinePayload() {
  return {
    sg: {
      LA: [{ LID: 10, N: "İngiltere Premier Lig" }],
      EA: [{
        C: 7001,
        GT: 1,
        HN: "Home FC",
        AN: "Away FC",
        LC: 10,
        ESD: kickoff,
        MA: [{ MTID: 1, OCA: [{ N: 1, O: 2.1 }, { N: 2, O: 3.2 }, { N: 3, O: 3.4 }] }],
      }],
    },
  };
}

describe("Tahminsel runtime selected-match flow", () => {
  it("loads a Nesine fixture, then requests only its Maçkolik stats after the tap", async () => {
    const requested: string[] = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      requested.push(url);
      if (url.startsWith("https://cdnbulten.nesine.com/")) {
        return new Response(JSON.stringify(nesinePayload()), { status: 200 });
      }
      if (url === "https://vd.mackolik.com/livedata?date=11%2F12%2F2026&_=" + now.getTime()) {
        return new Response(JSON.stringify({ m: [mackolikRow()] }), { status: 200 });
      }
      if (url.startsWith("https://vd.mackolik.com/livedata?date=11%2F12%2F2026&")) {
        return new Response(JSON.stringify({ m: [mackolikRow()] }), { status: 200 });
      }
      if (url === "https://www.mackolik.com/canli-sonuclar") {
        return new Response("ok", {
          status: 200,
          headers: { "set-cookie": "laravel_session=public-session; Path=/" },
        });
      }
      if (url === "https://www.mackolik.com/mac/home-fc-vs-away-fc/istatistik/mackolik-9001") {
        return new Response(
          '<li nav-item="0"><table class="Opta-Stats-Bars"><tr><th>Toplam Şut</th></tr><tr><td>12</td><td></td><td>8</td></tr></table></li>',
          { status: 200, headers: { "content-type": "text/html" } },
        );
      }
      throw new Error("Unexpected upstream request: " + url);
    });

    const handler = createTahminselRuntime({
      authorize: async () => true,
      loadHistoricalMatches: async () => [],
      historyOptions: { asOf: now },
      fetchImpl,
      now: () => now,
    });

    const fixturesResponse = await handler(new Request(
      "https://api.example/api/fixtures?windowHours=48",
    ));
    const fixturesBody = await fixturesResponse.json() as {
      fixtures: Array<{ nesineMatchId: string; homeTeam: string; awayTeam: string }>;
    };
    expect(fixturesResponse.status).toBe(200);
    expect(fixturesBody.fixtures).toHaveLength(1);
    expect(fixturesBody.fixtures[0]).toMatchObject({
      nesineMatchId: "7001",
      homeTeam: "Home FC",
      awayTeam: "Away FC",
    });

    // No Maçkolik requests are made while the user is only viewing the list.
    expect(requested.some(url => url.includes("mackolik.com"))).toBe(false);

    const selected = {
      ...fixturesBody.fixtures[0],
      competition: "İngiltere Premier Lig",
      kickoff: new Date(kickoff).toISOString(),
    };
    const analysisResponse = await handler(new Request(
      "https://api.example/api/matches/analyze-selected",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fixture: selected }),
      },
    ));
    const analysis = await analysisResponse.json() as {
      statistics: { status: string; matchId?: string; statistics?: Array<{ key: string; value: number }> };
      context: { evidence: { mackolikMatchStatistics: boolean } };
    };

    expect(analysisResponse.status).toBe(200);
    expect(analysis.statistics.status).toBe("ready");
    expect(analysis.statistics.matchId).toBe("mackolik-9001");
    expect(analysis.statistics.statistics).toEqual([
      { key: "shots_home", value: 12, period: "match" },
      { key: "shots_away", value: 8, period: "match" },
    ]);
    expect(analysis.context.evidence.mackolikMatchStatistics).toBe(true);
    expect(requested.filter(url => url.includes("/mac/home-fc-vs-away-fc/istatistik/"))).toEqual([
      "https://www.mackolik.com/mac/home-fc-vs-away-fc/istatistik/mackolik-9001",
    ]);
  });
});
