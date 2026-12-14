import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { runInNewContext } from "node:vm";
test("only public geometry is eligible for normal HTTP caching",()=>{
  let handle:any;
  const origin="https://chayrung.vn";
  runInNewContext(readFileSync(new URL("../public/sw.js",import.meta.url),"utf8"),{
    self:{location:{origin},addEventListener:(type:string,cb:unknown)=>{if(type==="fetch")handle=cb;}},
    URL,fetch:(_:unknown,opts:{cache:string})=>opts.cache
  });
  const cache=(path:string,method="GET")=>{
    let policy="default";
    handle({request:{url:origin+path,method},respondWith:(value:string)=>{policy=value}});
    return policy;
  };
  assert.equal(cache("/api/provinces"),"default");
  assert.equal(cache("/api/pcccr/warnings/2026-12-14"),"default");
  for(const path of ["/api/detections","/api/ops/me","/api/reports","/api/provinces?x=1","/api/pcccr/passes/2026-12-14"])assert.equal(cache(path),"no-store");
  assert.equal(cache("/api/provinces","POST"),"no-store");
});
test("checklist cache is versioned and API reads are not stored", () => {
  const source = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
  assert.match(source, /firetrace-checklist-v\d+/);
  assert.match(source, /cache:\s*"no-store"/);
  assert.match(source, /\/api/);
  assert.equal(source.includes("cache.put"), false);
  assert.match(source, /"\/lam-gi"/);
  assert.equal(source.includes("lam-gi.html"), false);
});
