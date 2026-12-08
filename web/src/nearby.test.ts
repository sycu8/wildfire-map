import { test } from "node:test";
import assert from "node:assert/strict";
import { distanceKm, nearbyFires } from "./nearby.ts";
import type { FirePoint } from "./parse.ts";
const now=Date.parse("2026-12-08T12:00:00Z");
const point={lat:10,lon:106,accuracy:50};
const fire=(lat:number,time=new Date(now-1000).toISOString()):FirePoint=>({lat,lon:106,time,frp:20,confidence:"high",satellite:"VIIRS",provinceCode:""});
test("5 km distance and age boundary",()=>{
  assert.ok(distanceKm(point,fire(10.045))>5);
  assert.equal(nearbyFires(point,[fire(10.02),fire(10.06),fire(10.01,new Date(now-90000000).toISOString())],now).length,1);
});
test("GPS uncertainty and future detections",()=>{
  assert.equal(nearbyFires(point,[fire(10.045),fire(10.01,new Date(now+1000).toISOString())],now).length,1);
});
