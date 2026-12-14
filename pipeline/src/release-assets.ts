// Only versioned Vite files can read the public release archive. Never expose
// arbitrary R2 keys, user uploads or a directory listing through this route.
const assetPath = /^\/assets\/([A-Za-z0-9_.-]+-[A-Za-z0-9_-]{8}\.(js|mjs|css|woff2))$/;
const mime:Record<string,string> = {
  js:"text/javascript", mjs:"text/javascript", css:"text/css", woff2:"font/woff2"
};
type Web = {fetch(request:Request):Promise<Response>};
type Archive = {get(key:string):Promise<{body:ReadableStream;httpEtag:string}|null>};
export async function releaseAsset(request:Request, web:Web, archive?:Archive):Promise<Response|null> {
  const match=assetPath.exec(new URL(request.url).pathname);
  if(!match || (request.method!=="GET" && request.method!=="HEAD"))return null;
  const expected=mime[match[2]];
  let failed=false;
  try {
    const asset=await web.fetch(request);
    const type=asset.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
    if(asset.status===304 || (asset.ok && (type===expected ||
        (expected==="text/javascript" && type==="application/javascript"))))return asset;
    failed=asset.status>=500;
    await asset.body?.cancel();
  } catch { failed=true; }

  // During propagation an older Worker may already receive requests from new
  // HTML. Conversely a tab opened before deployment may still lazy-load old JS.
  const headers=new Headers({"X-Content-Type-Options":"nosniff"});
  try {
    const saved=await archive?.get("web-releases/v1/"+match[1]);
    if(saved){
      headers.set("Content-Type",expected);
      headers.set("Cache-Control","public, max-age=31536000, immutable");
      headers.set("ETag",saved.httpEtag);
      headers.set("X-FireTrace-Asset","archive");
      if(request.method==="HEAD")await saved.body.cancel();
      return new Response(request.method==="HEAD"?null:saved.body,{headers});
    }
  } catch { failed=true; }
  headers.set("Cache-Control","no-store");
  if(failed)headers.set("Retry-After","2");
  return new Response(null,{status:failed?503:404,headers});
}
