// Run manually from pipeline/. Never schedule the historical export.
import fs from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
const folder='../web/output/forest-audit/pcccr-weeks/';
fs.mkdirSync(folder,{recursive:true});
const DAY=86400000, iso=t=>new Date(t).toISOString().slice(0,10);
const today=iso(Date.now()+7*3600000);
const cutoff=Date.parse(process.argv[2]||today);
if(!Number.isFinite(cutoff)||cutoff>Date.parse(today))throw Error('Invalid end date');
const log=folder+'runs.ndjson';
const done=new Set((fs.existsSync(log)?fs.readFileSync(log,'utf8'):'').trim().split('\n').filter(Boolean).map(JSON.parse)
  .filter(x=>x.status===204||x.status===200&&fs.existsSync(folder+x.file)).map(x=>x.from+'_'+x.to));
let errors=0,i=0;
for(let t=cutoff;t>=Date.parse('2021-01-01');t-=7*DAY){
  const from=iso(Math.max(t-6*DAY,Date.parse('2021-01-01'))),to=iso(t),file=from+'_'+to+'.xlsx';
  if(done.has(from+'_'+to))continue;
  let status=0,bytes=0,message='';
  try{
    const r=await fetch('https://v2.pcccr.vn/watch-api/api/firepoints/export',{
      method:'POST',redirect:'error',headers:{'content-type':'application/json'},
      body:JSON.stringify({pid:'',cid:'',date:from+'T00:00:00',dateTo:to+'T23:59:59',inForest:true}),
      signal:AbortSignal.timeout(55000)
    });
    status=r.status;
    if(status===200){
      const body=Buffer.from(await r.arrayBuffer());
      if(body.toString('ascii',0,2)!=='PK'){status=-1;throw Error('Unexpected content')}
      bytes=body.length;
      fs.writeFileSync(folder+file,body);
    }else await r.body?.cancel();
  }catch(e){message=e.message;if(status===200)status=0}
  const entry={from,to,status,bytes,file,message,at:new Date().toISOString()};
  fs.appendFileSync(log,JSON.stringify(entry)+'\n');
  if(status!==204||i++%25===0)console.log(from,to,status,bytes);
  errors=[200,204].includes(status)?0:errors+1;
  if([401,403,429].includes(status)||errors>=3)throw Error('Paused after upstream refusal or repeated errors');
  await wait(errors?3500:950);
}
