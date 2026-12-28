# Tahminsel2

Independent personal football analysis application.

## Approved scope
- Nesine: fixtures, markets and odds.
- Maçkolik: statistics only for a match manually selected by the user; no bulk scraping.
- Verify home team, away team, competition and kickoff time before accepting the Maçkolik match ID; recheck before attaching statistics. Reject ambiguous or conflicting matches.
- Analyze only supported markets with available evidence. Missing required data means no prediction.
- European goal totals only: 0.5, 1.5, 2.5, 3.5. No Asian quarter-lines or player markets.
- Show one aggregated odds pool, not bookmaker-by-bookmaker odds.
- Coupons are a personal record only: the app saves coupons the user builds, settles them from match scores and shows profit/loss. It never places a bet. See "Coupon tracker" below.
- Keep the existing tahminsel repository untouched.

## Maçkolik selected-match flow
- In the public `vd.mackolik.com/livedata` row, `row[0]` is treated as the Maçkolik fixture ID, `row[14]` is kept separately as the İddaa code, and `row[36][1]` is the competition name.
- After a user-selected Nesine fixture is matched and verified, the adapter requests only that fixture's public page at `/mac/mac/istatistik/{matchId}` and parses available home/away statistics.
- The adapter may obtain the ordinary public-site session cookie from `/canli-sonuclar`; it does not log in, use private APIs, bypass access controls, or request other match pages.
- `createSelectedMatchAnalysisHandler` provides a framework-neutral POST handler for the selected-match analysis flow. The host application must mount it behind its own authentication/session protection and supply a request-scoped Maçkolik source plus trusted server-side historical-data loader.
- The handler accepts only the clicked Nesine fixture from the request. It deliberately ignores client-supplied historical records and returns `Cache-Control: no-store`.
- An Expo iPhone application now provides the 48-hour upcoming-fixture list and a match-detail screen. Tapping a fixture sends only that selected fixture to `POST /api/matches/analyze-selected`; the screen displays accepted evidence and unavailable states without fabricating results.
- The mobile app loads fixtures from `GET /api/fixtures?windowHours=48`. Set `EXPO_PUBLIC_TAHMINSEL_API_URL` to the deployed API base URL before launching. The server must expose this fixture endpoint and mount the selected-match handler behind authentication.
- `createNesinePublicFixtureSource` maps the public Nesine bulletin's football events, league names, event IDs, and UTC kickoff timestamps; it keeps only upcoming events with at least one available price and caches the bulletin briefly. The endpoint/schema is unofficial and empirically mapped, so live verification is still required.
- `createTahminselApiHandler` defines both authenticated endpoints, enforces the 48-hour fixture window, filters expired/invalid fixtures, and delegates the selected-match POST to the analysis handler.
- `createTahminselRuntime` wires the Nesine public feed and request-scoped Maçkolik source into that API. The host server still injects its authenticated-session check and trusted historical-data loader.
- `server.ts` is the Node host for this runtime. `render.yaml` configures the `tahminsel2-api` Render web service, `/health` health check, Node 22, and generated pairing/session secrets. A successful repository build does not by itself prove that the Render service is deployed or reachable; verify `https://<service>.onrender.com/health` before pairing the iPhone. The runtime does not require Supabase.
- The public statistics-page URL and HTML structure remain subject to live fixture verification. If the page is unavailable or returns no parseable statistics, the result remains unavailable and the analysis layer must not invent evidence.

## Coupon tracker (güncel kurallar)
- Pure logic lives in `src/domain/coupons/coupon-tracker.ts` (tests: `tests/coupon-tracker.test.ts`); the screen is `src/app/CouponsScreen.tsx`.
- Supported market classes: MS, MS+KG, İY/MS, Skor, İY/MS skor, KG, 1.Y/2.Y KG, TGA, 6+ gol, Korner (toplam, Alt/Üst), Kart puanı (sarı 1, kırmızı 2), takım şutu, isabetli şut, ofsayt. The earlier "only three markets" rule is retired; every bot row can be added to the coupon.
- Coupon types: Tekli, Kombine, Sistem (k of n; several k at once, each saved as its own coupon). Total = amount x combinations x misli. One selection per match, at most 20 selections, at most 200,000 combinations.
- Settlement: only winning combinations pay `amount x product of odds`; a refunded match counts as odds 1.00. Scores and statistics come from the results endpoint when the match can be matched by team names and date (±2 days); otherwise the leg stays pending and scores can be entered by hand.
- Coupons, results, starred matches, saved analyses and scan results live on the device only (AsyncStorage).
- Bot Başarısı compares Güvenli / Riskli / Elle picks by profit and loss on the saved coupons.

