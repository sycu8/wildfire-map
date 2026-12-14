import { test } from "node:test";
import assert from "node:assert/strict";
import { distanceKm, nearbyFires, nearbyZoom, rankHotspots, hotspotDistance } from "./nearby.ts";
import type { FirePoint } from "./parse.ts";
const now=Date.parse("2026-12-08T12:00:00Z");
const point={lat:10,lon:106,accuracy:50};
const fire=(lat:number,time=new Date(now-1000).toISOString()):FirePoint=>({lat,lon:106,time,frp:20,confidence:"high",satellite:"VIIRS",provinceCode:""});
test("picker ranks before rounding and falls back to newest when GPS is unavailable",()=>{
  const recent=fire(10.01002), older=fire(10.01001,new Date(now-60000).toISOString());
  const items=[recent,older];
  const ranked=rankHotspots(items,point);
  assert.deepEqual(ranked.map(r=>r.item),[older,recent]);
  assert.equal(hotspotDistance(ranked[0].km!,"vi"),hotspotDistance(ranked[1].km!,"vi"));
  assert.deepEqual(rankHotspots([older,recent],null).map(r=>r.item),items);
  assert.equal(rankHotspots(items,null)[0].km,null);
  assert.equal(rankHotspots([{...older,lat:recent.lat},recent],point)[0].item,recent);
  assert.equal(items[0],recent);
});
test("distances use local units and number formatting",()=>{
  assert.equal(hotspotDistance(0.2043,"vi"),"≈ 204 m");
  assert.equal(hotspotDistance(1,"vi"),"≈ 1 km");
  assert.equal(hotspotDistance(3.1576,"vi"),"≈ 3,16 km");
  assert.equal(hotspotDistance(3.1576,"en"),"≈ 3.16 km");
});
test("5 km ring fits the map on phones, tablets and desktop",()=>{
  for (const [width,height,lat] of [[320,380,10],[390,610,14],[790,320,21],[1100,800,23]]) {
    const zoom=nearbyZoom(lat,width,height);
    const diameter=512*2**zoom*10/(2*Math.PI*6371*Math.cos(lat*Math.PI/180));
    assert.ok(diameter <= Math.min(width-70,height-140));
    assert.ok(diameter > Math.min(width,height)*0.5);
  }
});
test("5 km distance and age boundary",()=>{
  assert.ok(distanceKm(point,fire(10.045))>5);
  assert.equal(nearbyFires(point,[fire(10.02),fire(10.06),fire(10.01,new Date(now-90000000).toISOString())],now).length,1);
});
test("GPS uncertainty and future detections",()=>{
  assert.equal(nearbyFires(point,[fire(10.045),fire(10.01,new Date(now+1000).toISOString())],now).length,1);
});

import {emptyHistory,invitations,pickInvite} from "./nearby-invite.ts";
const sample=[
  {...fire(10.001,new Date(now-7*3600000).toISOString()),id:"old"},
  {...fire(10.023),id:"near"},
  {...fire(10.025),id:"repeat"},
  {...fire(10.0449),id:"edge"},
  {...fire(10.001),id:"confirmed"}
];
const hits=nearbyFires(point,sample,now);
const eligible=new Map(sample.slice(0,-1).map(p=>[p.id,null]));
test("requests prefer fresh observations, group passes and never use GPS margin to invite",()=>{
  const groups=invitations(point,hits,eligible,now);
  assert.deepEqual(groups.map(g=>g.hit.fire.id),["near","old"]);
  assert.equal(groups[0].keys.length,2);
  assert.equal(invitations({...point,accuracy:501},hits,eligible,now).length,0);
  assert.equal(invitations(point,hits,new Map(),now).length,0);
  assert.equal(invitations(point,hits,eligible,now+86400000).length,0);
  const sameCase=new Map([...eligible.keys()].map(k=>[k,"case-test"]));
  assert.equal(invitations(point,hits,sameCase,now).length,1);
});
test("one request per group, successful reports, mute and daily cap",()=>{
  const choices=invitations(point,hits,eligible,now);
  const data=emptyHistory();
  data.sent.push({at:now,key:choices[0].keys[1]});
  assert.equal(pickInvite(choices,data,now)?.hit.fire.id,"old");
  data.seen.push({at:now,keys:choices[1].keys});
  assert.equal(pickInvite(choices,data,now),undefined);
  data.sent=[];data.until=now+1;
  assert.equal(pickInvite(choices,data,now),undefined);
  data.until=now;data.seen=Array(3).fill({at:now,keys:[]});
  assert.equal(pickInvite(choices,data,now),undefined);
});

import {nearbyPoints,inviteId} from "./nearby-invite.ts";
test("PCCCR keys coexist with numeric FIRMS IDs, deduplicate snapshots and follow late matches",()=>{
  const base={key:99,time:new Date(now-2000).toISOString(),satellite:"N20",province:"52",lat:10.003,lon:106};
  const other={...fire(10.032),id:"99"};
  const merged=nearbyPoints([other],[base,base]);
  assert.deepEqual(merged.map(inviteId),["99","pcccr:99"]);
  const allowed=new Map([["99",null],["pcccr:99",null]]);
  const groups=invitations(point,nearbyFires(point,merged,now),allowed,now);
  assert.equal(groups.length,2);
  const history=emptyHistory();
  history.seen.push({at:now,keys:groups[0].keys});
  const linked=nearbyPoints([other],[{...base,match:"99"}]);
  assert.equal(linked.length,1);
  const next=invitations(point,nearbyFires(point,linked,now),allowed,now);
  assert.equal(pickInvite(next,history,now),undefined);
  const filtered=nearbyPoints([],[{...base,match:"hidden"}]);
  assert.equal(filtered.length,1);
  assert.equal(inviteId(filtered[0]),"pcccr:99");
  assert.equal(filtered[0].id,undefined);
  assert.equal(invitations(point,nearbyFires(point,filtered,now),new Map(),now).length,0);
  const near=nearbyPoints([{...other,lat:10.004}],[base]);
  assert.equal(invitations(point,nearbyFires(point,near,now),allowed,now).length,1);
  assert.equal(invitations(point,nearbyFires(point,merged,now),allowed,now+86400001).length,0);
});
