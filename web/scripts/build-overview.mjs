// Bake only the regional base at zoom 5. Boundaries, observations, labels and overlays remain live.
import {chromium} from "playwright";
import {createServer} from "vite";
import {writeFile} from "node:fs/promises";
const server=await createServer({server:{host:"127.0.0.1",port:4189,strictPort:true},logLevel:"error"});
await server.listen();
const browser=await chromium.launch({args:["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
try{
 const page=await browser.newPage({viewport:{width:2048,height:1152}});
 await page.route("**/regional.html",r=>r.fulfill({contentType:"text/html",body:'<style>*{margin:0}</style><div id="map" style="width:2048px;height:1152px"></div>'}));
 await page.goto("http://127.0.0.1:4189/regional.html");
 const data=await page.evaluate(async ()=>{
  const ml=await import("/node_modules/maplibre-gl/dist/maplibre-gl.mjs");
  const style=await (await fetch("https://tiles.openfreemap.org/styles/liberty")).json();
  style.layers=style.layers.filter(l=>l.type!=="symbol");
  const map=new ml.Map({container:"map",style,center:[108.6,15.4],zoom:5,interactive:false,attributionControl:false,canvasContextAttributes:{preserveDrawingBuffer:true},fadeDuration:0});
  return await new Promise((resolve,reject)=>{
   map.on("error",e=>reject(e.error));
   map.once("idle",()=>{resolve(map.getCanvas().toDataURL("image/webp",.87).split(",")[1]);map.remove()});
   setTimeout(()=>reject(Error("Tile timeout")),40000);
  })
 });
 const bytes=Buffer.from(data,"base64");if(bytes.length<8000)throw Error("Empty render");
 await writeFile("public/region-v1.webp",bytes);
 console.log("Regional map",bytes.length);
}finally{await browser.close();await server.close();}
