import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mergePoints,regionAt} from "./pcccr.ts";
test("PCCCR layer merges by id and never promotes a separate observation",()=>{
 const p={match:"a",key:201,lat:13.123,lon:108.123,satellite:"N20",time:"2026-12-13T00:01:00+07:00",province:"52"};
 const base={id:"a",lat:13.12316,lon:108.123,frp:3,provinceCode:"52"};
 assert.deepEqual(mergePoints([base],[p]),[{...base,pc:p,satellite:"N20",lat:p.lat,lon:p.lon,time:p.time}]);
 const extra=mergePoints([],[p,p]);
 assert.equal(extra.length,1);assert.equal(extra[0].id,undefined);assert.equal(extra[0].verified,undefined);
 assert.equal(extra[0].frp,null);
});
test("only displays the warning at the point",()=>{
 const a={day:"2026-12-13",fetched:"",counts:{III:0,IV:0,V:1},regions:{type:"FeatureCollection" as const,features:[{type:"Feature" as const,properties:{id:1,level:"V" as const,name:"A",province:"B"},geometry:{type:"Polygon" as const,coordinates:[[[107,12],[109,12],[109,14],[107,14],[107,12]]]}}]}};
 assert.equal(regionAt(a,108,13),"A · B · V");assert.equal(regionAt(a,100,10),"");
});

import {groupObservations} from "./map/clusters.ts";
test("cluster counts preserve observations, leave incidents separate and restore precise coordinates",()=>{
 const points=[{id:"a",lon:108.1,lat:13.12,frp:null,provinceCode:"52"},{id:"b",lon:108.2,lat:13.123,frp:3,provinceCode:"52"}];
 const incident={...points[0],incidentId:"case-1"};
 const input=[...points,incident],project=(x:number,y:number)=>[x,y];
 const overview=groupObservations(input,5,320,420,project);
 assert.equal(overview.groups[0].count,2);
 assert.deepEqual(overview.singles,[incident]);
 assert.deepEqual(groupObservations(input,10,320,420,project).singles,input);
 assert.equal(input[0].lon,108.1);
});

test("detail picker preserves distinct observations, never merges cases and splits on zoom",()=>{
 const points=[25,26,26,77].map((lon,i)=>({lat:20,lon,frp:null,id:String(i),provinceCode:"52"}));
 const incident={...points[0],incidentId:"case-1"};
 const input=[...points,incident];
 const close=groupObservations(input,11,320,500,(x,y)=>[x,y],true);
 assert.deepEqual(close.groups[0].members,points.slice(0,3));
 assert.deepEqual(close.singles,[incident,points[3]]);
 const zoomed=groupObservations(input,15,320,500,(x,y)=>[(x-25)*60,y],true);
 assert.deepEqual(zoomed.groups[0].members,points.slice(1,3));
 assert.deepEqual(zoomed.singles,[incident,points[0]]);
 assert.equal(points[0].lon,25);
});

test("counts on opposite sides of cell edges never cover each other",()=>{
 const points=[43,44,47,49,84,96,97,145,147].map((lon,i)=>({lat:20,lon,frp:null,id:String(i),provinceCode:"52"}));
 const {groups,singles}=groupObservations(points,5,320,500,(x,y)=>[x,y]);
 assert.equal(groups.reduce((n,g)=>n+g.count,0)+singles.length,points.length);
 for(const a of groups)for(const b of groups)if(a!==b)assert.ok(Math.abs(a.x-b.x)>=39);
});