## Nesine market codes (verified against the live bulletin)
MTID 1 MS · 5 İY/MS · 38 KG · 43 TGA · 216 Korner Alt/Üst · 218 1.Y korner Alt/Üst · 301 Kart puanı · 340 1.Y korner aralığı (1=0-4, 2=5-6, 3=7+) · 414 MS&KG · 571 İY/MS skor · 777 Maç skoru · 779 1.Y skoru · 801 1.Y/2.Y KG (1 Hayır/Hayır, 2 Evet/Hayır, 3 Evet/Evet, 4 Hayır/Evet) · 805 takım şutu · 806 isabetli şut · 808 ofsayt. These are locked by `tests/market-codes.test.ts`. A market missing from a match's bulletin shows "Nesine'de oran yok" instead of an invented price.

## Veri kaynakları ve bilinen sınırlar
- **Maçkolik:** day feed (fixtures, scores, history) works. Per-match statistics pages (corners, shots, cards) answer 403 to server addresses and are NOT used; the block is not bypassed. Small leagues therefore only get goal analysis from Maçkolik.
- **football-data.co.uk CSVs** (22 leagues, last 8 matches per team) supply corners, shots, cards and goals for the big leagues. No offsides or first-half corners there.
- **API-Football** (optional `API_FOOTBALL_KEY`, free plan 100 requests/day) fills offsides and leagues missing from the CSVs; the scan tabs can exhaust this quota.
- **Historical data pool:** the live CSVs are the pool; the older Data Pool branches (PR 16/17) are not merged.

## Kalibrasyon (geçmiş maçlarla ölçüm)
Backtests on about 5,300 (goals) and 4,900 (corners, cards, shots) matches from two seasons and 10 leagues: expected totals match actual averages (goals 2.75 vs 2.77, corners 9.6 vs 9.6); match-result hit rate 48-51% against 43-44% for "always home"; exact score 8-9%; corner/card/shot errors are about the league-average baseline. Home/away calibration factors gave no gain, so none are applied. Probabilities shown in the app are model probabilities, not guarantees.

## iPhone / gerçek cihaz test listesi
1. Open the deployed URL (Render may need 30-60 s to wake). 2. Pair the device. 3. Fixture list loads, ☆ star works, "Takip" filter. 4. Analyse a big-league match: goal rows, corners/cards/shots, "En olası skorlar". 5. Add legs to the coupon (up to 20), try Tekli / Kombine / Sistem, save. 6. "Sonuçları güncelle" after the match. 7. Evet/Evet and İY K7+ tabs: run a scan on "Bugün". 8. Leave the app and return: analyses and scan results must still be there. This list has not been run on a real phone by the maintainer's tooling.

## Run the iPhone app
1. Install dependencies with `npm install`.
2. Set `EXPO_PUBLIC_TAHMINSEL_API_URL` to the authenticated Tahminsel API base URL.
3. Run `npm run ios` or `npm start` and open the project in Expo Go / an iOS development build.

The mobile client expects `GET /api/fixtures?windowHours=48` to return `{ "fixtures": [...] }`, with each fixture containing `nesineMatchId`, `homeTeam`, `awayTeam`, `competition`, and ISO-8601 `kickoff`. A card tap posts `{ "fixture": ... }` to `/api/matches/analyze-selected`.

## Verification
- `npm run typecheck:matches`
- `npm run typecheck:app`
- `npm run test:matches`


## Historical archive (no BSD / no Supabase)
The API reads completed match history from a read-only JSONL file. Configure
`TAHMINSEL_HISTORY_FILE` to the mounted persistent-volume path; the default is
`/var/data/tahminsel-history.jsonl` (suitable for a Render persistent disk).
Each non-empty line must be one JSON object with this shape:

```json
{"status":"completed","matchId":"provider-match-id","competition":"League name","kickoff":"2026-01-01T18:00:00.000Z","homeTeam":"Home FC","awayTeam":"Away FC","homeGoals":2,"awayGoals":1,"homeFirstHalfGoals":1,"awayFirstHalfGoals":0,"homeXg":1.4,"awayXg":0.8}
```

