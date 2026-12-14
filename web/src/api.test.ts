import assert from "node:assert/strict";
import test from "node:test";
import { rangeFor } from "./parse.ts";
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

test("selected history requests one compact map in parallel with a bounded preview",async()=>{
 const previous=globalThis.fetch;
 const response=(x:unknown)=>new Response(JSON.stringify(x),{headers:{"Cache-Control":"no-store"}});
 let calls=0,limit="";
 globalThis.fetch=async input=>{
   const url=new URL(String(input),"https://example.org");
   if(url.pathname==="/api/heat"){
     calls++;
     assert.equal(url.searchParams.get("format"),"points");
     assert.equal(url.searchParams.get("filter"),"selected");
     return response({points:[[108,14,2,"one","52"],[109,13,4,"two","52"]]});
   }
   if(url.pathname==="/api/detections"){
     limit=url.searchParams.get("limit")!;
     return response({rows:[],total:2,truncated:true,cols:[]});
   }
   if(url.pathname==="/api/provinces")return response({type:"FeatureCollection",features:[]});
   return response({});
 };
 try{
   const result=await fetchBundle("5y",1,undefined,undefined,true,true);
   assert.equal(limit,"160");assert.equal(calls,1);
   assert.deepEqual(result.mapPoints?.map(x=>x.id),["one","two"]);
   assert.equal(result.total,2);assert.equal(result.heat,null);
 }finally{globalThis.fetch=previous}
});
test("the public history map uses real observations, splits large windows and never draws bin centres", async () => {
  const previous = globalThis.fetch;
  const response = (body: unknown, status=200) => new Response(JSON.stringify(body), {status,headers:{"Cache-Control":"no-store"}});
  let split = false;
  globalThis.fetch = async input => {
    const url = new URL(String(input), "https://example.org");
    if (url.pathname === "/api/detections") return response({cols:[],rows:[],truncated:true,total:2});
    if (url.pathname === "/api/provinces") return response({type:"FeatureCollection",features:[]});
    if (url.pathname !== "/api/heat") return response({});
    assert.equal(url.searchParams.get("format"),"points");
    if (!split) { split=true; return response({},413); }
    const from=url.searchParams.get("from")!;
    const range=rangeFor("1y");
    return response({points:(from===range.from || from===range.to.slice(0,4)+"-01-01") ? [[108.95428,14.21384,5.36,from,"52"]] : []});
  };
  try {
    const result = await fetchBundle("1y",1,undefined,undefined,false,true);
    assert.equal(result.heat,null);
    assert.equal(result.mapPoints?.length,2);
    assert.equal(result.mapPoints?.[0].lon,108.95428);
    assert.equal(result.mapPoints?.[0].lat,14.21384);
    assert.equal(new Set(result.mapPoints?.map(p=>p.id)).size,2);
  } finally { globalThis.fetch=previous; }
});

test("history publishes points before slow heat and retains aggregate totals", async () => {
  const previous = globalThis.fetch;
  const started: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const response = (body: unknown) => new Response(JSON.stringify(body), {headers: {"Cache-Control":"no-store"}});
  globalThis.fetch = async input => {
    const url = String(input);
    started.push(url);
    if (url.startsWith("/api/detections?")) {
      return response({cols:[], rows:[], total:9000, truncated:true});
    }
    if (url.startsWith("/api/heat?")) {
      await gate;
      return response({bins:[{lat:16,lon:108,count:9000,frp_sum:12,frp_max:4}]});
    }
    if (url === "/api/provinces") return response({type:"FeatureCollection",features:[]});
    return response({});
  };
  try {
    let preview!: () => void;
    const painted = new Promise<void>(resolve => { preview = resolve; });
    const load = fetchBundle("1y", 1, bundle => {
      assert.equal(bundle.heat, null);
      assert.equal(bundle.total, 9000);
      preview();
    });
    await painted;
    assert.ok(started.some(url => url.startsWith("/api/heat?")));
    release();
    const result = await load;
    assert.equal(result.total, 9000);
    assert.equal(result.truncated, true);
    assert.equal(result.heat?.[0]?.count, 9000);
  } finally {
    release();
    globalThis.fetch = previous;
  }
});

test("a transient detection error is retried once and never cached as an empty map", async () => {
  const previous = globalThis.fetch;
  let attempts = 0;
  const response = (body: unknown) => new Response(JSON.stringify(body), {headers:{"Cache-Control":"no-store"}});
  globalThis.fetch = async input => {
    const url = String(input);
    if (url.startsWith("/api/detections?")) {
      if (++attempts === 1) return new Response("busy", {status:503});
      return response({cols:[], rows:[], total:0});
    }
    if (url === "/api/provinces") return response({type:"FeatureCollection",features:[]});
    return response({});
  };
  try { const result = await fetchBundle("7d"); assert.equal(attempts, 2); assert.equal(result.total, 0); }
  finally { globalThis.fetch = previous; }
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
