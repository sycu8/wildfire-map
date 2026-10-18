# Vietnam wildfire map — engine spike

Two static prototypes of a public Vietnam wildfire map, on the same VIIRS sample, NASA GIBS Blue Marble imagery, and the same self-hosted terrain:

- [CesiumJS](cesium.html) — 3D globe, no Cesium ion token
- [MapLibre GL + deck.gl](maplibre.html) — terrain, glowing path, burn polygon

The comparison, licences, and measurements are in [SPIKE.md](SPIKE.md). This is not an official warning service.

## Run locally

```bash
npm ci
npm run prepare-data   # refreshes the committed FIRMS snapshot; needs network
npm run dev            # fetches terrain tiles on the first build only
```

`npm run dev` does not fetch terrain. Run `npm run fetch-terrain` once before `npm run dev`, or use `npm run build && npm run preview`.

```bash
npm test
npm run build
npm run preview
npm run bench         # headless Chrome, writes public/data/bench.json and screenshots
```

## Not deployable

`wrangler.jsonc` was renamed to `wrangler.jsonc.not-deployed` so Wrangler does not pick this folder up. This prototype is not a production Worker. Do not rename that file back and do not deploy it. Production deploy runs from `pipeline/` only.

Do not deploy until Cuong approves DNS and the Cloudflare config. There is no deploy workflow. The site is Workers static assets only (`wrangler.jsonc.not-deployed` has `assets.directory` and no Worker script).

```bash
npm run build
npx wrangler deploy
```

That publishes the Worker `firetrace-engine-spike` (`chayrung-engine-spike`) to the account's `workers.dev` subdomain. It does not attach `firetrace.orangecloud.vn`.
