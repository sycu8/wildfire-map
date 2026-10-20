import assert from "node:assert/strict";
import test from "node:test";
import { copy } from "./i18n.ts";

test("about methodology cites the 2017 paper and the holdout result", () => {
  assert.equal(copy.vi.aboutMethodTitle, "Phương pháp");
  assert.equal(copy.en.aboutMethodTitle, "Methodology");
  assert.match(copy.vi.aboutMethodCite, /Nguyễn Ngọc Thạch/);
  assert.match(copy.vi.aboutMethodCite, /10\.25073\/2588-1094\/vnuees\.4088/);
  assert.match(copy.en.aboutMethodCite, /10\.25073\/2588-1094\/vnuees\.4088/);
  assert.match(copy.vi.aboutMethodResult, /AUC 0\.461/);
  assert.match(copy.vi.aboutMethodResult, /AUC 0\.825/);
  assert.match(copy.en.aboutMethodResult, /worse than chance/);
  assert.match(copy.en.aboutMethodResult, /AUC 0\.825/);
  assert.doesNotMatch(copy.vi.aboutMethodTitle, /Cấp/);
  assert.equal(copy.vi.forecastTitle, "Chỉ số mô hình FWI");
  assert.equal(copy.en.forecastTitle, "FWI model index");
});
