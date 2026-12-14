// Run with node --import tsx scripts/weather-local.mjs in pipeline.
import { gfsCycle,gfsFilterUrl,gfsRequestHeaders,parseGfsSubset } from "../src/weather/gfs.ts";
import {spawnSync} from "node:child_process";
import {mkdirSync,readFileSync,writeFileSync,existsSync,readdirSync,mkdtempSync,rmSync} from "node:fs";
import {resolve,join} from "node:path";
import {tmpdir} from "node:os";
delete process.env.CLOUDFLARE_API_TOKEN;
delete process.env.CF_API_TOKEN;
const state=resolve(".wrangler/weather");
mkdirSync(state,{recursive:true});
const temp=mkdtempSync(join(tmpdir(),"firetrace-weather-"));
function run(bin,...args){
  const result=spawnSync(bin,args,{stdio:"inherit",windowsHide:true,timeout:2700000});
  if(result.status!==0)throw new Error("Weather step failed: "+(result.error?.message??result.status));
}
function put(key,file){
  run(process.execPath,"node_modules/wrangler/bin/wrangler.js","r2","object","put","vn-wildfire-assets/weather/"+key,"--remote","--file",file,"--content-type",key.endsWith(".json")?"application/json":"application/octet-stream");
}
const date=d=>d.toISOString().slice(0,10);
const today=date(new Date(Date.now()+7*3600000));
const issue=date(new Date(Date.now()-8*3600000)).replaceAll("-","");
async function gfs(){
  const cycle=gfsCycle(new Date());
  const key=cycle.date+"-"+cycle.hour;
  const marker=join(state,"gfs");
  if(existsSync(marker)&&readFileSync(marker,"utf8")===key)return;
  const response=await fetch(gfsFilterUrl(cycle),{headers:gfsRequestHeaders(),signal:AbortSignal.timeout(90000)});
  if(!response.ok)throw Error("GFS "+response.status);
  const bytes=new Uint8Array(await response.arrayBuffer());
  if(!parseGfsSubset(bytes)?.sample(14,108))throw Error("Missing GFS fields");
  const file=join(temp,"gfs.grib2");
  writeFileSync(file,bytes);
  put("gfs/"+key+".grib2",file);
  writeFileSync(marker,key);
}
function ecmwf(){
  const marker=join(state,"ifs");
  if(existsSync(marker)&&readFileSync(marker,"utf8")>=issue)return;
  const input=process.argv[2]||join(temp,"input");
  if(!process.argv[2]){
    process.env.FWI_OPEN_DATA_OUT=input;
    process.env.ECMWF_RUN_DATE=issue;
    run(".venv-weather/Scripts/python.exe","scripts/decode_opendata.py");
  }else if(!input.endsWith(issue))throw Error("Unexpected issue");
  run(process.execPath,"node_modules/tsx/dist/cli.mjs","scripts/fwi-open-data.ts","--input",input,"--out",join(temp,"out"));
  const folder=join(temp,"out/r2/weather/noon");
  const files=readdirSync(folder).filter(x=>/^\d{4}-\d\d-\d\d\.json$/.test(x)&&x.slice(0,10)>=today);
  // A 00Z issue cannot cover the preceding 24 h of rain at today's local noon.
  // Keep today's validated grid from the previous cycle and check the next five days.
  const offset=issue===today.replaceAll("-","")&&!files.includes(today+".json")?1:0;
  if(offset){
    const saved=join(temp,"today.json");
    run(process.execPath,"node_modules/wrangler/bin/wrangler.js","r2","object","get",
      "vn-wildfire-assets/weather/noon/"+today+".json","--remote","--file",saved);
    const grid=JSON.parse(readFileSync(saved,"utf8"));
    if(grid.date!==today||!Array.isArray(grid.cells)||grid.cells.length<400)throw Error("Missing current noon grid");
  }
  for(let i=offset;i<offset+5;i++){
    const required=date(new Date(Date.parse(today+"T00:00:00Z")+i*86400000));
    if(!files.includes(required+".json"))throw Error("Incomplete IFS date "+required);
  }
  for(const file of files){
    const grid=JSON.parse(readFileSync(join(folder,file),"utf8"));
    if(grid.date!==file.slice(0,10)||grid.cells.length<400)throw Error("Sparse grid "+file+" "+grid.cells.length);
  }
  for(const file of files){
    const count=JSON.parse(readFileSync(join(folder,file),"utf8")).cells.length;
    if(count<544){
      const previous=join(temp,"previous-"+file);
      const read=spawnSync(process.execPath,["node_modules/wrangler/bin/wrangler.js","r2","object","get","vn-wildfire-assets/weather/noon/"+file,"--remote","--file",previous],{encoding:"utf8",windowsHide:true});
      if(read.status===0){
        const n=JSON.parse(readFileSync(previous,"utf8")).cells.length;
        console.log(file,"previous",n,"current",count);
        if(n>count)continue;
      }else if(!/does not exist|not found|NoSuchKey/i.test(read.stderr+read.stdout))throw Error("Unable to compare existing noon grid");
    }
    put("noon/"+file,join(folder,file));
  }
  writeFileSync(marker,issue);
}
try{
  try{await gfs()}catch(error){console.error(error);process.exitCode=1}
  if(process.argv[2]!=="--gfs")ecmwf();
}finally{
  // Only this invocation's fresh, randomly named scratch folder.
  rmSync(temp,{recursive:true,force:true});
}
