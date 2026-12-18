// Generate explicit, ignored Wrangler configs. No provisioning or deployment on import.
import { writeFileSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { policy } from "./publisher.mjs";
process.chdir(fileURLToPath(new URL(".", import.meta.url)));
const {
  SHADOW_ID,
  AUTH_ID,
  PUBLISHED_ID,
  RIGHTS = "",
  TURNSTILE_SITE_KEY = "",
  ISSUER,
  JWKS,
} = process.env;
const dry = process.argv.includes("--dry-run");
const base = readFileSync("../pipeline/wrangler.jsonc", "utf8");
const pick = (name) =>
  new RegExp('"' + name + '"\\s*:\\s*"([^"]+)"').exec(base)?.[1];
const account_id = pick("account_id"),
  source = pick("database_id");
if (
  !dry &&
  (![AUTH_ID, PUBLISHED_ID].every((x) => /^[0-9a-f-]{36}$/.test(x)) ||
    new Set([AUTH_ID, PUBLISHED_ID, source]).size !== 3)
)
  throw Error("Supply two distinct dedicated D1 IDs");
if (RIGHTS !== policy({ RIGHTS })) throw Error("Invalid rights order or name");
const enabled = !dry && process.argv.includes("--open");
const cutover = !dry && process.argv.includes("--map");
if (enabled && (!cutover || !RIGHTS || !TURNSTILE_SITE_KEY))
  throw Error("Complete map cutover and configuration before opening access");
const db = (binding, database_name, database_id) => ({
  binding,
  database_name,
  database_id,
});
const published = db(
  "PUBLISHED",
  "ft-published",
  PUBLISHED_ID ?? "00000000-0000-4000-8000-000000000001",
);
const auth = db(
  "AUTH",
  "ft-partners",
  AUTH_ID ?? "00000000-0000-4000-8000-000000000002",
);
function config(name, other) {
  writeFileSync(
    name + ".local.json",
    JSON.stringify(
      {
        name: "ft-" + name,
        main: name + ".mjs",
        account_id,
        compatibility_date: "2026-10-18",
        workers_dev: false,
        preview_urls: false,
        observability: { enabled: false },
        ...other,
      },
      null,
      2,
    ),
  );
}
config("publisher", {
  d1_databases: [db("SOURCE", "vn_wildfire", source), published],
  r2_buckets: [{ binding: "ARCHIVE", bucket_name: "vn-wildfire-assets" }],
  vars: { RIGHTS },
  triggers: { crons: ["*/5 * * * *"] },
});
config("reader", { d1_databases: [published], vars: { RIGHTS } });
if (SHADOW_ID && (!/^[0-9a-f-]{36}$/.test(SHADOW_ID) ||
    [source,auth.database_id,published.database_id].includes(SHADOW_ID))) {
  throw Error("Use a distinct database for shadow reports");
}
const reports = SHADOW_ID ? [db("REPORTS", "ft-shadow", SHADOW_ID)] : [];
if (reports.length) config("shadow", {
  d1_databases: [db("SOURCE", "vn_wildfire", source), ...reports],
  triggers: { crons: ["*/5 * * * *"] },
});
config("gateway", {
  d1_databases: [auth, ...reports],
  services: [{ binding: "READ", service: "ft-reader" }],
  routes: [
    "/mcp*",
    "/dong-hanh*",
    "/.well-known/oauth-protected-resource/mcp",
    "/api/ops/partners*",
  ].map((path) => ({
    pattern: "chayrung.vn" + path,
    zone_name: "chayrung.vn",
  })),
  vars: {
    ENABLED: String(enabled),
    TURNSTILE_SITE_KEY,
    ACCESS_TEAM_DOMAIN: pick("ACCESS_TEAM_DOMAIN"),
    ACCESS_AUD: pick("ACCESS_AUD"),
    ISSUER,
    JWKS,
  },
  ratelimits: [
    {
      name: "LIMIT",
      namespace_id: "813092",
      simple: { limit: 60, period: 60 },
    },
  ],
  triggers: { crons: [enabled ? "*/5 * * * *" : "0 * * * *"] },
});
if (cutover)
  writeFileSync(
    "../pipeline/ft-map.local.jsonc",
    base.replace(
      '  "main":',
      '  "services":[{"binding":"FT_READ","service":"ft-reader"}],\n  "main":',
    ),
  );
