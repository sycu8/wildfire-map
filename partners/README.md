# FireTrace partner pilot

The site serves a closed landing page until the gateway route is installed. Registration and data access have separate controls. No applicant data, API keys, private snapshots or generated deployment configs belong in Git.

## What runs where

| Component | Access | Responsibility |
| --- | --- | --- |
| Existing pipeline | Existing bindings | Collect inputs, run filters, maintain public case decisions |
| ft-publisher | SOURCE, ARCHIVE, PUBLISHED | Scheduled every five minutes, no HTTP handler. Read filtered inputs and write a curated release. Keep identity links and review holds on SOURCE |
| ft-reader | PUBLISHED only | Internal service with a fixed set of read operations. No URL, account keys or source bindings |
| ft-gateway | AUTH, READ, LIMIT | Serve /mcp, verify registration and identity, enforce quotas, send opt-in update notices |
| Map after cutover | Existing bindings plus FT_READ | Use the internal service for observations, province counts, metadata and heat. Public case review and reporting remain in the original application |

This is a public repository. The implementation and existing integrations remain visible. Neither a public map nor a quota can guarantee that published observations will never be copied. The gateway cannot read an input database or bucket. It forwards only validated arguments and approved province codes. The existing public site is a separate trust boundary.

## Registration and operations

1. A business or project supplies its name, HTTPS website, contact email, purpose and consent. The server checks the origin, Turnstile action and hostname. The response is identical for a new and duplicate submission.
2. Open `/api/ops/partners` behind the existing Cloudflare Access policy. The admin must also be present in the dedicated AUTH admins table. The page renders applicant text as plain text. JSON clients can list requests with `Accept: application/json` and page using `before`.
3. Verify the website and contact the organization independently using a published contact. Confirm representation by email and document the agreed use and province codes before ticking verification. No email or credentials are sent automatically. A personal application cannot be approved. Sponsorship and cooperation leads can only be contacted or rejected.
4. Approval displays a new bearer key once. Deliver it over an agreed secure channel. Only a SHA-256 digest is retained. Rotation replaces the digest immediately. Revocation removes the digest, client, webhook and scope. Reviews are audited. The scheduled cleanup removes inactive applications after 90 days from submission or last review. Approved contacts remain until revoked and aged out.
5. A private integration uses `Authorization: Bearer $FIRETRACE_KEY` over HTTPS. Never pass credentials in the query string or ship them to a browser. The pilot has shared limits of 30 requests per minute and 500 requests per UTC day per approved application, plus edge IP limits. Use a separate approval for each integration and avoid duplicate approvals for the same organization.

Optional OAuth requires a separately operated authorization server. Set HTTPS ISSUER and JWKS and assign the approved client ID at review. The resource metadata path is `/.well-known/oauth-protected-resource/mcp`. Accept only RS256 at+jwt access tokens with matching issuer, expiry, issue time, audience https://chayrung.vn/mcp, firetrace:read, verified email and approved client ID. Token issuance, consent and PKCE belong to the authorization server.

## Using the data

POST a single JSON-RPC request to `/mcp` with application/json and Accept for both application/json and text/event-stream. Initialize, send notifications/initialized and request tools/list. The response transport is stateless JSON. GET with an SSE accept header returns 405. For `/mcp/v1`, send the params object below directly.

```json
{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_hotspots","arguments":{"province":"52","period":"24h","limit":25}}}
```

| Tool | Query |
| --- | --- |
| get_fire_summary | All approved provinces or one province, optional commune, 24h or 7d. Ambiguous names return province choices |
| list_hotspots | Province, optional commune and period. Hour buckets and approximately 1.1 km cells. These are observations |
| list_wildfires | Province, optional commune, local date, opaque ID, field or document verification. Only confirmed public forest cases. Links point to the public FireTrace case |
| get_fire_danger | Province and optional commune. III–V when permitted, separately from the experimental index |
| check_nearby | Latitude, longitude, optional radius_km from 1 to 25, default 5. Boundary candidates can lie outside the circle. Warning areas use coarse candidate cells covering polygon bounds and can include false positives. No precise distance or raw polygons are returned |
| get_changes | Numeric cursor, ordered by publication. Apply add, correct, merge and withdraw by ID and revision. Superseded entries omit content. Pull current state after reauthorization or a scope change |

