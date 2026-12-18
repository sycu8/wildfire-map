import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { duration, interval, monitor } from "../monitor.mjs";
import { tick } from "../shadow.mjs";
import { day, iso } from "../common.mjs";

function database(source) {
  const db = new DatabaseSync(":memory:");
  if (source) {
    const dir = new URL("../../pipeline/migrations/", import.meta.url);
    for (const name of readdirSync(dir).filter(n => n.endsWith(".sql")).sort())
      db.exec(readFileSync(new URL(name, dir), "utf8"));
  } else db.exec(readFileSync(new URL("../shadow.sql", import.meta.url), "utf8"));
  function prepare(sql, values = []) {
    const stmt = db.prepare(sql);
    const params = sql.includes("?1") ? [Object.fromEntries(values.map((v,i) => ["?" + (i+1),v]))] : values;
    return {
      bind: (...args) => prepare(sql, args),
      first: () => stmt.get(...params),
      all: () => ({results:stmt.all(...params)}),
      run: () => stmt.run(...params),
    };
  }
  return {db, prepare};
}
const start = Date.parse("2025-12-18T08:10:00Z");
const env = () => ({ SOURCE: database(true), REPORTS: database(false) });

test("72 hours include both endpoints, survive duplicate triggers and switch to daily only", async () => {
  const e = env();
  let live = 0, daily = 0;
  const run = async (_, kind) => {
    if (kind === "live") live++;
    else daily++;
    return {status:"ok", report:{}};
  };
  for (let i=0; i<=291; i++) {
    const at = start + i*interval;
    await tick(e, at, at, run);
    await tick(e, at, at, run);
  }
  assert.equal(live,289);
  assert.equal(daily,4);
  const report = await monitor(e.REPORTS,start + duration + interval);
  assert.equal(report.phase,"finished");
  assert.equal(report.missing,0);
  assert.equal(report.live.slot,start+duration);
  await tick(e,start+4*day,start+4*day,run);
  assert.equal(daily,5);
  assert.equal(live,289);
});

test("failures are private, retries are idempotent and missed samples remain incomplete", async () => {
  const e = env();
  assert.equal((await monitor(e.REPORTS)).phase,"waiting");
  await assert.rejects(tick(e,start,start,async()=>{throw Error("sensitive")}),/comparison failed/);
  const failed = await monitor(e.REPORTS,start);
  assert.equal(failed.live.status,"failure");
  assert.doesNotMatch(JSON.stringify(failed),/sensitive/);
  await tick(e,start+300000,start+300000,async()=>({status:"review",report:{}}));
  const report = await monitor(e.REPORTS,start+duration);
  assert.equal(report.counts.review,1);
  assert.equal(report.phase,"incomplete");
  assert.equal(report.missing,288);
});

test("real read-only schema, correct Vietnam rollover and fresh empty vs stale data", async () => {
  const e = env(), at = Date.parse("2025-12-18T17:40:00Z"), t = iso(at-60000);
  e.SOURCE.db.prepare("INSERT INTO pipeline_runs(job,source,started_at,finished_at,status) VALUES('firms','private',?,?,'ok')").run(t,t);
  e.SOURCE.db.prepare("INSERT INTO pcccr_sync_state VALUES('latest',?,?)").run(t,JSON.stringify([["passes","ok"]]));
  e.SOURCE.db.exec("PRAGMA query_only=ON");
  await tick(e,at,at);
  const report = await monitor(e.REPORTS,at);
  assert.equal(report.daily.report.days.at(-1).date,"2025-12-17");
  assert.equal(report.live.status,"ok");
  assert.equal(report.live.report.summary.candidate,0);
  assert.equal(report.live.report.provinces.length,34);
  await tick(e,at+300000,at+300000);
  assert.equal((await monitor(e.REPORTS,at+300000)).daily.report.days.at(-1).date,"2025-12-18");
  await tick(e,at+day,at+day);
  assert.equal((await monitor(e.REPORTS,at+day)).live.status,"partial");
});

test("sponsorship and admin routes separate proposals, reporting and access", async () => {
  const gateway = (await import("../gateway.mjs")).default;
  const env = { ENABLED:"false", TURNSTILE_SECRET:"hidden-credential", TURNSTILE_SITE_KEY:"example-site-key" };
  const get = (path, method = "GET") => gateway.fetch(new Request("https://chayrung.vn"+path, { method }),env);
  for (const lang of ["vi","en"]) {
    const res = await get("/dong-hanh?lang="+lang);
    assert.equal(res.status,200);
    assert.match(res.headers.get("content-security-policy"), /frame-ancestors 'none'/);
    const html = await res.text();
    assert.ok(html.includes('<html lang="'+lang+'">'));
    assert.equal(html.match(/<article>/g).length,3);
    assert.doesNotMatch(html, /hidden-credential|<script/);
    for (const [id,price] of [["community",30],["development",100],["strategic",250]]) {
      assert.ok(html.includes("tier="+id+"#apply"));
      assert.ok(html.includes('class="price">'+price+" "));
      const form = await (await get("/mcp?lang="+lang+"&tier="+id)).text();
      assert.match(form, /value="sponsor" selected/);
      assert.match(form, /<textarea [^>]*>[^<]*2027\.<\/textarea>/);
      assert.doesNotMatch(form, /hidden-credential/);
      new Function(form.match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)[1]);
    }
  }
  const unknown = await (await get("/mcp?tier=inject-me")).text();
  assert.doesNotMatch(unknown,/inject-me|value="sponsor" selected/);
  assert.equal((await get("/dong-hanh","POST")).status,405);
  assert.equal((await get("/dong-hanh","HEAD")).body,null);
  const locked = await get("/api/ops/partners?view=shadow");
  assert.ok([401,403,503].includes(locked.status));
  assert.doesNotMatch(await locked.text(),/samples|provinces|campaign/);
  const page = await (await import("../console.mjs")).consolePage().text();
  new Function(page.match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)[1]);
});
