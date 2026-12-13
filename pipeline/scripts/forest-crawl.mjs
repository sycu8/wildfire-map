// Offline archive scan. Run from pipeline with node --import tsx scripts/forest-crawl.mjs
import fs from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
import { robotsDecision } from "../src/news/robots.ts";
import { NEWS_FETCH_HEADERS } from "../src/news/feeds.ts";
const out="../web/output/forest-audit";
fs.mkdirSync(out,{recursive:true});
const now=new Date(Date.now()+7*36e5).toISOString().slice(0,10);
const origins=["baohatinh.vn","baoquangninh.vn","nhandan.vn","baogialai.com.vn","baolaocai.vn","www.vietnamplus.vn","vnforest.gov.vn","vov.vn"];
const key=url=>createHash("sha256").update(url).digest("hex").slice(0,24);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const locs=t=>Array.from(t.matchAll(/<loc>(https:[^<]+)<\/loc>/g),m=>m[1]);
const wanted=/chay-(?:lon-)?(?:rung|doi|thuc-bi|vuon-quoc-gia)|chay-\d+[^/]{0,32}-rung|rung-[^/]{0,35}(?:boc-chay|bi-chay|bung-chay)|lua-thieu-[^/]{0,35}rung|cuu-rung|chay-tai-rung|chay-o-rung/;
const avoid=/nguy-co|canh-bao|phong-chong|tang-cuong|phong-chay|phong-ngua|dien-tap|chu-dong|bien-phap|tap-huan|tai-my-|tai-hy-lap|canada|australia|california|tai-tho-nhi-ky|tai-tay-ban-nha|han-quoc|tai-phap|tai-bo-dao-nha|amazon|tai-nga|tai-italy|tai-trung-quoc/;
async function scan(host){
 const home="https://"+host, file=out+"/"+host+".json", state=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,"utf8")):{lists:{},pages:{},errors:[]};
 const save=()=>fs.writeFileSync(file,JSON.stringify(state));
 let last=0,robots="";
 async function read(url){
   const u=new URL(url); if(u.origin!==home)throw Error("origin");
   const rule=robotsDecision(robots,u);
   if(!rule.allow)throw Error("robots");
   await sleep(Math.max(0,last+(host==="vov.vn"?20000:Math.max(1600,rule.delayMs))-Date.now()));
   last=Date.now();
   const {stdout}=await promisify(execFile)("curl.exe",["--max-time","35","--fail","--silent","--show-error","--compressed","-A",NEWS_FETCH_HEADERS["user-agent"],url],{maxBuffer:45*1024*1024,encoding:"utf8",windowsHide:true});
   if(!stdout.trim())throw Error("empty");return stdout;
 }
 robots=await read(home+"/robots.txt");
 let lists=host==="vov.vn"?[home+"/sitemap-xa-hoi.xml"]:host==="vnforest.gov.vn"?[home+"/wp-sitemap-posts-post-1.xml"]:locs(await read(home+"/sitemap.xml")).filter(url=>/news-20(2[1-9])-\d+\.xml$/.test(url)&&url.startsWith(home+"/")&&url.match(/news-(\d+)-(\d+)/)[1]<=now.slice(0,4));
 lists.sort((a,b)=>Number(b.match(/-(\d+)\.xml$/)?.[1]??0)-Number(a.match(/-(\d+)\.xml$/)?.[1]??0));
 for(const url of lists){
   if(state.lists[url]&&!url.includes(now.slice(0,7).replace("-0","-"))&&lists.length>1)continue;
   try{const t=await read(url),links=locs(t);if(!links.length)throw Error("no URLs");
    state.lists[url]={count:links.length,links:links.filter(l=>l.startsWith(home+"/")&&(host==="vnforest.gov.vn"?/chay-rung|phong-chay|chua-chay|kiem-lam.*chay/.test(l):wanted.test(l)&&!avoid.test(l)))};
    if(host==="vov.vn")fs.writeFileSync(out+"/vov-index.json",JSON.stringify(t.split("<url>").filter(x=>wanted.test(x.split("</loc>")[0])).map(x=>x.split("</url>")[0].slice(0,2000))));
   }catch(e){state.errors.push([url,e.message.slice(0,65)])}save()
 }
 const urls=[...new Set(Object.values(state.lists).flatMap(l=>l.links))];
 console.log(host,lists.length,urls.length);
 for(const url of urls){
   if(state.pages[url])continue;
   try{const html=await read(url);if(!/<h1/i.test(html))throw Error("no headline");
   const name=key(url)+".html";fs.writeFileSync(out+"/"+name,html);state.pages[url]=name;
   }catch(e){state.errors.push([url,e.message.slice(0,65)])}
   save()
 }
 console.log(host,"done",Object.keys(state.pages).length)
}
await Promise.all(origins.filter(h=>!process.argv[2]||process.argv.slice(2).includes(h)).map(h=>scan(h).catch(e=>console.log(h,e.message.slice(0,110)))));
