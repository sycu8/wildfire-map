import {expect,it} from "vitest";
import {parseCurrent, WEATHER_REFRESH_SECONDS} from "../src/weather/province-current.ts";
import {cacheSeconds} from "../src/api/handler.ts";
it("province weather validates time and physical bounds and uses 30 minute cache",()=>{
  const now=new Date("2026-12-09T00:00:00Z");
  const row={time:now.getTime()/1000,temperature_2m:0,relative_humidity_2m:70,wind_speed_10m:0,wind_direction_10m:0};
  expect(parseCurrent(row,now)).toEqual({time:now.toISOString(),temperature:0,humidity:70,wind:0,direction:0});
  expect(parseCurrent({...row,time:row.time-86400},now)).toBeNull();
  expect(parseCurrent({...row,relative_humidity_2m:101},now)).toBeNull();
  expect(cacheSeconds("/api/tinh/lang-son/weather")).toBe(WEATHER_REFRESH_SECONDS);
  expect(WEATHER_REFRESH_SECONDS).toBe(1800);
});