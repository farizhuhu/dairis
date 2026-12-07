# dairis

Local demo of Airis inside Daisy for APICTA judges. Simulated data only.
Full plan: `docs/BUILD_PLAN.md`. Visual reference: `docs/reference/*.dc.html`.

## Hard rules
- Never connect to live Daisy, Meta WhatsApp, the ticketing system or any real customer data.
- Every customer is fictional. NRICs use unissued place-of-birth codes (18, 19, 20); phones use a 000 block. `packages/scenarios` validates both.
- The web app calls only the Airis API. No business logic in React components.
- Every route that changes data or reveals a field writes `audit_events`.
- Masked fields leave the API only through `POST /v1/chats/{id}/reveal` (3 s, one at a time, 403 before verification).
- Model keys live in `.env` and the API process only. Never log them, never send them to the browser.
- The Mock provider must keep working with Wi-Fi off.
- Live Production stays disabled (`LIVE_PRODUCTION_ENABLED=false`, sign-in returns 403) until approved.

## Contracts first
- Define or change a request, response or event in `packages/contracts` (zod) before using it anywhere.
- Scenario content lives in `packages/scenarios/data/*.yaml`. Do not hard-code chat text in code.
- Schema changes go in both `packages/db/src/schema.ts` and `packages/db/src/ddl.ts`; the db test checks they match.

## Look and copy
- Match `docs/reference/*.dc.html` for layout, copy and colour. Light mode only.
- Daythree brand: purple `#5D3FD3` leads; red `#C8102E` for one accent per screen, never as an error colour; text `#58595B`.
- Font: Source Sans Pro (Regular 400, Semibold 600, Bold 700).
- Titles, headings, buttons, tabs and table headers in Title Case; body text in sentence case.
- Logo files are in `apps/web/src/brand/logos/`. Place them as they are, sized by height only. Never redraw or recolour a logo.
- Beside Airis, use `Daisy_Logo_Colour_Stroke_Matched.png` at 33 px against Airis at 34 px, so stroke weights match.

## Commands
- `pnpm install` · `pnpm db:reset` · `pnpm dev` (web 5173, api 4000, simulator 4100) · `docker compose up -d` (Mailpit 1025/8025)
- `pnpm typecheck` · `pnpm test` · `pnpm demo` (reset, then start everything)

## Done means
- `pnpm typecheck`, `pnpm test` and the phase's exit check in `docs/BUILD_PLAN.md` all pass.
- New behaviour has a test. A failing test is fixed, not skipped.
- Report what changed and what was not done.
