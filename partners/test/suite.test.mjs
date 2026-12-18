import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { combine, gather, publish, warnings } from "../publisher.mjs";
import { registration, register, review, deliver, oauth } from "../access.mjs";
import reader, { read, project } from "../reader.mjs";
import gateway from "../gateway.mjs";
import { codes, hour, day, iso, localDay, uid, riskIndex } from "../common.mjs";
import { valid } from "../tools.mjs";
import { publishedMap } from "../../pipeline/src/api/published.ts";

function database(name) {
  const db = new DatabaseSync(":memory:");
  if (name === "private") {
    const dir = new URL("../../pipeline/migrations/", import.meta.url);
    for (const file of readdirSync(dir)
      .filter((f) => f.endsWith(".sql"))
      .sort())
      db.exec(readFileSync(new URL(file, dir), "utf8"));
  }
  db.exec(
    readFileSync(new URL("../" + name + ".sql", import.meta.url), "utf8"),
  );
  const prepare = (sql, args = []) => {
    const exec = () => {
      const statement = db.prepare(sql);
      const results = statement.all(...args);
      return {
        results,
        meta: { changes: db.prepare("SELECT changes() n").get().n },
      };
    };
    return {
      bind: (...values) => prepare(sql, values),
      all: exec,
      run: exec,
      first: () => exec().results[0],
    };
  };
  return {
    db,
    prepare,
    batch(queries) {
      db.exec("BEGIN");
      try {
        const v = queries.map((q) => q.run());
        db.exec("COMMIT");
        return v;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
  };
}
function setup() {
  const env = {
    AUTH: database("auth"),
    SOURCE: database("private"),
    PUBLISHED: database("published"),
    RIGHTS: "firms,cases",
    ENABLED: "true",
    LIMIT: { limit: () => ({ success: true }) },
    TURNSTILE_SITE_KEY: "123456789012",
    TURNSTILE_SECRET: "unused",
    SIGNING_SECRET: "x".repeat(32),
  };
  env.READ = {
    fetch: (url, init) => reader.fetch(new Request(url, init), env),
  };
  return env;
}
const app = {
  name: "Forest App",
  email: "team@forest.example",
  website: "https://forest.example",
  purpose: "Support local forestry",
  kind: "project",
  intent: "access",
  consent: true,
  token: "mock",
};
const base = "https://chayrung.vn";
function post(path, data, key, extra = {}) {
  return new Request(base + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: base,
      ...(key ? { Authorization: "Bearer " + key } : {}),
      ...extra,
    },
    body: JSON.stringify(data),
  });
}
async function apply(env, fields = app) {
  const res = await register(post("/mcp/register", fields), env, async () =>
    Response.json({
      success: true,
      hostname: "chayrung.vn",
      action: "partner",
    }),
  );
  assert.equal(res.status, 202);
  return env.AUTH.prepare("SELECT id FROM applications WHERE intent=?")
    .bind(fields.intent)
    .first().id;
}
const approval = (id) => ({
  id,
  action: "approve",
  verified: true,
  provinces: ["52"],
});
const at = Math.floor(Date.now() / hour) * hour;
const point = (ref, province = "52", lat = 13.12345) => ({
  kind: "hotspot",
  province,
  refs: [ref],
  stamp: at,
  data: { lat, lon: 108.11111, commune: "Xã Tân An", private: "DO_NOT_RETURN" },
});
const sample = (items = [point("raw-secret")]) => ({
  items,
  held: [],
  coverage: { hotspot: { checked: Date.now(), partial: true } },
  credits: ["FireTrace"],
  policy: "firms,cases",
});
const ask = (env, name, args = {}, scope = ["52"]) =>
  read(env, { name, args, scope });
