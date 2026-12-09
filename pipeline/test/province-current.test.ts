import assert from "node:assert/strict";
import test from "node:test";
import {parseCurrent, WEATHER_REFRESH_SECONDS} from "../src/weather/province-current.ts";
import {cacheSeconds} from "../src/api/handler.ts";
test("province weather validates time and physical bounds and uses 30 minute cache",()=>{
  const now=new Date("2026-12-09T00:00:00Z");
  const row={time:now.getTime()/1000,temperature_2m:0,relative_humidity_2m:70,wind_speed_10m:0,wind_direction_10m:0};
  assert.deepEqual(parseCurrent(row,now),{time:now.toISOString(),temperature:0,humidity:70,wind:0,direction:0});
  assert.equal(parseCurrent({...row,time:row.time-86400},now),null);
  assert.equal(parseCurrent({...row,relative_humidity_2m:101},now),null);
  assert.equal(cacheSeconds("/api/tinh/lang-son/weather"),WEATHER_REFRESH_SECONDS);
  assert.equal(WEATHER_REFRESH_SECONDS,1800);
});
