# Deploy

Deploy is `.github/workflows/deploy.yml`. It runs on a push to `main` and on `workflow_dispatch`. It does not run on pull requests. A manual run whose ref is `cursor/**` is skipped.

The workflow, from `pipeline/` unless noted:

1. `npm ci`
2. `npm test`
3. In `web/`: `npm ci` and `npm run build` (output `web/dist`)
4. `npx wrangler d1 migrations apply vn_wildfire --remote`
5. `printf '%s' "$FIRMS_MAP_KEY" | npx wrangler secret put FIRMS_MAP_KEY`
6. `npx wrangler deploy`

Secrets already on the GitHub repository: `CLOUDFLARE_API_TOKEN`, `FIRMS_MAP_KEY`. There is no `CLOUDFLARE_ACCOUNT_ID` secret. The workflow sets `CLOUDFLARE_ACCOUNT_ID` to `4c15704ef706b9c8954cd6f9feb678d8`, and `pipeline/wrangler.jsonc` sets the same `account_id`. The account id is not a secret.

D1 database id: `347ebc72-fd60-4ae8-b782-5ba604f5d4d3` (`vn_wildfire`). R2 binding `ASSETS` is the existing bucket `vn-wildfire-assets`. The route is exactly:

```json
[{ "pattern": "chayrung.orangecloud.vn", "custom_domain": true }]
```

`./build.sh` builds `web/` and then runs `wrangler deploy`. It does not apply migrations or set the secret. Use it only when those are already in place. Pull requests must not deploy.

Pull-request CI (`.github/workflows/ci.yml`) typechecks, runs tests, and bundles the Worker with `wrangler deploy --dry-run`. It does not deploy and does not call D1. If `web/dist/index.html` is missing it writes a one-line stub so the assets directory exists. It does not overwrite a real frontend build.

`OPEN_METEO_ENABLED` stays `"false"`. The free Open-Meteo API is non-commercial. Forecast weather is the pipeline's ECMWF open-data path.
