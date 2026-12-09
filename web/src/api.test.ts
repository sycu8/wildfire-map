import assert from "node:assert/strict";
import test from "node:test";
import { fetchBundle, nextSoftDelay } from "./api.ts";

test("stats retries wait 2, 4, 8, 16 seconds, then 60 or Retry-After", () => {
  assert.equal(nextSoftDelay(0, 30_000), 2_000);
  assert.equal(nextSoftDelay(1, 30_000), 4_000);
  assert.equal(nextSoftDelay(2, 30_000), 8_000);
  assert.equal(nextSoftDelay(3, 30_000), 16_000);
  assert.equal(nextSoftDelay(4, null), 60_000);
  assert.equal(nextSoftDelay(4, 0), 60_000);
  assert.equal(nextSoftDelay(5, 30_000), 30_000);
  assert.equal(nextSoftDelay(5, 120_000), 120_000);
});

test("map publishes before slow statistics and period revisits reuse successful responses", async () => {
  const previous = globalThis.fetch;
  const urls: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const response = (body: unknown) => new Response(JSON.stringify(body), {headers: {"Cache-Control":"public, max-age=300"}});
  globalThis.fetch = async (input) => {
    const url = String(input);
    urls.push(url);
    if (url.startsWith("/api/stats?")) { await gate; return response({}); }
    if (url === "/api/provinces") return response({type:"FeatureCollection",features:[]});
    if (url === "/api/meta") return response({freshness:{}});
    return response({cols:[], rows:[], total:0});
  };
  try {
    let preview!: () => void;
    const painted = new Promise<void>(resolve => { preview = resolve; });
    const load = fetchBundle("24h", 1, bundle => {
      assert.equal(bundle.statsLive, false);
      assert.equal(bundle.total, 0);
      preview();
    }, new AbortController().signal);
    await painted;
    release();
    const complete = await load;
    assert.equal(complete.statsLive, true);
    assert.equal(urls.length, 4);
    await fetchBundle("24h");
    assert.equal(urls.length, 4);
    await fetchBundle("30d");
    assert.equal(urls.length, 6);
  } finally {
    release();
    globalThis.fetch = previous;
  }
});