Listings return 25 items by default and at most 50. Keep the query unchanged when following next_cursor. Reload a listing on cursor_expired. Save the change cursor even on empty pages. Remove retired records, including replacements, from local caches. Treat missing, partial or stale coverage separately from zero observations. UTC timestamps are used for storage and Vietnam calendar dates for bulletins and cases. Observation windows include the intersecting hour bucket and cases use the overlapping Vietnam calendar days. A record does not establish ongoing fire activity or a safe area.

For optional notifications, verify a dedicated HTTPS domain and explicit opt-in before enabling the webhook. Only the registered origin and fixed path `/.well-known/firetrace-events` are used. Redirects are disabled. Verify X-FT-Signature as lowercase HMAC-SHA256 hex over X-FT-Time, a dot and the exact body using the displayed webhook secret as UTF-8. Reject timestamps outside five minutes and deduplicate event_id. Acknowledge with 2xx and poll get_changes from the last locally applied cursor. The notice has no records or coordinates. After five failed attempts delivery stops. Rotate credentials to resume and catch up with get_changes.

## Publication and risk

RIGHTS is an ordered subset of `firms,cases,passes,warnings,risk`. Empty disables publication. Grant each layer only after confirming fields, redistribution and attribution. Do not enable passes or warnings until PCCCR redistribution is cleared. Both publisher and reader must agree on the policy. A mismatch rejects reads. Retain the original archive privately and review custom domains, public object access, old exports and existing cache copies separately.

The publisher reads 31 days of filtered observations plus the selected history layer, published forest cases and permitted bulletins. It uses the existing single-pass crosswalk, preserves opaque IDs on late linkage and holds ambiguous records for review. All writes to serving records, the revision feed and the active release are in one D1 batch. If validation fails, the last release remains. The private identity write is idempotent. A source lock limits overlapping schedules. The read service checks for a concurrent release and rejects oversized windows. Inspect ft_run, ft_hold and scheduled failures before expanding volume. Current in-memory publication has a 50,000 row scan guard per paged input and reader queries cap at 10,000 candidates. Benchmark the real archive before launch.

FT-RI-1 uses a 0.25 degree grid. Pilot weights are 45 points for FWI capped at 50, 20 for the share of tree or mangrove classifications among historical observations, 15 for prior filtered observations capped at 10 over 30 days, and 20 for one-day observation counts capped at five in the same cell. The vegetation proxy is observation-biased. Missing weather or historical samples suppress the cell. This score is uncalibrated. Validate against independent reviewed fires before using it for decisions. Do not interpret it as a probability, official danger level or instruction to evacuate.

## Private seven-day hotspot comparison

Run with Node 22.13+ against a consistent, private SQLite snapshot of the ingestion database outside the repository. Supply the last completed Vietnam calendar date. Keep reports internal and do not commit snapshots or output.

```sh
node --experimental-transform-types partners/audit-local.mjs "$PRIVATE_SNAPSHOT" YYYY-MM-DD
```

For internal D1 use, pass the ingestion binding and date directly to `reconcileWeek(db, lastDay)` from `reconcile.mjs`. It performs two read-only queries. Avoid concurrent imports during comparison. Do not connect this module to the gateway, reader or a public route.

Each province starts with the map's combined count. Subtract near-built, ambiguous and invalid observations and account for transfers between provinces. A transfer key A/B means the legacy map counted province A and the candidate counts B. Inspect transfers even if the national total matches. A held duplicate may leave a primary observation in the result. The CLI fails on unexplained provincial differences for the week or any day. A successful comparison does not establish feed completeness, accuracy, redistribution rights, release parity or readiness to switch the map. Review holds and compare the live release separately.

## Release checklist

From the repository root with Node 22.13+ and pipeline dependencies installed, run these checks.

```sh
npm run test:partners --prefix pipeline
node --experimental-transform-types partners/configure.mjs --dry-run
for component in publisher reader gateway
do
  pipeline/node_modules/.bin/wrangler deploy --dry-run --config "partners/$component.local.json"
done
```

