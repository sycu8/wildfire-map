import test from "node:test";
import assert from "node:assert/strict";
import { fireEvidence } from "./fire-evidence.ts";
import { parseFireDetail } from "./parse.ts";
const point = {lat:10.3843,lon:104.766,time:"2024-04-28T07:25:00Z",frp:454.9,confidence:"100",satellite:"Aqua",verified:true};
test("a news match and confidence 100 never become a probability or confirmed pixel", () => {
  const detail = parseFireDetail({id:"one",sensor:"MODIS · Aqua",confidence:"100",forest_type_vi:"rừng cây",news:[{url:"https://example.com/report",summary:"Report"}]});
  const result = fireEvidence(point,detail,"vi");
  assert.match(result.assessment,/chưa xác nhận riêng pixel/);
  assert.match(result.explanation.join(" "),/454.9 MW/);
  assert.match(result.cautions.join(" "),/không phải xác suất/);
  assert.match(result.coords,/10.38430, 104.76600/);
  assert.ok(result.worldview?.includes("2024-04-28"));
});
test("unmatched, missing, loading and demo states remain explicit", () => {
  const detail = parseFireDetail({id:"one",news:[]});
  assert.match(fireEvidence(point,detail,"en").assessment,/not confirmed/);
  assert.match(fireEvidence(point,null,"vi","missing").assessment,/Chưa tải/);
  assert.match(fireEvidence(point,null,"vi","loading").assessment,/Đang tải/);
  assert.equal(fireEvidence(point,detail,"vi","demo").worldview,null);
});
test("missing and zero values are not replaced by invented evidence", () => {
  const result = fireEvidence({lat:1,lon:2,frp:0},null,"en");
  assert.match(result.explanation.join(" "),/0 MW/);
  assert.match(result.explanation.join(" "),/confidence is unavailable/);
  assert.equal(result.worldview,null);
  assert.equal(result.when,"Observation time unavailable");
});
test("NASA imagery date stays UTC while observation is presented in Vietnam time", () => {
  const result = fireEvidence({...point,time:"2024-05-01T18:25:00Z"},null,"en");
  assert.match(result.when,/2 May 2024/);
  assert.ok(result.worldview?.endsWith("2024-05-01"));
});
