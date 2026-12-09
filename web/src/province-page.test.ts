import assert from "node:assert/strict";
import test from "node:test";
import { profileHtml, profileSlugs } from "./province-profile.ts";
import { parseProvincePage, parseCurrentWeather } from "./province-page.ts";

const page = {
  slug: "da-nang",
  code: "48",
  name_vi: "Đà Nẵng",
  name_en: "Da Nang",
  full_name_vi: "Thành phố Đà Nẵng",
  full_name_en: "Da Nang City",
  parent_province: null,
  note_vi: null,
  note_en: null,
  center: [108.2, 16.07],
  zoom: 8,
  geometry: null,
  disclaimer: {
    vi: "Điểm nhiệt không phải đám cháy đã xác nhận",
    en: "A hotspot is not a confirmed fire",
  },
  stats: {
    days_7: { from: "2026-10-12", to: "2026-10-18", count: 2, frp_sum: 3, frp_max: 2 },
    days_30: { from: "2026-09-19", to: "2026-10-18", count: 5, frp_sum: 9, frp_max: 4 },
  },
  hotspots: [
    {
      lat: 16.1,
      lon: 108.2,
      frp: 1.5,
      confidence: "nominal",
      satellite: "VIIRS",
      acq_datetime_utc: "2026-10-17T00:00:00Z",
    },
  ],
  notices: [
    {
      title_vi: "Thông báo",
      title_en: "Notice",
      body_vi: "Nội dung",
      body_en: "Body",
      source_url: "https://example.com/notice",
      source_name: "Example",
      published_at: "2026-10-01",
    },
  ],
  front_matter: { updated: "2026-10-18T00:00:00Z" },
};

test("province page keeps the bilingual disclaimer", () => {
  const parsed = parseProvincePage(page);
  assert.ok(parsed);
  assert.equal(parsed.slug, "da-nang");
  assert.equal(parsed.days7.count, 2);
  assert.equal(parsed.days30.count, 5);
  assert.equal(parsed.hotspots.length, 1);
  assert.equal(parsed.notices[0]?.sourceUrl, "https://example.com/notice");
  assert.equal(parsed.updated, "2026-10-18T00:00:00Z");
});

test("a changed disclaimer is rejected", () => {
  const broken = {
    ...page,
    disclaimer: { vi: "Điểm nhiệt không phải đám cháy đã xác nhận", en: "maybe a fire" },
  };
  assert.equal(parseProvincePage(broken), null);
});

test("all 34 province profiles have distinct geographic content and bilingual climate",()=>{
  assert.equal(new Set(profileSlugs).size,34);
  for(const slug of profileSlugs){
    assert.match(profileHtml(slug,"vi"),/HỒ SƠ ĐỊA PHƯƠNG/);
    assert.match(profileHtml(slug,"en","details"),/Climate and monsoons/);
    assert.match(profileHtml(slug,"vi"),/Tổng diện tích rừng/);
  }
  assert.match(profileHtml("lang-son","vi","details"),/Biên phòng Chi Ma/);
  assert.match(profileHtml("thai-nguyen","en","details"),/Forest fire history/);
  assert.doesNotMatch(profileHtml("da-nang","vi","details"),/Lịch sử cháy rừng/);
});
test("weather keeps genuine zero values and rejects invalid data",()=>{
  const valid={time:"2026-12-09T00:00:00Z",temperature:0,humidity:80,wind:0,direction:0};
  assert.deepEqual(parseCurrentWeather(valid),valid);
  assert.equal(parseCurrentWeather({...valid,humidity:101}),null);
  assert.equal(parseCurrentWeather({...valid,wind:null}),null);
});
