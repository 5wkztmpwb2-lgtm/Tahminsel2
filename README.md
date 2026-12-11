# Tahminsel2

Independent personal football analysis application.

## Approved scope
- Nesine: fixtures, markets and odds.
- Maçkolik: statistics only for a match manually selected by the user; no bulk scraping.
- Verify home team, away team, competition and kickoff time before accepting the Maçkolik match ID; recheck before attaching statistics. Reject ambiguous or conflicting matches.
- Analyze only supported markets with available evidence. Missing required data means no prediction.
- European goal totals only: 0.5, 1.5, 2.5, 3.5. No Asian quarter-lines or player markets.
- Show one aggregated odds pool, not bookmaker-by-bookmaker odds.
- No coupons or coupon-related UI.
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
- The host API server and live Nesine fixture provider are not yet deployed or wired in this repository. Storage is injected by the host; this runtime does not require Supabase. Without the configured backend, the app deliberately displays a connection/setup message and no sample fixtures.
- The public statistics-page URL and HTML structure remain subject to live fixture verification. If the page is unavailable or returns no parseable statistics, the result remains unavailable and the analysis layer must not invent evidence.

## Run the iPhone app
1. Install dependencies with `npm install`.
2. Set `EXPO_PUBLIC_TAHMINSEL_API_URL` to the authenticated Tahminsel API base URL.
3. Run `npm run ios` or `npm start` and open the project in Expo Go / an iOS development build.

The mobile client expects `GET /api/fixtures?windowHours=48` to return `{ "fixtures": [...] }`, with each fixture containing `nesineMatchId`, `homeTeam`, `awayTeam`, `competition`, and ISO-8601 `kickoff`. A card tap posts `{ "fixture": ... }` to `/api/matches/analyze-selected`.

## Verification
- `npm run typecheck:matches`
- `npm run typecheck:app`
- `npm run test:matches`