test("registration and sponsor isolation, no personal applications", async () => {
  for (const patch of [
    { kind: "person" },
    { name: " " },
    { email: "bad" },
    { website: "http://invalid.com" },
    { website: "https://127.0.0.1" },
    { consent: false },
  ])
    assert.throws(() => registration({ ...app, ...patch }));
  const env = setup(),
    id = await apply(env, { ...app, intent: "sponsor" });
  await assert.rejects(review(env, "admin", approval(id)));
  assert.equal(
    (await review(env, "admin", { id, action: "contact" })).status,
    "contacted",
  );
  assert.equal(
    (
      await gateway.fetch(new Request(base + "/api/ops/partners"), {
        ...env,
        ACCESS_TEAM_DOMAIN: "example.cloudflareaccess.com",
        ACCESS_AUD: "aud",
      })
    ).status,
    401,
  );
  assert.equal(
    (
      await gateway.fetch(
        post("/mcp/register", app, null, { Origin: "https://other.example" }),
        env,
      )
    ).status,
    403,
  );
  await assert.rejects(
    register(post("/mcp/register", app), env, async () =>
      Response.json({ success: true, hostname: "wrong", action: "partner" }),
    ),
  );
});
test("review, six MCP tools, REST, scope, rotation, revocation, origin and protocol", async () => {
  const env = setup(),
    id = await apply(env);
  assert.equal(id, await apply(env));
  const rpc = { jsonrpc: "2.0", id: 1, method: "tools/list" };
  const call = (data, key) => gateway.fetch(post("/mcp", data, key), env);
  assert.equal((await call(rpc)).status, 401);
  await assert.rejects(
    review(env, "admin", { ...approval(id), verified: false }),
  );
  const { api_key: key } = await review(env, "admin", approval(id));
  assert.ok(
    !JSON.stringify(
      env.AUTH.prepare("SELECT * FROM applications").first(),
    ).includes(key),
  );
  assert.equal(
    (
      await gateway.fetch(
        post("/mcp", rpc, key, { Origin: "https://foreign.example" }),
        env,
      )
    ).status,
    403,
  );
  assert.equal(
    (await gateway.fetch(post("/mcp?key=bad", rpc, key), env)).status,
    400,
  );
  assert.equal(
    (await gateway.fetch(post("/mcp", rpc, key), { ...env, ENABLED: "false" }))
      .status,
    503,
  );
  assert.equal(
    (await call({ jsonrpc: "2.0", method: "notifications/initialized" }, key))
      .status,
    202,
  );
  assert.ok(
    (await (await call({ ...rpc, method: "initialize" }, key)).json()).result
      .capabilities.tools,
  );
  const catalog = (await (await call(rpc, key)).json()).result.tools;
  assert.equal(catalog.length, 6);
  await publish(
    env,
    sample([point("raw-secret"), point("hidden", "79")]),
    Date.now(),
  );
  for (const tool of catalog) {
    const args =
      tool.name === "get_changes"
        ? {}
        : tool.name === "check_nearby"
          ? { lat: 13.12, lon: 108.11 }
          : { province: "52" };
    const resp = await (
      await call(
        {
          ...rpc,
          method: "tools/call",
          params: { name: tool.name, arguments: args },
        },
        key,
      )
    ).json();
    assert.equal(resp.result?.isError, false, JSON.stringify(resp));
    assert.doesNotMatch(
      JSON.stringify(resp),
      /raw-secret|DO_NOT_RETURN|13\.12345|hidden/,
    );
  }
  const rest = async (province) =>
    gateway.fetch(
      post("/mcp/v1", { name: "list_hotspots", arguments: { province } }, key),
      env,
    );
  assert.equal((await rest("79")).status, 400);
  assert.equal((await (await rest("52")).json()).items.length, 1);
  const second = await review(env, "admin", {
    ...approval(id),
    action: "rotate",
  });
  assert.equal((await call(rpc, key)).status, 401);
  assert.equal((await call(rpc, second.api_key)).status, 200);
  await review(env, "admin", { id, action: "revoke" });
  assert.equal((await call(rpc, second.api_key)).status, 401);
});
test("shared quota across API and MCP", async () => {
  const env = setup(),
    id = await apply(env),
    { api_key: key } = await review(env, "admin", approval(id));
  for (let i = 0; i < 30; i++)
    assert.equal(
      (
        await gateway.fetch(
          post("/mcp", { jsonrpc: "2.0", method: "ping", id: i }, key),
          env,
        )
      ).status,
      200,
    );
  assert.equal(
    (await gateway.fetch(post("/mcp/v1", {}, key), env)).status,
    429,
  );
});
test("observations, aliases and release revisions including emergency withdrawal", async () => {
  const env = setup(),
    now = Date.now(),
    p = point("p:99");
  const firms = Array.from({ length: 39 }, (_, i) => ({ id: "x" + i }));
  const passes = Array.from({ length: 9 }, (_, i) => ({
    key: i,
    match: i < 8 ? "x" + i : null,
  }));
  assert.equal(combine(firms, passes, []).length, 40);
  await publish(env, sample([p]), now);
  const first = (await ask(env, "list_hotspots", { province: "52" })).items[0];
  assert.match(first.id, /^ft_h_[0-9a-f]{32}$/);
  p.refs.unshift("f:late");
  await publish(env, sample([p]), now + 1);
  assert.equal((await ask(env, "get_changes")).items.length, 1);
  p.data.lat = 13.18;
  await publish(env, sample([p]), now + 2);
  const second = (await ask(env, "list_hotspots", { province: "52" })).items[0];
  assert.equal(second.id, first.id);
  assert.equal(second.revision, 2);
  env.PUBLISHED.prepare("INSERT INTO blocked VALUES(?)").bind(second.id).run();
  await publish(env, sample([p]), now + 3);
  assert.equal((await ask(env, "get_fire_summary")).hotspots, 0);
  assert.deepEqual(
    (await ask(env, "get_changes")).items.map((x) => x.action),
    ["add", "correct", "withdraw"],
  );
  assert.equal(
    (await ask(env, "get_changes", { cursor: "2" })).items[0].id,
    first.id,
  );
});
test("filter source rights using project migrations, verification and duplicate evidence", async () => {
  const env = setup(),
    now = Date.now(),
    db = env.SOURCE.db;
  const time = iso(at - hour).replace(".000Z", "Z");
  db.prepare(
    `INSERT INTO detections(id,satellite,instrument,acq_datetime_utc,lat,lon,lat_e4,lon_e4,confidence,daynight,source,ingested_at,province,landcover_class,near_built_up)
 VALUES('sensitive','N20','VIIRS',?,13.221,108.123,132210,1081230,'n','D','secret',?,'52',10,0)`,
  ).run(time, time);
  db.prepare(
    "INSERT INTO pipeline_runs(job,source,started_at,finished_at,status) VALUES('firms','FIRMS',?,?,'ok')",
  ).run(iso(now), iso(now));
  db.prepare(
    "INSERT INTO pcccr_observations(source_id,day,acquired_utc,satellite,province,lat,lon,wgs84,detection_id) VALUES(1,?,?,'N20','52',13.221,108.123,1,'sensitive'),(2,?,?,'N20','52',13.6,108.12,1,NULL)",
  ).run(localDay(at - hour), time, localDay(at - hour), time);
  db.prepare(
    "INSERT INTO incidents(id,title,province_code,lat,lon,observed_from,observed_to,evidence_state,fire_kind,is_public,created_at,updated_at) VALUES('case1','SECRET','52',13.5,108.5,?,?,'confirmed','forest',1,?,?)",
  ).run(time, time, time, time);
  let release = await gather(env, now);
  assert.equal(release.items.length, 2);
  assert.equal(
    release.items.find((x) => x.kind === "wildfire").data.verification,
    "document",
  );
  await publish(env, release, now);
  const summary = await ask(env, "get_fire_summary");
  assert.equal(summary.hotspots, 1);
  assert.equal(summary.wildfires.document, 1);
  assert.equal(summary.areas.III, null);
  env.RIGHTS = "firms,cases,passes";
  assert.equal((await ask(env, "get_fire_summary")).error, "not_published");
  release = await gather(env, now);
  assert.equal(release.items.length, 3);
  db.exec("UPDATE incidents SET is_public=0");
  await publish(env, await gather(env, now), now + 1);
  assert.equal((await ask(env, "get_fire_summary")).wildfires.document, 0);
  assert.equal((await ask(env, "get_fire_summary")).hotspots, 2);
  assert.doesNotMatch(
    JSON.stringify(env.PUBLISHED.prepare("SELECT * FROM records").all()),
    /sensitive|SECRET|VIIRS/,
  );
});
test("paging, 34 provinces, summary missing layers, nearby boundary and time", async () => {
  const env = setup(),
    now = Date.now();
  assert.equal(codes.length, 34);
  assert.equal(
    riskIndex({ fwi: 90, vegetation: 1, history: 20, density: 8 }),
    100,
  );
  assert.equal(
    riskIndex({ fwi: null, vegetation: 0, history: 0, density: 0 }),
    null,
  );
  assert.equal(
    valid("check_nearby", { lat: 13, lon: 108, radius_km: 26 }),
    false,
  );
  assert.equal(valid("list_hotspots", { province: "52", limit: 51 }), false);
  assert.equal(valid("get_fire_summary", { raw: true }), false);
  const list = [point("a"), point("b", "52", 13.17), point("c", "79")];
  await publish(env, sample(list), now);
  const a = await ask(env, "list_hotspots", { province: "52", limit: 1 });
  const b = await ask(env, "list_hotspots", {
    province: "52",
    cursor: a.next_cursor,
  });
  assert.notEqual(a.items[0].id, b.items[0].id);
  assert.equal(
    (
      await ask(env, "check_nearby", { lat: 13.12, lon: 108.11 })
    ).items.hotspot.filter((x) => x.boundary_uncertain).length,
    1,
  );
  assert.equal(
    (await ask(env, "get_fire_summary", { commune: "Tân An" }, codes)).choices
      .length,
    2,
  );
  assert.equal(
    (await read(env, { name: "get_fire_summary", scope: codes }, now + hour))
      .coverage.hotspot.status,
    "stale",
  );
  await publish(env, sample(list), now + 1);
  assert.equal(
    (await ask(env, "list_hotspots", { province: "52", cursor: a.next_cursor }))
      .error,
    "cursor_expired",
  );
  const missing = await ask(env, "get_fire_summary");
  assert.equal(missing.wildfires.field, null);
  const reply = await publishedMap(
    new Request(
      base +
        "/api/detections?from=" +
        localDay(now) +
        "&to=" +
        localDay(now) +
        "&period=24h",
    ),
    env.READ,
  );
  assert.equal((await reply.json()).total, 3);
  assert.equal(
    (await publishedMap(new Request(base + "/api/pcccr/passes/day"), env.READ))
      .status,
    410,
  );
  assert.throws(() =>
    project({
      id: uid("ft_w_"),
      province: "52",
      kind: "wildfire",
      revision: 1,
      published: now,
      payload: '{"lat":13,"lon":108,"url":"https://internal"}',
    }),
  );
});
test("warning rollover and no inferred danger", () => {
  const now = Date.parse("2026-12-18T16:59:59Z");
  const doc = {
    day: localDay(now),
    fetched: iso(now),
    areas: [[{ province: "52", name: "Xã Tân An", level: "IV" }]],
  };
  assert.equal(warnings(doc, null, now)[0].data.change, null);
  assert.equal(warnings(doc, null, now + 1000).length, 0);
  const prior = {
    ...doc,
    day: localDay(now - day),
    areas: [[{ province: "52", name: "Xã Tân An", level: "III" }]],
  };
  assert.equal(warnings(doc, prior, now)[0].data.change, 1);
});
test("opt-in signed notifications, retry, delivered cursor and revocation", async () => {
  const env = setup(),
    id = await apply(env);
  const { webhook_secret } = await review(env, "admin", {
    ...approval(id),
    webhook: true,
  });
  assert.equal(webhook_secret.length, 64);
  await publish(env, sample(), Date.now());
  await deliver(env, async () => new Response(null, { status: 500 }));
  assert.equal(
    env.AUTH.prepare("SELECT attempts FROM applications").first().attempts,
    1,
  );
  env.AUTH.db.exec("UPDATE applications SET retry=0");
  let sent = 0;
  await deliver(env, async (url, init) => {
    assert.equal(url, "https://forest.example/.well-known/firetrace-events");
    assert.equal(init.headers["X-FT-Signature"].length, 64);
    assert.doesNotMatch(init.body, /lat|lon|secret/);
    sent++;
    return new Response(null, { status: 204 });
  });
  assert.equal(sent, 1);
  assert.equal(
    env.AUTH.prepare("SELECT delivered FROM applications").first().delivered,
    1,
  );
  await review(env, "admin", { id, action: "revoke" });
  await deliver(env, () => assert.fail());
});
test("JWT verification checks audience, signature and verified email", async () => {
  const keys = await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  );
  const key = await crypto.subtle.exportKey("jwk", keys.publicKey);
  const enc = (x) => Buffer.from(JSON.stringify(x)).toString("base64url");
  const env = {
    ISSUER: "https://auth.example",
    JWKS: "https://auth.example/keys",
  };
  const ts = Date.now() / 1000;
  const v = {
    iss: env.ISSUER,
    aud: base + "/mcp",
    iat: ts,
    exp: ts + 50,
    email_verified: true,
    client_id: "client",
    email: app.email,
    scope: "firetrace:read",
  };
  const sign = async (data) => {
    const msg =
      enc({ alg: "RS256", typ: "at+jwt", kid: "a" }) + "." + enc(data);
    return (
      msg +
      "." +
      Buffer.from(
        await crypto.subtle.sign(
          "RSASSA-PKCS1-v1_5",
          keys.privateKey,
          Buffer.from(msg),
        ),
      ).toString("base64url")
    );
  };
  const get = async () => Response.json({ keys: [{ ...key, kid: "a" }] });
  assert.equal((await oauth(await sign(v), env, get)).email, app.email);
  assert.equal(await oauth(await sign({ ...v, aud: "wrong" }), env, get), null);
  assert.equal(
    await oauth(await sign({ ...v, email_verified: false }), env, get),
    null,
  );
});