Required fields are status, matchId, competition, kickoff, homeTeam, awayTeam,
homeGoals and awayGoals. Half-time goals, xG and opponent-strength ratings are
optional and remain unavailable when omitted. Rows are checked; invalid rows
and duplicate match IDs are ignored. The store reads at most 50 MB / 100,000
records, caches by file modification time, and never writes or fabricates data.
A missing file returns an empty history set, so historical-dependent markets
must remain unavailable until real records are supplied. On Render, attach a
persistent disk mounted at `/var/data` and place the archive there; an ephemeral
filesystem will not preserve history across redeploys.

## Automatic scores and leagues

- Every league that Nesine's bulletin names is offered (the old league allowlist was removed).
- "Sonuçları Güncelle" (Kuponlar → Bekleyen) asks the server for finished scores of the started matches in your pending coupons only. The server reads Maçkolik's public day feed and accepts a score only when status is "MS" and all redundant score columns agree. Manual scores are never overwritten and can always be corrected by hand.

## Corner, card and shot picks (optional API key)

Maçkolik's per-match statistics pages refuse server requests (HTTP 403), so corners, cards and shots come from API-Football when
`API_FOOTBALL_KEY` is set in the Render environment (free plan: 100 requests/day). Each analysed match uses about 12-14 requests
(team lookup, last 5 matches and their statistics per team); results are cached for 12 hours. Without the key the app works as before
and the Korner/Kart/Şut rows say that no data could be read. The key is read only on the server and is never sent to the app.

**Primary source (no key needed):** the free CSV files of football-data.co.uk (England, Scotland, Spain, Germany, Italy, France,
Netherlands, Belgium, Portugal, Turkey, Greece) hold corners, shots and cards per match; they are downloaded once every 4 hours and
kept in memory. API-Football is only used for teams missing from those files, when a key is set.


## Botlar nasıl çalışır (güncel)

- **Yalnızca istatistik:** Gol modeli football-data.co.uk sonuçlarından (22 lig) ve gerekirse Maçkolik günlük listesinden beslenir. Nesine oranı modele girmez; yalnızca seçimin fiyatını göstermek için aranır. Takım geçmişi yoksa bot "veri yok" der, skor uydurmaz.
- **Güvenli / Riskli mod:** Güvenli mod her satırda en olası seçeneği seçer. Riskli mod olasılık × Nesine oranı en yüksek seçeneği seçer (olasılığı %30'un altındakiler elenir). Gol satırları tek bir skor senaryosundan, korner satırları (toplam + ilk yarı) tek bir sonuçtan türetilir; satırlar birbiriyle çelişmez.
- **Marketler (Nesine kodları):** MS 1, İY/MS 5, KG 38, TGA 43, Korner 216/218/338/340, Kart puanı 301, MS+KG 414, İY/MS skor 571, Maç skoru 777, 1.Y/2.Y KG 801, Takım şut 805, isabetli şut 806, ofsayt 808.
- **Kupon sonucu:** Gol/skor tabanlı seçimler Maçkolik skorundan, korner/kart puanı/şut/isabetli şut seçimleri football-data tablolarından hesaplanır. Ofsayt sonucu yalnızca API-Football anahtarı (Render → Environment → `API_FOOTBALL_KEY`) varsa hesaplanır (maç başına 2 istek). İlk yarı korner için ücretsiz sonuç kaynağı yoktur, bu seçim kuponda "bekliyor" kalır. Takım başına son 8 maç (CSV) kullanılır.
- **Ölçüm (2024/25 ve 2025/26, 10 lig, ~5.300 maç):** MS isabeti %48–51 (hep ev sahibi: %43–44). Toplam gol aralığı ve skor, basit yöntemin üstüne çıkmaz. Korner, kart, şut tahminleri ortalamada doğru ama ligin ortalamasına göre belirgin üstünlüğü yoktur (yön isabeti %50–60). Takım başına son 8–12 maç, 4 maça göre biraz daha iyi ölçüldü.
- **Bot Başarısı:** Kuponlar sekmesinde, kupona eklenen bot seçimlerinin gerçek isabet ve kâr durumu mod ve market bazında izlenir.
- **Sunucu:** Render ücretsiz plan; `.github/workflows/keep-awake.yml` 5 dakikada bir `/health` çağırarak uyumasını azaltır.