1. Provision separate private D1 databases named ft-published and ft-partners. Apply private.sql only to the existing ingestion DB, published.sql only to ft-published and auth.sql only to ft-partners. Enroll verified administrators using their lower-case Access emails. Never reuse the source DB for either destination.
2. Set PUBLISHED_ID, AUTH_ID, the approved RIGHTS set and TURNSTILE_SITE_KEY. Run the configure command without --dry-run. Generated configs are ignored. Configure TURNSTILE_SECRET and a random SIGNING_SECRET of at least 32 bytes through Worker secrets. Confirm the Access application covers the admin path. Deploy the internal reader and publisher before the gateway. Keep ENABLED false. Before using a sandbox, replace all production bindings and routes with sandbox equivalents.
3. Compare at least seven days across all 34 provinces, audit duplicates, outages and corrections, then observe at least 72 hours in parallel. Verify 5 km boundary behaviour and midnight rollover. Benchmark latency, query cost and changes against the real workload. Until these checks pass leave the map on its existing bindings.
4. The --map option generates pipeline/ft-map.local.jsonc with FT_READ. Validate the binding on staging. Before production, persist the same binding in the main release configuration so later automated deploys keep it. Verify public case detail, statistics, nearby checks and older API consumers. The cutover retires raw passes, warning snapshots, observation detail, reportable lookups, legacy downloads and the open export. Existing source-specific controls and direct observation reports require migration or retirement before switching. Purge old cached paths and check service workers.
5. Generate with --map --open only after the live map and rights checks pass, then deploy the gateway config. Check unauthenticated rejection, approval, scope and revocation with a pilot organization. To pause partner reads and webhook delivery deploy the gateway with ENABLED false. Keep the map enabled. For urgent suppression insert the opaque record ID into the published blocked table. Its trigger removes the payload and emits a withdrawal. Preserve that table during recovery. Before restoring snapshots reapply the suppression list and verify that withdrawn records stay hidden.

## Intake-only deployment and usage dashboard

For registration before data release, keep RIGHTS empty and ENABLED false. Leave the publisher unscheduled. Route only /mcp* and /api/ops/partners* to the gateway and schedule its cleanup hourly. Use the five-minute schedules when operating the publication and webhook pipelines. Keep the Access application, admin allowlist and Turnstile secret in place across updates. Test both language pages and verify that anonymous dashboard and data requests cannot return private data.

Apply the additive auth.sql migration to AUTH before deploying the dashboard. Open /api/ops/partners in a browser to review applications or request /api/ops/partners?view=usage&days=30 with a verified admin identity. Reporting windows are 1, 7, 30 or 90 Vietnam calendar days. Status totals show the current application queue. Usage is linked to each approved application, so multiple integrations for one organization appear separately.

The daily ledger groups identified MCP and API requests by application and operation. It records returned item counts, uncompressed response bytes, elapsed gateway time, errors, rate limits and D1 query counters. It excludes anonymous traffic and never stores request bodies, tokens or coordinates. Failed ledger writes do not block a response. Monitor missing usage separately. The estimate in usage.mjs applies marginal [Workers](https://developers.cloudflare.com/workers/platform/pricing/) and [D1](https://developers.cloudflare.com/d1/platform/pricing/) rates before plan allowances. It excludes CPU, storage, ledger writes, background jobs and shared costs. Reconcile against the account invoice before using it for budgeting.

## Parallel monitoring and sponsorship

Apply shadow.sql only to a dedicated ft-shadow D1, then set SHADOW_ID alongside the existing IDs when generating the deployment configuration. The schedule-only ft-shadow Worker reads SOURCE via SELECT and writes aggregate counts to REPORTS. Disable workers.dev and previews. It never writes to the source, published catalog or partner database. The gateway only gains REPORTS, with results served after Access and admin checks at /api/ops/partners?view=shadow (Accept application/json). No raw records or user locations are written to reports.

The five-minute trigger checks for work. The first trigger fixes the start time in D1. A 24-hour comparison runs every 15 minutes through the inclusive 72-hour endpoint (289 slots). The daily comparison runs on startup and after 00:45 Vietnam time for the previous seven complete local days. Only the daily comparison continues after the campaign. Keep the pilot samples and the last 90 daily summaries. Repeated triggers skip successful slots and retry failures in the same slot. Missed windows are never synthesized. Check for missing slots, failures, delayed inputs, holds and jurisdiction changes before making publication decisions. The two queries are separate reads. If an import coincides with a discrepancy, recheck against a consistent snapshot. This comparison does not publish data, change the map, or enable MCP.

Route chayrung.vn/dong-hanh* to ft-gateway. The bilingual page links to the existing proposal flow with one of three preset tier names. The form remains editable and requires verification and consent. There is no payment flow or automatic access grant. For rollback remove the sponsorship route and restore the previous gateway version. To pause monitoring clear ft-shadow schedules and retain REPORTS.
