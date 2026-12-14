// Run from pipeline/. Publish immutable dependencies before exposing any new HTML.
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { createHash } from "node:crypto";

const root=fileURLToPath(new URL("../",import.meta.url));
const dist=resolve(root,"../web/dist");
const args=process.argv.slice(2);
const archiveOnly=args[0]==="--archive-only";
const verifyOnly=args[0]==="--verify-only";
const dry=args.includes("--dry-run");
const types={js:"text/javascript",mjs:"text/javascript",css:"text/css",woff2:"font/woff2"};
function wrangler(argv,quiet=false){
  return new Promise((ok,fail)=>{
    const child=spawn(process.execPath,[resolve(root,"node_modules/wrangler/bin/wrangler.js"),...argv],{
      cwd:root,windowsHide:true,stdio:quiet?["ignore","ignore","inherit"]:"inherit",
      env:{...process.env,WRANGLER_SEND_METRICS:"false"}
    });
    child.on("error",fail);
    child.on("exit",code=>code===0?ok():fail(Error("Wrangler failed ("+code+"): "+argv.slice(0,4).join(" "))));
  });
}
const entries=await readdir(resolve(dist,"assets"),{withFileTypes:true});
const files=entries.filter(e=>e.isFile()).map(e=>e.name);
const shell=await readFile(resolve(dist,"index.html"),"utf8");
if(!files.some(name=>name.endsWith(".js")&&shell.includes("/assets/"+name)))throw Error("Missing Vite release. Build web first.");
for(const name of files)if(!/^[a-zA-Z0-9_.-]+-[a-zA-Z0-9_-]{8}\.(js|mjs|css|woff2)$/.test(name))throw Error("Unexpected public asset: "+name);
async function digest(name){
  return createHash("sha256").update(await readFile(resolve(dist,"assets",name))).digest("hex");
}
if(!dry){
  const snapshot=await Promise.all(files.map(digest));
  const pending=files.slice();
  let done=0;
  async function upload(){
    while(pending.length){
      const name=pending.pop();
      const argv=["r2","object","put","vn-wildfire-assets/web-releases/v1/"+name,"--remote","--file",resolve(dist,"assets",name),"--content-type",types[name.split(".").pop()]];
      try{await wrangler(argv,true)}catch{await wrangler(argv,true)}
      if(++done%10===0 || done===files.length)console.log("Release assets available:",done,"/",files.length);
    }
  }
  if(!verifyOnly)await Promise.all(Array.from({length:4},upload));
  // Probe the currently serving release before exposing HTML referencing new
  // chunks. The release must work even when it reaches an older edge first.
  const checks=files.map((name,i)=>({name,hash:snapshot[i]}));
  async function verify(){
    while(checks.length){
      const {name,hash}=checks.pop();
      for(let attempt=1;attempt<=3;attempt++){
        try{
          const response=await fetch("https://chayrung.vn/assets/"+name,{redirect:"error",signal:AbortSignal.timeout(20000)});
          const mime=response.headers.get("content-type")?.split(";")[0];
          const expected=types[name.split(".").pop()];
          const validType=mime===expected || (expected==="text/javascript" && mime==="application/javascript");
          if(response.status!==200 || !validType || createHash("sha256").update(new Uint8Array(await response.arrayBuffer())).digest("hex")!==hash)
            throw Error("Not ready: "+name+" ("+response.status+", "+mime+")");
          break;
        }catch(error){
          if(attempt===3)throw error;
          await new Promise(resolve=>setTimeout(resolve,attempt*1500));
        }
      }
    }
  }
  await Promise.all(Array.from({length:4},verify));
  console.log("Verified release file types and SHA-256:",files.length);
  const after=await Promise.all(files.map(digest));
  if(snapshot.some((hash,i)=>hash!==after[i])||shell!==await readFile(resolve(dist,"index.html"),"utf8"))throw Error("Build changed during release");
}
if(!archiveOnly&&!verifyOnly)await wrangler(["deploy",...args]);
