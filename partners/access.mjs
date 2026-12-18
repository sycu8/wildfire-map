import { monitor } from "./monitor.mjs";
import { dashboard } from "./usage.mjs";
import { consolePage } from "./console.mjs";
import { CaseError, body, text } from "../pipeline/src/incidents/model.ts";
import { validateAccess, sameOriginWrite } from "../pipeline/src/ops/auth.ts";
import { codes, rows, json, uid, day } from "./common.mjs";
const bytes = (s) => new TextEncoder().encode(s);
const hex = (b) =>
  Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join(
    "",
  );
const hash = async (s) => hex(await crypto.subtle.digest("SHA-256", bytes(s)));
const fail = (code = "invalid_input", status = 400) => {
  throw new CaseError(status, code);
};
const domain =
  /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
function website(value) {
  let u;
  try {
    u = new URL(text(value, 300));
  } catch {
    fail("invalid_site");
  }
  if (
    u.protocol !== "https:" ||
    u.password ||
    u.username ||
    u.port ||
    u.search ||
    u.hash ||
    !domain.test(u.hostname) ||
    /\.(?:localhost|local|internal|invalid|test)$/.test(u.hostname)
  )
    fail("invalid_site");
  return u.href;
}
export function registration(v) {
  if (
    !["business", "project"].includes(v.kind) ||
    !["access", "cooperate", "sponsor"].includes(v.intent) ||
    v.consent !== true
  )
    fail();
  const name = text(v.name, 140),
    purpose = text(v.purpose, 800),
    email = text(v.email, 254).toLowerCase();
  if (
    !/^[^\s@<>]{1,64}@[^@]+$/.test(email) ||
    !domain.test(email.split("@")[1]) ||
    name.length < 2 ||
    purpose.length < 10 ||
    /[\u0000-\u001f<>]/.test(name)
  )
    fail();
  return [
    uid("app_"),
    v.kind,
    name,
    website(v.website),
    email,
    purpose,
    v.intent,
    Date.now(),
  ];
}
export async function register(req, env, fetcher = fetch) {
  sameOriginWrite(req);
  if (!env.TURNSTILE_SECRET || !env.TURNSTILE_SITE_KEY)
    fail("unavailable", 503);
  const v = await body(req),
    fields = registration(v);
  const verify = await fetcher(
    "https://challenges.cloudflare.com/turnstile/v0/siteverify",
    {
      method: "POST",
      body: new URLSearchParams({
        secret: env.TURNSTILE_SECRET,
        response: text(v.token, 2048),
      }),
      signal: AbortSignal.timeout(8000),
    },
  );
  const result = await verify.json();
  if (
    !verify.ok ||
    !result.success ||
    result.hostname !== new URL(req.url).hostname ||
    result.action !== "partner"
  )
    fail("captcha", 403);
  await env.AUTH.prepare(
    "INSERT OR IGNORE INTO applications(id,kind,name,website,email,purpose,intent,consent) VALUES(?,?,?,?,?,?,?,?)",
  )
    .bind(...fields)
    .run();
  return json({ received: true }, 202);
}
const sign = async (key, message) => {
  const k = await crypto.subtle.importKey(
    "raw",
    bytes(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hex(await crypto.subtle.sign("HMAC", k, bytes(message)));
};
const hookKey = (env, id, digest) =>
  sign(env.SIGNING_SECRET, id + "." + digest);
export async function review(env, actor, v) {
  const db = env.AUTH,
    id = text(v.id, 50),
    action = v.action;
  const app = await db
    .prepare("SELECT status,intent,website FROM applications WHERE id=?")
    .bind(id)
    .first();
  if (!app) fail("not_found", 404);
  let status,
    scope = null,
    key = null,
    digest = null,
    client = null,
    hook = null;
  if (["approve", "rotate"].includes(action)) {
    if (
      app.intent !== "access" ||
      app.status !== (action === "rotate" ? "approved" : "pending") ||
      v.verified !== true
    )
      fail("verification_required", 409);
    if (
      !Array.isArray(v.provinces) ||
      !v.provinces.length ||
      v.provinces.length > 34 ||
      v.provinces.some((p) => !codes.includes(p))
    )
      fail("invalid_scope");
    scope = JSON.stringify([...new Set(v.provinces)]);
    status = "approved";
    key = uid("ftk_") + uid("");
    digest = await hash(key);
    client = v.client ? text(v.client, 150) : null;
    if (v.webhook === true) {
      if (new URL(app.website).pathname !== "/")
        fail("dedicated_domain_required");
      if (!env.SIGNING_SECRET || env.SIGNING_SECRET.length < 32)
        fail("signing_unavailable", 503);
      hook = new URL(app.website).origin + "/.well-known/firetrace-events";
    }
  } else if (action === "revoke" && app.status === "approved")
    status = "revoked";
  else if (action === "reject" && app.status === "pending") status = "rejected";
  else if (
    action === "contact" &&
    app.intent !== "access" &&
    app.status === "pending"
  )
    status = "contacted";
  else fail("invalid_transition", 409);
  const now = Date.now();
  const [updated] = await db.batch([
    db
      .prepare(
        "UPDATE applications SET status=?,reviewed=?,reviewer=?,scope=?,digest=?,client=?,hook=?,attempts=0,retry=0 WHERE id=? AND status=?",
      )
      .bind(status, now, actor, scope, digest, client, hook, id, app.status),
    db
      .prepare("INSERT INTO audit SELECT ?,?,?,? WHERE changes()=1")
      .bind(now, actor, id, action),
  ]);
  if (updated.meta.changes !== 1) fail("conflict", 409);
  return {
    status,
    ...(key ? { api_key: key } : {}),
    ...(hook ? { webhook_secret: await hookKey(env, id, digest) } : {}),
  };
}
export async function admin(req, env) {
  if (!["GET", "POST"].includes(req.method)) fail("method", 405);
  const actor = await validateAccess(
    req.headers.get("Cf-Access-Jwt-Assertion") ?? "",
    env.ACCESS_TEAM_DOMAIN,
    env.ACCESS_AUD,
  );
  if (
    !(await env.AUTH.prepare("SELECT 1 FROM admins WHERE email=?")
      .bind(actor)
      .first())
  )
    fail("forbidden", 403);
  if (req.method === "GET") {
    if (req.headers.get("Accept")?.includes("text/html")) return consolePage();
    const q = new URL(req.url).searchParams;
    if (q.get("view") === "shadow") {
      if (!env.REPORTS) return json({phase:"waiting"});
      return json(await monitor(env.REPORTS));
    }
    if (q.get("view") === "usage") {
      const days = Number(q.get("days") ?? 30);
      if (![1, 7, 30, 90].includes(days)) fail("invalid_range");
      return json(await dashboard(env.AUTH, days));
    }
    const cursor = q.get("before") ?? "";
    const [time, last] = cursor
      ? cursor.split(".")
      : [Number.MAX_SAFE_INTEGER, "~"];
    if (!Number.isSafeInteger(Number(time)) || !last) fail("invalid_cursor");
    const status = q.get("status") || "",
      intent = q.get("intent") || "",
      search = (q.get("q") ?? "").slice(0, 120);
    const applications = await rows(
      env.AUTH,
      "SELECT id,kind,name,website,email,purpose,intent,consent,status,scope,client,hook,attempts,reviewed FROM applications WHERE (consent<?1 OR (consent=?1 AND id<?2)) AND (?3='' OR status=?3) AND (?4='' OR intent=?4) AND (?5='' OR instr(lower(name||' '||website||' '||email),lower(?5))>0) ORDER BY consent DESC,id DESC LIMIT 50",
      Number(time),
      last,
      status,
      intent,
      search,
    );
    return json({
      applications,
      next:
        applications.length === 50
          ? applications.at(-1).consent + "." + applications.at(-1).id
          : null,
    });
  }
  sameOriginWrite(req);
  return json(await review(env, actor, await body(req)));
}
function decode(part) {
  return Uint8Array.from(
    atob(part.replaceAll("-", "+").replaceAll("_", "/")),
    (c) => c.charCodeAt(0),
  );
}
const parse = (part) => JSON.parse(new TextDecoder().decode(decode(part)));
export async function oauth(token, env, fetcher = fetch) {
  if (
    !env.ISSUER?.startsWith("https://") ||
    !env.JWKS?.startsWith("https://") ||
    token.length > 8192
  )
    return null;
  const [h, p, s, ...extra] = token.split(".");
  if (!s || extra.length) return null;
  const header = parse(h),
    v = parse(p),
    now = Date.now() / 1000;
  if (
    header.alg !== "RS256" ||
    header.typ !== "at+jwt" ||
    typeof header.kid !== "string" ||
    v.iss !== env.ISSUER ||
    v.aud !== "https://chayrung.vn/mcp" ||
    !Number.isFinite(v.exp) ||
    v.exp <= now ||
    !Number.isFinite(v.iat) ||
    v.iat > now + 30 ||
    (v.nbf != null && (!Number.isFinite(v.nbf) || v.nbf > now)) ||
    v.email_verified !== true ||
    typeof v.email !== "string" ||
    typeof v.client_id !== "string" ||
    !v.scope?.split(" ").includes("firetrace:read")
  )
    return null;
  const res = await fetcher(env.JWKS, {
    redirect: "error",
    signal: AbortSignal.timeout(4000),
    cf: { cacheTtl: 300, cacheEverything: true },
  });
  if (!res.ok) return null;
  const jwk = (await res.json()).keys.find(
    (k) =>
      k.kid === header.kid &&
      k.kty === "RSA" &&
      (!k.use || k.use === "sig") &&
      (!k.alg || k.alg === "RS256"),
  );
  if (!jwk) return null;
  const key = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  return (await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    decode(s),
    bytes(h + "." + p),
  ))
    ? v
    : null;
}
export async function authorize(req, env, meter) {
  const token = /^Bearer (\S+)$/i.exec(req.headers.get("Authorization"))?.[1];
  const sql =
    "SELECT id,scope FROM applications WHERE status='approved' AND intent='access' AND kind IN ('business','project') AND ";
  let app;
  if (/^ftk_[0-9a-f]{64}$/.test(token))
    app = await env.AUTH.prepare(sql + "digest=?")
      .bind(await hash(token))
      .first();
  else if (token) {
    const claims = await oauth(token, env).catch(() => null);
    if (claims)
      app = await env.AUTH.prepare(sql + "client=? AND email=?")
        .bind(claims.client_id, claims.email.toLowerCase())
        .first();
  }
  if (!app) return null;
  if (meter) meter.id = app.id;
  const minute = Math.floor(Date.now() / 60000),
    today = Math.floor(Date.now() / day);
  const result = await env.AUTH.batch(
    [
      [minute, 30],
      [-today, 500],
    ].map(([period, limit]) =>
      env.AUTH.prepare(
        "INSERT INTO quotas VALUES(?,?,1) ON CONFLICT(id,period) DO UPDATE SET n=n+1 WHERE n<? RETURNING n",
      ).bind(app.id, period, limit),
    ),
  );
  if (result.some((r) => !r.results.length)) fail("quota_exceeded", 429);
  return JSON.parse(app.scope);
}
export async function deliver(env, fetcher = fetch) {
  const now = Date.now();
  await env.AUTH.batch([
    env.AUTH.prepare("DELETE FROM partner_usage WHERE day<?").bind(
      new Date(now - 89 * day + 7 * 3600000).toISOString().slice(0, 10),
    ),
    env.AUTH.prepare(
      "DELETE FROM quotas WHERE (period>0 AND period<?) OR (period<0 AND period>?)",
    ).bind(Math.floor(now / 60000) - 5, 1 - Math.floor(now / day)),
    env.AUTH.prepare(
      "DELETE FROM applications WHERE status!='approved' AND coalesce(reviewed,consent)<?",
    ).bind(now - 90 * day),
  ]);
  if (env.ENABLED !== "true" || !env.SIGNING_SECRET) return;
  const apps = await rows(
    env.AUTH,
    "SELECT id,digest,scope,hook,delivered,attempts FROM applications WHERE status='approved' AND intent='access' AND hook IS NOT NULL AND attempts<5 AND retry<=? ORDER BY retry LIMIT 15",
    now,
  );
  for (const app of apps) {
    const reply = await env.READ.fetch("https://read.internal/", {
      method: "POST",
      body: JSON.stringify({
        name: "get_changes",
        args: { cursor: String(app.delivered), limit: 50 },
        scope: JSON.parse(app.scope),
      }),
    });
    if (!reply.ok) continue;
    const { items, next_cursor } = await reply.json();
    if (!items.length) {
      await env.AUTH.prepare("UPDATE applications SET retry=? WHERE id=?")
        .bind(now + 60000, app.id)
        .run();
      continue;
    }
    const payload = JSON.stringify({
      event_id: next_cursor,
      type: "changes_available",
    });
    const ts = String(Math.floor(now / 1000)),
      signature = await sign(
        await hookKey(env, app.id, app.digest),
        ts + "." + payload,
      );
    if (
      !(await env.AUTH.prepare(
        "SELECT 1 FROM applications WHERE id=? AND status='approved' AND digest=?",
      )
        .bind(app.id, app.digest)
        .first())
    )
      continue;
    const success = await fetcher(app.hook, {
      method: "POST",
      body: payload,
      headers: {
        "Content-Type": "application/json",
        "X-FT-Time": ts,
        "X-FT-Signature": signature,
      },
      redirect: "error",
      signal: AbortSignal.timeout(3000),
    }).then(
      (r) => r.ok,
      () => false,
    );
    await env.AUTH.prepare(
      "UPDATE applications SET delivered=?,attempts=?,retry=? WHERE id=? AND digest=? AND delivered=?",
    )
      .bind(
        success ? Number(next_cursor) : app.delivered,
        success ? 0 : app.attempts + 1,
        now + (success ? 60000 : 60000 * 2 ** app.attempts),
        app.id,
        app.digest,
        app.delivered,
      )
      .run();
  }
}
