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
- This repository still has no mounted web/server route or runnable iPhone UI. The handler and its tests are integration building blocks, not a claim that tapping a match in the phone app is already wired.
- The public statistics-page URL and HTML structure remain subject to live fixture verification. If the page is unavailable or returns no parseable statistics, the result remains unavailable and the analysis layer must not invent evidence.

## Verification
- `npm run typecheck:matches`
- `npm run test:matches`