test("nearby danger candidates are approximate, never disclose geometry or upstream properties", async () => {
  const env = setup(),
    now = Date.now();
  const region = warnings(
    {
      day: localDay(now),
      fetched: iso(now),
      areas: [
        [
          { province: "52", name: "Xã Tân An", level: "IV", id: 123 },
          [[10811000, 1312000, 500, 0, 0, 500, -500, 0]],
        ],
      ],
    },
    null,
    now,
  );
  const release = sample([point("private"), ...region]);
  release.coverage.danger = { checked: now, partial: true };
  await publish(env, release, now);
  const result = await ask(env, "check_nearby", { lat: 13.12, lon: 108.11 });
  assert.equal(result.items.danger[0].boundary_uncertain, true);
  assert.doesNotMatch(JSON.stringify(result), /cells|10811000|DO_NOT_RETURN/);
  assert.doesNotMatch(
    JSON.stringify(env.PUBLISHED.prepare("SELECT payload FROM records").all()),
    /10811000|DO_NOT_RETURN|13\.12345/,
  );
  assert.equal(
    (await ask(env, "check_nearby", { lat: 19.3, lon: 105.5 })).items.danger
      .length,
    0,
  );
});

test("failed release keeps prior revision and merging two previously published identities emits a replacement", async () => {
  const env = setup(),
    now = Date.now(),
    f = point("f:first"),
    p = point("p:second");
  await publish(env, sample([f, p]), now);
  await assert.rejects(
    publish(env, sample([{ ...f, data: { lat: null } }]), now + 1),
  );
  assert.equal((await ask(env, "get_fire_summary")).hotspots, 2);
  await publish(env, sample([{ ...f, refs: [...f.refs, ...p.refs] }]), now + 2);
  const change = (await ask(env, "get_changes")).items.at(-1);
  assert.equal(change.action, "merge");
  assert.equal(
    change.replacement,
    (await ask(env, "list_hotspots", { province: "52" })).items[0].id,
  );
  assert.equal(change.item, undefined);
});

