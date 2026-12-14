<a href="https://chayrung.vn/"><img src="web/public/og/home.png" width="100%" alt="FireTrace · Track hotspots. Protect Vietnam’s forests."></a>

<p align="center">
  <a href="https://github.com/sycu8/wildfire-map/releases/tag/v2026.12.14"><img src="docs/images/badge-version.svg" alt="FireTrace v2026.12.14"></a>
  <a href="https://firms.modaps.eosdis.nasa.gov/"><img src="docs/images/badge-firms.svg" alt="NASA FIRMS"></a>
  <a href="web/package.json"><img src="docs/images/badge-map.svg" alt="MapLibre GL JS"></a>
  <a href="shared/incidents.ts"><img src="docs/images/badge-typescript.svg" alt="TypeScript 5.9"></a>
  <a href="pipeline/wrangler.jsonc"><img src="docs/images/badge-worker.svg" alt="Cloudflare Workers"></a>
</p>

[Tiếng Việt](README.md) · **English**　|　[**Open map**](https://chayrung.vn/) · [Report a sighting](https://chayrung.vn/ghi-nhan) · [Browse incidents](https://chayrung.vn/vu-viec) · [Follow an area](https://chayrung.vn/theo-doi)

**FireTrace** helps communities and forest rangers in Vietnam track wildfire risk. Compare NASA FIRMS hotspots with [PCCCR](https://v2.pcccr.vn/) danger levels by commune, report what you observed and check the evidence behind published incidents.

**[New in v2026.12.14](https://github.com/sycu8/wildfire-map/releases/tag/v2026.12.14)** · Find hotspots within 5 km, report what you saw at a specific location and check the evidence behind [published forest fire cases](https://chayrung.vn/?view=sources).

[![Vietnam’s seven-day hotspot map with PCCCR danger levels and a province search](docs/images/map-7-days.png)](https://chayrung.vn/)

> [!IMPORTANT]
> **A red dot indicates high heat.** Check the incident record and its evidence for a forest fire determination. Multiple satellite passes may capture the same incident.

## Reading the map

**On phones and tablets**, the map opens at full width. Tap **Filter** to choose observations, **Provinces** to search by area or **Timeline** to explore a time window. Tap **Map** to close the panel. [View the tablet layout](docs/images/tablet-map.png).

**Reading PCCCR data** · Levels III–V describe local fire danger. A purple outline identifies an observation from PCCCR. In **All hotspots**, you can toggle PCCCR and FIRMS separately for the past 24 hours, 7 days or 30 days. When both layers are on, FireTrace matches observations across sources to avoid double counting. A satellite pass may appear in both systems and counts only once as evidence. [Coverage and limitations](docs/pcccr.md) · [How rangers review news reports](docs/press-review.md)

| Filter | What it shows | Available windows |
| --- | --- | --- |
| 🟠 All hotspots | Satellite observations that pass geographic and forest cover filters. Color indicates heat intensity. | 24 hours, 7 days, 30 days |
| ❓ Suspected forest fires | Signals that warrant review, such as repeat detections or a related news story. | All windows, including 1, 3 and 5 years |
| ◆ Source-reviewed forest fires | Published cases reviewed against documentary sources. Locations are approximate and field verification is pending. | All windows, including 1, 3 and 5 years |
| ✓ Field-verified forest fires | The published determination cites a field inspection record. | All windows, including 1, 3 and 5 years |

Enable location and tap **Near me** to see hotspots within **5 km** over the past **24 hours**. At street level, tap a numbered group to choose an observation. The browser calculates straight-line distances on your device and lists the closest observations first. Several observations can refer to the same fire.

Combine incident layers to compare them. [Incident search](https://chayrung.vn/vu-viec) also includes published findings such as crop residue burning, waste burning or industrial heat.

## Public cases and satellite imagery

[**Five-year case map**](https://chayrung.vn/?view=sources) · [Monthly and yearly counts by province](https://chayrung.vn/vu-viec) · [Aggregate data for 13 December 2026](docs/data/2026-12-13.json)

On 13 December 2026, FireTrace listed **14 source-reviewed cases** and **0 field-verified cases**. Three began in 2024, three in 2025 and eight in 2026. Each case counts once by its start date in Vietnam, even when multiple satellites detect it. These totals cover the project's published records only.

Open [Quy Nhơn Nam, Gia Lai](https://chayrung.vn/vu-viec/history-2026-08-27-52-quy-nhon-nam) to switch between Sentinel-2 and Landsat 8/9, compare dates and inspect the original scenes. **13 of 14 cases** have enough usable imagery for quantitative comparison, including 12 with both sensors. One has previews only. Seasonal changes can affect greenness and the differenced Normalized Burn Ratio (dNBR). Estimating damage requires field checks.

**Public API** · [Vietnam JSON](https://chayrung.vn/api/open/v1/incidents) · [Gia Lai 2026 GeoJSON](https://chayrung.vn/api/open/v1/incidents?province=52&year=2026&format=geojson) · [Filters, pagination and limits](docs/api.md#open-incident-data-v1). Credit FireTrace and link to each case so readers can check for corrections.

## From observation to review

| 1 · Select a point | 2 · Submit a report | 3 · Review the evidence |
| :---: | :---: | :---: |
| ![FireTrace mobile map with the bottom navigation bar](docs/images/mobile-map.png) | ![Public form with prefilled coordinates](docs/images/field-report.png) | ![Ranger review form using test evidence](docs/images/ranger-review-demo.png) |

*The first two images show the public site. The staff screenshot uses test data. Counts reflect the time of capture.*

1. **Residents** select **Xác minh** on a hotspot. The form fills in the coordinates. Enter the time you observed the event, the heat source and what you saw. Only attach photos when safe and free of personal information.
2. **Rangers** see pending reports in the [staff workspace](https://chayrung.vn/kiem-lam) and can opt in to Web Push. The queue prioritizes recent signals and field reports. Approving a community report and confirming an incident are separate decisions.
3. **Authorized reviewers** need an official source, a field inspection record or two independent sources that support the finding. The case retains a decision history and supports revocation. See the [Gia Lai pilot guide in Vietnamese](docs/p2-review.md).

<details>
<summary><strong>Eight classifications</strong></summary>

| Classification | Public interpretation |
| --- | --- |
| 🌲 Forest fire | Source-reviewed or field-verified according to the evidence |
| 🌾 Crop residue burning · 🪵 Vegetation clearing · 🗑️ Waste burning | Other heat source |
| 🏠 Structure fire · 🏭 Industrial heat · 🔥 Other fire | Other heat source |
| ❔ Unknown | Awaiting verification |

If crop burning spreads into a forest, classify the incident as a forest fire and document its origin in the notes when supported by evidence.

</details>

## Explore

| [Map layers](https://chayrung.vn/) | [Community articles](https://chayrung.vn/bai-viet) |
| --- | --- |
| [![Satellite view and layer picker](docs/images/satellite.png)](https://chayrung.vn/) | [![Forest education and prevention articles](docs/images/articles.png)](https://chayrung.vn/bai-viet) |
| Switch between streets, satellite imagery and 3D terrain. Basemap imagery can predate the observation. | Read about fire prevention and forest protection technologies, or follow the [Vietnam forest bulletin](https://chayrung.vn/ban-tin) for links to the original reporting. |

## Run locally

Use **Node.js 22.x (22.13 or later)** and npm with read access to the repository.

```bash
git clone https://github.com/sycu8/wildfire-map.git
cd wildfire-map
npm ci --prefix web
npm run dev --prefix web
```

Open the [sample map](http://localhost:5173/?demo=1) or follow the URL printed by Vite. The demo runs without D1. Production data failures never silently switch to sample data.

<details>
<summary><strong>Test and build</strong></summary>

```bash
npm test --prefix web
npm run build --prefix web
npm ci --prefix pipeline
npm run typecheck --prefix pipeline
npm test --prefix pipeline
```

The frontend build writes to `web/dist`. After building, run `npm run deploy -- --keep-vars` from `pipeline/` to archive the release in R2 and verify SHA-256 hashes before Wrangler publishes it. The root `build.sh` script also deploys to Cloudflare. Read the [deployment guide](docs/deploy.md) before running it.

</details>

## Code and documentation

| Component | Responsibility | Further reading |
| --- | --- | --- |
| [`web/`](web/) | Vietnamese and English map UI with TypeScript, Vite, MapLibre GL JS and Three.js | [Map rendering](docs/map-rendering.md) |
| [`pipeline/`](pipeline/) | Cloudflare Workers ingest observations and serve the API. D1 stores records and R2 stores files. | [Pipeline](pipeline/README.md) · [API reference](docs/api.md) |
| [`shared/`](shared/incidents.ts) | Incident types and evidence states | [Review process](docs/p2-review.md) |
| [`pipeline/migrations/`](pipeline/migrations/) | Versioned D1 schema changes | [Data integrity](docs/data-integrity.md) · [Operations](docs/runbook.md) |

**Data credits** include NASA FIRMS MODIS and VIIRS, [PCCCR](https://v2.pcccr.vn/), ESA WorldCover, ECMWF and ERA5, OpenFreeMap, OpenMapTiles and © OpenStreetMap contributors. Consult the [source acknowledgements and terms](docs/LICENSES.md) before reuse. Data terms are separate from source code permissions.

[Release v2026.12.14](https://github.com/sycu8/wildfire-map/releases/tag/v2026.12.14) · [Changelog](CHANGELOG.md) · [Reading FireTrace in Vietnamese](https://chayrung.vn/bai-viet/cach-doc-firetrace)
