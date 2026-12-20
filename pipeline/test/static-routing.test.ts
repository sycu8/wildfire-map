import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { unstable_readConfig } from "wrangler";
import { expect, it } from "vitest";
import { fixturePath } from "./helpers.ts";

it("serves current bundles directly and sends missing bundles, HTML and protected URLs to the Worker",async()=>{
  const config=unstable_readConfig({config:fixturePath("wrangler.jsonc")});
  const directory=mkdtempSync(join(tmpdir(),"firetrace-web-"));
  const files=["assets/map-A1234567.js","index.html","lam-gi.html","api/ops/example.json","kiem-lam/test.js"];
  for(const name of files){
    const path=join(directory,name);
    mkdirSync(join(path,".."),{recursive:true});
    writeFileSync(path,"static");
  }
  const mf=new Miniflare(convertV4MiniflareOptions({
    name:"routing-test",modules:true,compatibilityDate:config.compatibility_date,
    script:'export default {fetch(){return new Response("worker")}}',
    assets:{directory,binding:"WEB",routerConfig:{has_user_worker:true},
      assetConfig:{not_found_handling:"none"},run_worker_first:config.assets?.run_worker_first},
  }));
  try{
    const read=async(path:string)=>(await mf.dispatchFetch("https://chayrung.vn"+path)).text();
    expect(await read("/assets/map-A1234567.js")).toBe("static");
    for(const path of ["/assets/previous-A1234567.js","/","/index.html","/lam-gi","/lam-gi.html",
        "/api/ops/example.json","/kiem-lam/test.js","/tinh/gia-lai","/nonexistent"]){
      expect(await read(path),path).toBe("worker");
    }
  }finally{
    await mf.dispose();
    rmSync(directory,{recursive:true,force:true});
  }
},30000);
