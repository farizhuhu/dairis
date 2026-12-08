# Hosted Demo on Dokploy

One container runs the web app, the Airis API and the chat simulator. The API serves the
web app on port 4000, so a Cloudflare Tunnel needs one address. Mailpit runs beside it and
is not exposed. Simulated data only; Live Production stays off unless you turn it on.

## Set Up in Dokploy
1. Create a **Compose** service. Provider GitHub, your own account and fork (for example
   `farizhuhu/dairis`), branch `main`. Any fork that tracks this repository works the same way.
2. Compose path: `./docker-compose.deploy.yml` (the root `docker-compose.yml` is Mailpit for laptops).
3. Environment tab:
   - `DEMO_PASSWORD`: required for a public URL. A browser sign-in (user `DEMO_USER`, default `demo`)
     in front of the whole site, ahead of the demo's own sign-in. `/health` stays open.
   - `APP_PORT`: host port, default `4000`.
   - `AI_PROVIDER`: `mock` (default) until a key is added.
4. Deploy. The first start seeds the database into the `airis-data` volume. The seed holds about
   290,000 history rows and takes a few minutes, so the first health check waits up to 5 minutes.
   Later deploys keep the data and start in about 15 seconds.

## Cloudflare Tunnel
Public hostname → service `http://localhost:<APP_PORT>` (cloudflared on the host), or
`http://app:4000` if cloudflared runs in the same Docker network as the stack.

## Adding the Claude API Key
In Dokploy's Environment tab set `ANTHROPIC_API_KEY` and `AI_PROVIDER=anthropic`, then redeploy.
Optional: `ANTHROPIC_MODEL` (default claude-haiku-5-5), `FREE_TEXT_MODE=true` to let judges type
their own replies. The key stays in the API process; it is never built into the image.

## Live Mode (Optional)
1. On a laptop: `pnpm live:setup --env live.env`. It asks for a username and a password and writes
   `LIVE_USERNAME` and `LIVE_PASSWORD_HASH` into `live.env`. Delete the file once copied.
2. In Dokploy set `LIVE_PRODUCTION_ENABLED=true`, `LIVE_USERNAME`, and the hash **in single quotes**:
   `LIVE_PASSWORD_HASH='scrypt$…$…'`. Without the quotes Compose reads each `$` as a variable and
   cuts the hash short, and Live sign-in fails.
3. Optional: `AI_PROVIDER_LIVE`, `LIVE_MAX_CUSTOMERS` (default 12), `LIVE_DAILY_BUDGET_RM` (default 10).

## Reset Between Judges
Set `RESET_DB_ON_START=true` and redeploy (set it back afterwards), or in the container terminal
run `pnpm db:reset`, then restart the service.
