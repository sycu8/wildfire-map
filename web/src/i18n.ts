export type Lang = "vi" | "en";

export const copy = {
  vi: {
    subtitle: "Điểm nóng vệ tinh",
    skip: "Tới bản đồ",
    satellite: "Vệ tinh",
    artistic: "Nghệ thuật",
    flat: "Phẳng",
    relief: "3D",
    h24: "24 giờ",
    d7: "7 ngày",
    d30: "30 ngày",
    y1: "1 năm",
    demoLong: "Dữ liệu minh hoạ",
    demoShort: "Minh hoạ",
    updated: "Cập nhật",
    firms:
      "Điểm FIRMS là điểm nóng vệ tinh phát hiện nhiệt, không phải cháy đã được xác nhận.",
    loading: "Đang tải dữ liệu…",
    empty: "Không có điểm nóng trong khoảng thời gian này.",
    error: "Không tải được dữ liệu. Kiểm tra kết nối và thử lại.",
    total: "Tổng điểm",
    frp: "FRP",
    list: "Tỉnh thành",
    islands: "Hoàng Sa và Trường Sa",
    close: "Đóng",
    details: "Chi tiết",
    confidence: "Độ tin cậy",
    sat: "Vệ tinh",
    detected: "Thời điểm",
    sources: "Nguồn",
    points: "điểm",
    sheetOpen: "Mở chi tiết",
    sheetClose: "Thu gọn",
    range: "Mốc thời gian",
    mapLabel: "Bản đồ",
    panelLabel: "Chi tiết tỉnh thành",
    reliefOff: "Địa hình 3D đang tắt. Bản vận hành không dùng độ cao tổng hợp.",
    reliefDemo:
      "Địa hình minh hoạ, chỉ trên máy dev: đường bờ geoBoundaries Việt Nam ADM0 (VNM-ADM0-46766057, CC BY 4.0) và độ cao tổng hợp.",
    reliefLive: "Địa hình từ các ô Terrarium đã cấu hình.",
  },
  en: {
    subtitle: "Satellite heat detections",
    skip: "Skip to map",
    satellite: "Satellite",
    artistic: "Artistic",
    flat: "Flat",
    relief: "3D",
    h24: "24 hours",
    d7: "7 days",
    d30: "30 days",
    y1: "1 year",
    demoLong: "Demo data",
    demoShort: "Demo",
    updated: "Updated",
    firms: "FIRMS points are satellite heat detections, not confirmed fires.",
    loading: "Loading data…",
    empty: "No heat detections in this time range.",
    error: "Could not load data. Check the connection and try again.",
    total: "Detections",
    frp: "FRP",
    list: "Provinces",
    islands: "Hoàng Sa and Trường Sa",
    close: "Close",
    details: "Details",
    confidence: "Confidence",
    sat: "Satellite",
    detected: "Detected",
    sources: "Sources",
    points: "points",
    sheetOpen: "Show details",
    sheetClose: "Collapse",
    range: "Time cursor",
    mapLabel: "Map",
    panelLabel: "Province details",
    reliefOff: "3D relief is off. Production does not use synthetic elevation.",
    reliefDemo:
      "Demo relief, dev server only: geoBoundaries Viet Nam ADM0 (boundary VNM-ADM0-46766057, CC BY 4.0) with synthetic elevation.",
    reliefLive: "Relief uses the configured Terrarium tiles.",
  },
} as const;

export type CopyKey = keyof typeof copy.vi;

const STORAGE_KEY = "firetrace-lang";

export function loadLang(): Lang {
  try {
    return localStorage.getItem(STORAGE_KEY) === "en" ? "en" : "vi";
  } catch {
    return "vi";
  }
}

export function saveLang(lang: Lang): void {
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    /* private mode */
  }
}
