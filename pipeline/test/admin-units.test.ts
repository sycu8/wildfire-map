import { describe, expect, it } from "vitest";
import { communeEnglish, districtEnglish, isUrbanAdminUnit, plainVi, urbanUnitKept } from "../src/admin/units.ts";

describe("admin unit names", () => {
  it("writes a commune and an old district in plain language", () => {
    expect(plainVi("Phường Cẩm Lệ")).toBe("phường Cẩm Lệ");
    expect(plainVi("Đặc khu Hoàng Sa")).toBe("đặc khu Hoàng Sa");
    expect(communeEnglish("Xã Hòa Long", null, "xa")).toBe("Hòa Long commune");
    expect(communeEnglish("Phường Hòa Cường", "Hoa Cuong", "phuong")).toBe("Hoa Cuong ward");
    expect(communeEnglish("Phường Cẩm Lệ", "Cẩm Lệ Ward", "phuong")).toBe("Cẩm Lệ Ward");
    expect(districtEnglish("Huyện Vị Xuyên", null, "huyen")).toBe("Vị Xuyên district");
    expect(districtEnglish("Thị trấn Sa Pa", "Sa Pa", "thi_tran")).toBe("Sa Pa township");
  });

  it("drops an urban unit unless the pixel is forest and news-verified", () => {
    expect(isUrbanAdminUnit("phuong", null)).toBe(true);
    expect(isUrbanAdminUnit("xa", "thi_tran")).toBe(true);
    expect(isUrbanAdminUnit("xa", "thanh_pho")).toBe(true);
    expect(isUrbanAdminUnit("xa", "huyen")).toBe(false);
    expect(isUrbanAdminUnit("dac_khu", null)).toBe(false);
    expect(isUrbanAdminUnit("xa", null)).toBe(false);
    expect(urbanUnitKept(10, true)).toBe(true);
    expect(urbanUnitKept(95, true)).toBe(true);
    expect(urbanUnitKept(10, false)).toBe(false);
    expect(urbanUnitKept(40, true)).toBe(false);
    expect(urbanUnitKept(null, true)).toBe(false);
  });
});
