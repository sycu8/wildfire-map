# FireTrace V2 historical rebuild (2021–present)

## Public contract
- Show only forest classes 10/95, exclude stored urban/industrial/static/persistent reasons and built-up buffer (5 km). Never broaden visibility if land cover is missing.
- Red: news-corroborated event (score >= 0.75). Amber: repeat-satellite likely_fire. A single heat detection is not public. Preserve all raw observations and evidence.
- Street basemap uses OpenFreeMap/OSM; province outlines come from the existing bundled boundary dataset. 2D is default, 3D optional. Satellite imagery remains an alternative. External basemap availability is not guaranteed.

## Reclassification, not destructive backfill
Use the existing documented quiet-window and import-lock procedure in docs/deploy.md. On a fresh read-only export snapshot, run:

```sh
cd pipeline
npm ci
npm run fill-filter -- --db out/export/after-backfill.sqlite --from 2021-01 --sql-out out/sql/firetrace-v2
````

This plans changes for each month in order, using the current bundled built-up mask, persistent sources, forest classes, and multi-pass corroboration. The forward/backward 24-hour bridge covers both month boundaries. It preserves existing urban, industrial, static and near-built-up drop reasons. Unknown land cover stays hidden; it must be enriched independently before reprocessing.

Review diff counts and spot samples, then apply the generated SQL batches using the import lock and quiet-window instructions in docs/deploy.md. Rebuild daily stats after applying; compare API totals, red/amber counts and urban false positives against ground truth. Never delete raw records. Restore from the pre-change snapshot if needed. Do not execute the remote fill during PR CI or while the cron/backfill/deploy is active.

The current 2021 WorldCover map and bundled OSM points do not prove complete urban exclusion. New Dynamic World, GHSL and Sentinel-2 burn-scar confirmation remain future enrichment work; don't claim they have been deployed.
