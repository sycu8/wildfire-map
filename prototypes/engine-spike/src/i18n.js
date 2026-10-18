export const STRINGS = {
  vi: {
    brand: "CHÁY RỪNG",
    spike: "Thử nghiệm engine",
    disclaimer:
      "Đây không phải hệ thống cảnh báo chính thức. Dữ liệu minh hoạ cho lần thử engine.",
    layers: "Lớp dữ liệu",
    points: "Điểm nóng",
    path: "Đường lan",
    scar: "Vết cháy",
    dim: "Chế độ nhìn",
    to3d: "Địa hình 3D",
    to2d: "Làm phẳng 2D",
    fly: "Bay tới vết cháy",
    load: "Số điểm",
    play: "Phát",
    pause: "Dừng",
    chartCount: "Số điểm nóng",
    chartFrp: "FRP",
    chartElev: "Độ cao",
    real: "VIIRS thật",
    synthetic: "Điểm giả",
    window: "Cửa sổ",
    hubTitle: "Bản đồ cháy rừng Việt Nam",
    hubLede:
      "Hai prototype tối thiểu, cùng dữ liệu, cùng ảnh vệ tinh và cùng địa hình. Chọn engine để xem.",
    open: "Mở prototype",
    cesiumBlurb:
      "Cầu CesiumJS, địa hình heightmap Terrarium tự host, không token Cesium ion.",
    maplibreBlurb:
      "MapLibre GL địa hình 3D, deck.gl cho điểm, đường phát sáng và đa giác.",
    recommend: "Đề xuất",
    seeSpike: "Lý do và số đo nằm trong SPIKE.md.",
    ncNote:
      "Ảnh nền EOX Sentinel-2 cloudless là CC BY-NC-SA 4.0, chưa dùng được cho site thương mại.",
  },
  en: {
    brand: "WILDFIRE",
    spike: "Engine spike",
    disclaimer:
      "This is not an official warning service. The view is an engine spike, not an operational product.",
    layers: "Layers",
    points: "Hotspots",
    path: "Progression",
    scar: "Burn scar",
    dim: "View",
    to3d: "3D terrain",
    to2d: "Flatten to 2D",
    fly: "Fly to burn scar",
    load: "Point count",
    play: "Play",
    pause: "Pause",
    chartCount: "Hotspot count",
    chartFrp: "FRP",
    chartElev: "Elevation",
    real: "Real VIIRS",
    synthetic: "Synthetic",
    window: "Window",
    hubTitle: "Vietnam wildfire map",
    hubLede:
      "Two minimal prototypes, same detections, same satellite imagery, same terrain. Pick an engine.",
    open: "Open prototype",
    cesiumBlurb:
      "CesiumJS globe, self-hosted Terrarium heightmap, no Cesium ion token.",
    maplibreBlurb:
      "MapLibre GL 3D terrain, with deck.gl points, a glowing path, and the burn polygon.",
    recommend: "Recommendation",
    seeSpike: "The reasons and the measurements are in SPIKE.md.",
    ncNote:
      "The EOX Sentinel-2 cloudless basemap is CC BY-NC-SA 4.0 and is not cleared for a commercial site.",
  },
};

export function detectLang() {
  const saved = localStorage.getItem("firetrace-lang");
  if (saved === "vi" || saved === "en") return saved;
  return "vi";
}

export function applyI18n(lang) {
  const dict = STRINGS[lang] || STRINGS.vi;
  document.documentElement.lang = lang === "vi" ? "vi" : "en";
  for (const node of document.querySelectorAll("[data-i18n]")) {
    const key = node.getAttribute("data-i18n");
    if (dict[key] != null) node.textContent = dict[key];
  }
  document.title =
    lang === "vi"
      ? "Cháy rừng Việt Nam — thử nghiệm engine"
      : "Vietnam wildfire map — engine spike";
  return dict;
}
