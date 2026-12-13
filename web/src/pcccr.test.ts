import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mergePoints,regionAt} from "./pcccr.ts";
test("PCCCR layer merges by id and never promotes a separate observation",()=>{
 const p={match:"a",key:201,lat:13.123,lon:108.123,satellite:"N20",time:"2026-12-13T00:01:00+07:00",province:"52"};
 const base={id:"a",lat:13.12316,lon:108.123,frp:3,provinceCode:"52"};
 assert.deepEqual(mergePoints([base],[p]),[{...base,pc:p,satellite:"N20"}]);
 const extra=mergePoints([],[p,p]);
 assert.equal(extra.length,1);assert.equal(extra[0].id,undefined);assert.equal(extra[0].verified,undefined);
 assert.equal(extra[0].frp,null);
});
test("only displays the warning at the point",()=>{
 const a={day:"2026-12-13",fetched:"",counts:{III:0,IV:0,V:1},regions:{type:"FeatureCollection" as const,features:[{type:"Feature" as const,properties:{id:1,level:"V" as const,name:"A",province:"B"},geometry:{type:"Polygon" as const,coordinates:[[[107,12],[109,12],[109,14],[107,14],[107,12]]]}}]}};
 assert.equal(regionAt(a,108,13),"A · B · V");assert.equal(regionAt(a,100,10),"");
});
