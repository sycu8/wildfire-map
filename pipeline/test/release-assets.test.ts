import {it,expect,vi} from "vitest";
import {releaseAsset} from "../src/release-assets.ts";
const url="https://chayrung.vn/assets/overview-A9sX_p-m.js";
const web={fetch:async()=>new Response("<html>old</html>",{headers:{"Content-Type":"text/html","Cache-Control":"public,max-age=31536000,immutable"}})};
const archive={get:vi.fn(async (_key:string)=>({body:new Response("export default 1").body!,httpEtag:'"a"'}))};
it("keeps current files on WEB",async()=>{
 const get=vi.fn();
 const result=await releaseAsset(new Request(url),{fetch:async()=>new Response("current",{headers:{"Content-Type":"application/javascript; charset=utf-8"}})},{get});
 expect(await result?.text()).toBe("current");
 expect(get).not.toHaveBeenCalled();
});
it.each(["html","404","offline"])("serves exact release when WEB returns %s",async(kind)=>{
 const result=await releaseAsset(new Request(url+"?v=1"),kind==="html"?web:{fetch:async()=>{
   if(kind==="offline")throw Error();
   return new Response(null,{status:404});
 }},archive);
 expect(archive.get).toHaveBeenCalledWith("web-releases/v1/overview-A9sX_p-m.js");
 expect(result?.headers.get("content-type")).toBe("text/javascript");
 expect(await result?.text()).toBe("export default 1");
});
it("HEAD responses omit bytes and CSS uses its own MIME",async()=>{
 const result=await releaseAsset(new Request(url.replace(".js",".css"),{method:"HEAD"}),web,archive);
 expect(result?.headers.get("content-type")).toBe("text/css");
 expect(result?.body).toBeNull();
});
it("returns uncached errors for missing or unavailable files",async()=>{
 for(const code of [404,503]){
   const result=await releaseAsset(new Request(url),web,{get:async()=>{if(code===503)throw Error();return null}});
   expect(result?.status).toBe(code);
   expect(result?.headers.get("cache-control")).toBe("no-store");
   expect(result?.body).toBeNull();
 }
});
it("never looks up unrelated paths or writes",async()=>{
 const get=vi.fn();
 for(const path of ["private.json","%2F../secret","nested/file-A9sX_p-m.js","sw.js","index-A9sX_p-m.js.map"])
   expect(await releaseAsset(new Request("https://chayrung.vn/assets/"+path),web,{get})).toBeNull();
 expect(await releaseAsset(new Request(url,{method:"POST"}),web,{get})).toBeNull();
 expect(get).not.toHaveBeenCalled();
});