test("meter scopes daily usage to approved applications, counts actual responses and hides arguments", async () => {
  const { dashboard, estimate } = await import("../usage.mjs");
  const env = setup(),
    id = await apply(env),
    { api_key: key } = await review(env, "admin", approval(id));
  await publish(env, sample(), Date.now());
  const api = async (name, args, keyToUse = key) =>
    gateway.fetch(post("/mcp/v1", { name, arguments: args }, keyToUse), env);
  const first = await api("list_hotspots", { province: "52" });
  assert.equal(first.status, 200);
  assert.equal(first.headers.has("X-FT-Rows-Read"), false);
  const bytes = (await first.arrayBuffer()).byteLength;
  const denied = await api("list_hotspots", { province: "79" });
  assert.equal(denied.status, 400);
  const skip = await api(
    "check_nearby",
    { lat: 13.123456, lon: 108.324127 },
    "bad",
  );
  assert.equal(skip.status, 401);
  await gateway.fetch(
    post(
      "/mcp",
      {
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: {
          name: "check_nearby",
          arguments: { lat: 13.123456, lon: 108.111111 },
        },
      },
      key,
    ),
    env,
  );
  const report = await dashboard(env.AUTH, 7);
  assert.equal(report.partners.length, 1);
  assert.equal(report.partners[0].app, id);
  assert.equal(report.trend.length, 7);
  assert.equal(report.totals.calls, 3);
  assert.equal(report.totals.errors, 1);
  assert.ok(report.totals.bytes > bytes);
  assert.equal(report.totals.records, 2);
  assert.equal(report.tools.length, 2);
  assert.equal(report.totals.active, 1);
  assert.doesNotMatch(
    JSON.stringify(report),
    /13\.123456|108\.111111|ftk_|@forest/,
  );
  assert.equal(
    estimate({ calls: 1000000, rows_read: 1000000, rows_written: 1000000 }),
    1.301,
  );
});
test("quota, retention and empty dashboard", async () => {
  const { dashboard } = await import("../usage.mjs");
  const env = setup(),
    id = await apply(env),
    { api_key: key } = await review(env, "admin", approval(id));
  assert.equal((await dashboard(env.AUTH, 1)).totals.calls, 0);
  env.AUTH.prepare("INSERT INTO quotas VALUES(?,?,500)")
    .bind(id, -Math.floor(Date.now() / day))
    .run();
  assert.equal(
    (
      await gateway.fetch(
        post("/mcp", { jsonrpc: "2.0", method: "ping", id: 1 }, key),
        env,
      )
    ).status,
    429,
  );
  assert.equal((await dashboard(env.AUTH)).totals.limited, 1);
  env.AUTH.db.exec("UPDATE partner_usage SET day='2021-01-01'");
  await deliver(env);
  assert.equal(
    env.AUTH.prepare("SELECT count(*) n FROM partner_usage").first().n,
    0,
  );
});
