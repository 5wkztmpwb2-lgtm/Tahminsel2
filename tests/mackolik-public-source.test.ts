import { describe, expect, it } from "vitest";
import { buildMackolikStatisticsUrl, parseMackolikStatisticsHtml } from "../src/domain/matches/mackolik-public-source.js";

describe("Maçkolik public statistics HTML parser", () => {
  it("builds the public statistics URL with normalized Turkish team names", () => {
    expect(buildMackolikStatisticsUrl("İstanbul Başakşehir", "Beşiktaş", "4492414"))
      .toBe("https://www.mackolik.com/mac/istanbul-basaksehir-vs-besiktas/istatistik/4492414");
  });

  it("reads Opta statistics tables without requiring the legacy nav-item wrapper", () => {
    const html = `
      <section id="statistics">
        <table class="Opta-Stats-Bars">
          <tr><th>Toplam Şut</th></tr>
          <tr><td>12</td><td class="bar"></td><td>8</td></tr>
          <tr><th>İsabetli Şut</th></tr>
          <tr><td>5</td><td class="bar"></td><td>3</td></tr>
        </table>
      </section>`;
    expect(parseMackolikStatisticsHtml(html)).toEqual([
      { key: "shots_home", value: 12, period: "match" },
      { key: "shots_away", value: 8, period: "match" },
      { key: "shots_on_target_home", value: 5, period: "match" },
      { key: "shots_on_target_away", value: 3, period: "match" },
    ]);
  });

  it("reads a two-team-cell public statistics table", () => {
    const html = `
      <table class="statistics">
        <tr><th>Korner</th></tr>
        <tr><td>7</td><td>4</td></tr>
      </table>`;
    expect(parseMackolikStatisticsHtml(html)).toEqual([
      { key: "corners_home", value: 7, period: "match" },
      { key: "corners_away", value: 4, period: "match" },
    ]);
  });

  it("does not invent evidence when the page has no numeric statistics", () => {
    expect(parseMackolikStatisticsHtml("<html><body>İstatistik bulunamadı</body></html>")).toEqual([]);
  });
});
