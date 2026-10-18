export type Lang = "vi" | "en";

type Dict = Record<string, string>;

function locales<V extends Dict, E extends { [K in keyof V]: string }>(
  vi: V,
  en: E & Record<Exclude<keyof E, keyof V>, never>,
): { vi: V; en: E } {
  return { vi, en };
}

export const copy = locales(
  {
    pageTitle: "FireTrace — Nơi vệ tinh thấy nhiệt",
    pageDescription:
      "Bản đồ nhiệt vệ tinh tại Việt Nam. Mỗi điểm là chỗ vệ tinh thấy nhiệt, chưa phải cháy đã xác nhận.",
    subtitle: "Nơi vệ tinh thấy nhiệt",
    skip: "Tới bản đồ",
    satellite: "Vệ tinh",
    artistic: "Nghệ thuật",
    flat: "Phẳng",
    relief: "3D",
    flatAction: "Xem phẳng",
    reliefAction: "Xem nổi",
    reliefPressed: "Đang xem nổi",
    flatPressed: "Đang xem từ trên xuống",
    h24: "24 giờ",
    d7: "7 ngày",
    d30: "30 ngày",
    y1: "1 năm",
    demoLong: "Dữ liệu minh hoạ",
    demoShort: "Minh hoạ",
    updated: "Cập nhật",
    until: "Xem tới lúc",
    firms: "Mỗi điểm là chỗ vệ tinh thấy nhiệt, chưa phải cháy đã được xác nhận.",
    loading: "Đang tải…",
    empty: "Không thấy điểm nhiệt trong khoảng thời gian này.",
    error: "Chưa tải được dữ liệu. Kiểm tra mạng rồi thử lại.",
    total: "Điểm nhiệt",
    heat: "Độ nóng",
    list: "Tỉnh thành",
    islands: "Hoàng Sa và Trường Sa",
    close: "Đóng",
    details: "Chi tiết",
    confidence: "Độ chắc",
    sat: "Vệ tinh",
    detected: "Lúc thấy",
    sources: "Nguồn",
    point: "điểm",
    points: "điểm",
    showingHeat: "Quá nhiều điểm để vẽ từng điểm. Bản đồ đang hiện vùng nhiệt của cả {total} điểm.",
    showingColumns: "Quá nhiều điểm để vẽ từng điểm. Bản đồ đang hiện cột cho cả {total} điểm.",
    showingDots: "Đang vẽ {shown} điểm mới nhất trong số {total}.",
    cursorOff: "Thanh thời gian tắt vì có quá nhiều điểm. Số liệu là cả khoảng.",
    sheetOpen: "Mở chi tiết",
    sheetClose: "Thu gọn",
    mapLabel: "Bản đồ",
    panelLabel: "Chi tiết tỉnh thành",
    reliefOff: "Bản đồ 3D đang tắt.",
    reliefDemo:
      "Địa hình minh hoạ trên máy dev, có đường bờ geoBoundaries Việt Nam (VNM-ADM0-46766057, CC BY 4.0).",
    reliefLive: "Địa hình lấy từ ảnh độ cao đã cấu hình.",
    terrainLead: "Địa hình nổi.",
    terrainFlat: "Đang xem từ trên xuống. Bấm 3D để nâng núi lên.",
    langLabel: "Ngôn ngữ",
    langVi: "VI – Tiếng Việt",
    langEn: "EN – Tiếng Anh",
    modeLabel: "Kiểu bản đồ",
    windowLabel: "Khoảng thời gian",
    reliefLabel: "Xem nổi",
    helpLabel: "Mở hướng dẫn",
    creditLabel: "Nguồn ảnh bản đồ",
    utc: "UTC+7",
    gibsLead: "Ảnh vệ tinh của NASA.",
    gibsNote: "Ảnh vệ tinh NASA GIBS Blue Marble, tháng 1 năm 2004.",
    artisticLead: "Bản đồ vẽ.",
    sentinelLead: "Ảnh Sentinel-2.",
    satelliteLead: "Ảnh vệ tinh.",
    infoFrpLabel: "Giải thích độ nóng",
    infoFrp: "Độ nóng cho biết lửa mạnh đến mức nào. Số càng cao, lửa càng nóng. Tên kỹ thuật là FRP.",
    infoDetectionLabel: "Giải thích điểm trên bản đồ",
    infoDetection: "Mỗi điểm là chỗ vệ tinh thấy nhiệt. Đó chưa phải đám cháy đã được kiểm tra dưới đất.",
    infoWindowLabel: "Giải thích khoảng thời gian",
    infoWindow: "Các nút 24 giờ, 7 ngày, 30 ngày và 1 năm chọn khoảng thời gian. Bản đồ chỉ hiện nhiệt trong khoảng đó.",
    infoModeLabel: "Giải thích kiểu bản đồ",
    infoMode: "Vệ tinh là ảnh chụp từ trên cao. Nghệ thuật là bản đồ vẽ, dễ nhìn ranh giới hơn.",
    infoIslandsLabel: "Giải thích Hoàng Sa và Trường Sa",
    infoIslands: "Hoàng Sa và Trường Sa là hai quần đảo của Việt Nam. Tên và đường bao vẫn hiện trên biển.",
    infoFreshLabel: "Giải thích lần cập nhật",
    infoFresh: "Cập nhật là lần cuối dữ liệu được làm mới. Vệ tinh không báo nhiệt ngay lập tức.",
    infoConfidenceLabel: "Giải thích độ chắc",
    infoConfidence: "Độ chắc là mức vệ tinh tin rằng nó thấy nhiệt: thấp, thường hoặc cao. Một số vệ tinh ghi phần trăm. Nó không xác nhận có cháy.",
    infoTimelineLabel: "Giải thích thanh thời gian",
    infoTimeline: "Kéo thanh để xem điểm nhiệt tới lúc bạn chọn. Nếu có quá nhiều điểm, thanh tắt và số liệu là cả khoảng.",
    tourModeTitle: "Ảnh hay bản đồ vẽ",
    tourModeBody: "Đổi giữa ảnh vệ tinh và bản đồ vẽ.",
    tourReliefTitle: "Xem nổi",
    tourReliefBody: "Khi núi đang nổi, nút hiện Xem phẳng. Bấm để xem từ trên xuống. Khi nhìn từ trên xuống, nút hiện Xem nổi. Bấm để nâng núi lên.",
    tourWindowTitle: "Khoảng thời gian",
    tourWindowBody: "Chọn 24 giờ, 7 ngày, 30 ngày hoặc 1 năm.",
    tourTimelineTitle: "Kéo theo thời gian",
    tourTimelineBody: "Kéo thanh để xem điểm nhiệt xuất hiện tới lúc bạn chọn.",
    tourLangTitle: "Đổi ngôn ngữ",
    tourLangBody: "Chuyển giữa tiếng Việt và tiếng Anh.",
    tourListTitle: "Tỉnh và điểm nhiệt",
    tourListBody: "Bấm một tỉnh trong danh sách, hoặc bấm một điểm trên bản đồ, để xem chi tiết.",
    tourInfoTitle: "Nút giải thích",
    tourInfoBody: "Bấm ⓘ cạnh một từ để đọc nghĩa ngắn. Bấm ra ngoài, nút đóng, hoặc Esc để tắt.",
    tourBack: "Trước",
    tourNext: "Tiếp",
    tourSkip: "Bỏ qua",
    tourDone: "Xong",
    tourStep: "Bước",
    forecastTitle: "Chỉ số mô hình FWI",
    forecastShow: "Hiện trên bản đồ",
    forecastHide: "Ẩn trên bản đồ",
    forecastDisclaimer: "Đây không phải cảnh báo chính thức. Nó không thay cho thông báo của chính quyền.",
    forecastLoading: "Đang tải chỉ số…",
    forecastError: "Chưa tải được chỉ số.",
    forecastMissing: "Chưa có số liệu buổi trưa.",
    forecastSpin: "Các nhóm này còn đang ổn định. Chỉ số cần khoảng 90 ngày thời tiết trước đó.",
    forecastCreditEcmwf: "Thời tiết dự báo từ ECMWF, giấy phép CC BY 4.0.",
    forecastCreditEra5: "Thời tiết quá khứ từ ERA5, giấy phép CC BY 4.0.",
    forecastCreditOther: "Thời tiết dùng cho chỉ số cháy, giấy phép CC BY 4.0.",
    infoFwiLabel: "Giải thích chỉ số mô hình FWI",
    infoFwi:
      "Chỉ số mô hình FWI đọc thời tiết lúc giữa trưa: nóng, khô, gió và mưa. Công thức lấy từ FWI của Canada. Đây không phải dự báo cháy rừng chính thức của Việt Nam. Năm nhóm màu là thang riêng của bản đồ, không phải Cấp I đến Cấp V. Nhóm 1 tới 1, nhóm 2 tới 6, nhóm 3 tới 13, nhóm 4 tới 27, nhóm 5 là trên 27. Mốc 27 được chỉnh trên điểm nhiệt vệ tinh ở 10 ô, nên nó vẫn là ước lượng. Nhóm cao không có nghĩa là đang có cháy.",
    fwiLow: "Nhóm 1",
    fwiModerate: "Nhóm 2",
    fwiHigh: "Nhóm 3",
    fwiVeryHigh: "Nhóm 4",
    fwiExtreme: "Nhóm 5",
    tourForecastTitle: "Chỉ số mô hình FWI",
    tourForecastBody: "Bật lớp này để xem chỉ số mô hình hôm nay và vài ngày tới. Đây không phải dự báo cháy rừng chính thức, và không phải cảnh báo chính thức.",
  },
  {
    pageTitle: "FireTrace — Where a satellite saw heat",
    pageDescription:
      "A map of satellite heat in Vietnam. Each dot is where a satellite saw heat, not a confirmed fire.",
    subtitle: "Where a satellite saw heat",
    skip: "Skip to map",
    satellite: "Satellite",
    artistic: "Artistic",
    flat: "Flat",
    relief: "3D",
    flatAction: "Flat view",
    reliefAction: "Raised view",
    reliefPressed: "Raised view is on",
    flatPressed: "Flat view is on",
    h24: "24 hours",
    d7: "7 days",
    d30: "30 days",
    y1: "1 year",
    demoLong: "Demo data",
    demoShort: "Demo",
    updated: "Updated",
    until: "Show up to",
    firms: "Each dot is a place a satellite saw heat, not a confirmed fire.",
    loading: "Loading…",
    empty: "No heat in this time period.",
    error: "Could not load the data. Check the network and try again.",
    total: "Heat spots",
    heat: "Heat",
    list: "Provinces",
    islands: "Hoàng Sa and Trường Sa",
    close: "Close",
    details: "Details",
    confidence: "Certainty",
    sat: "Satellite",
    detected: "Seen",
    sources: "Sources",
    point: "point",
    points: "points",
    showingHeat: "Too many spots to draw one by one. The map shows heat areas for all {total} detections.",
    showingColumns: "Too many spots to draw one by one. The map shows columns for all {total} detections.",
    showingDots: "Drawing the latest {shown} of {total} spots.",
    cursorOff: "The time bar is off because there are too many spots. The numbers cover the whole period.",
    sheetOpen: "Show details",
    sheetClose: "Collapse",
    mapLabel: "Map",
    panelLabel: "Province details",
    reliefOff: "The 3D view is off.",
    reliefDemo:
      "Demo terrain on the dev server, using the geoBoundaries Viet Nam coast (VNM-ADM0-46766057, CC BY 4.0).",
    reliefLive: "Terrain comes from the configured elevation images.",
    terrainLead: "Raised terrain.",
    terrainFlat: "Looking straight down. Press 3D to raise the mountains.",
    langLabel: "Language",
    langVi: "VI – Vietnamese",
    langEn: "EN – English",
    modeLabel: "Map style",
    windowLabel: "Time span",
    reliefLabel: "Raised view",
    helpLabel: "Open the guide",
    creditLabel: "Map image credit",
    utc: "UTC+7",
    gibsLead: "NASA satellite image.",
    gibsNote: "NASA GIBS Blue Marble satellite image, January 2004.",
    artisticLead: "Drawn map.",
    sentinelLead: "Sentinel-2 image.",
    satelliteLead: "Satellite image.",
    infoFrpLabel: "Explain heat",
    infoFrp: "Heat shows how strong the fire is. A higher number means a hotter fire. The technical name is FRP.",
    infoDetectionLabel: "Explain a map dot",
    infoDetection: "A dot is a place a satellite saw heat. It is not a fire someone has confirmed on the ground.",
    infoWindowLabel: "Explain the time span",
    infoWindow: "The 24 hour, 7 day, 30 day, and 1 year buttons pick a period. The map only shows heat from that period.",
    infoModeLabel: "Explain the map style",
    infoMode: "Satellite is a photo from above. Artistic is a drawn map that makes borders easier to see.",
    infoIslandsLabel: "Explain Hoàng Sa and Trường Sa",
    infoIslands: "Hoàng Sa and Trường Sa are two Vietnamese island groups. Their names and outlines stay on the sea.",
    infoFreshLabel: "Explain the update time",
    infoFresh: "Updated is the last time this data was refreshed. Satellites do not report heat instantly.",
    infoConfidenceLabel: "Explain certainty",
    infoConfidence: "Certainty is how sure the satellite is that it saw heat: low, usual, or high. Some satellites use a percent. It does not confirm a fire.",
    infoTimelineLabel: "Explain the time bar",
    infoTimeline: "Drag the bar to show heat up to the time you pick. If there are too many spots, the bar turns off and the numbers cover the whole period.",
    tourModeTitle: "Photo or drawn map",
    tourModeBody: "Switch between the satellite photo and the drawn map.",
    tourReliefTitle: "Raised view",
    tourReliefBody: "While the mountains are raised, the button reads Flat view. Press it to look straight down. While the view is top-down, the button reads Raised view. Press it to raise the mountains.",
    tourWindowTitle: "Time span",
    tourWindowBody: "Choose 24 hours, 7 days, 30 days, or 1 year.",
    tourTimelineTitle: "Move through time",
    tourTimelineBody: "Drag the bar to show heat spots up to the moment you pick.",
    tourLangTitle: "Change language",
    tourLangBody: "Switch between Vietnamese and English.",
    tourListTitle: "Provinces and heat spots",
    tourListBody: "Click a province in the list, or a dot on the map, to see details.",
    tourInfoTitle: "Explain buttons",
    tourInfoBody: "Click ⓘ next to a word for a short meaning. Click outside, the close button, or Esc to dismiss.",
    tourBack: "Back",
    tourNext: "Next",
    tourSkip: "Skip",
    tourDone: "Done",
    tourStep: "Step",
    forecastTitle: "FWI model index",
    forecastShow: "Show on the map",
    forecastHide: "Hide on the map",
    forecastDisclaimer: "This is not an official warning. It does not replace a notice from the authorities.",
    forecastLoading: "Loading the index…",
    forecastError: "Could not load the index.",
    forecastMissing: "Midday weather is not in yet.",
    forecastSpin: "These bands are still settling. The index needs about 90 days of earlier weather.",
    forecastCreditEcmwf: "Forecast weather from ECMWF, licence CC BY 4.0.",
    forecastCreditEra5: "Past weather from ERA5, licence CC BY 4.0.",
    forecastCreditOther: "Weather used for the fire index, licence CC BY 4.0.",
    infoFwiLabel: "Explain the FWI model index",
    infoFwi:
      "The FWI model index reads midday weather: heat, dryness, wind, and rain. The formula comes from the Canadian FWI. This is not Vietnam's official forest-fire forecast. The five colour bands are this map's own scale. They are not levels I to V. Band 1 goes through 1, band 2 through 6, band 3 through 13, band 4 through 27, and band 5 is above 27. The 27 line was fit on satellite heat at 10 places, so it is still an estimate. A high band does not mean a fire is burning.",
    fwiLow: "Band 1",
    fwiModerate: "Band 2",
    fwiHigh: "Band 3",
    fwiVeryHigh: "Band 4",
    fwiExtreme: "Band 5",
    tourForecastTitle: "FWI model index",
    tourForecastBody: "Turn this layer on to see the model index for today and the next few days. This is not the official forest-fire forecast, and it is not an official warning.",
  },
);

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

/** Descriptive source names. Proper names and licence titles stay as the API sent them. */
const SOURCE_NAME_VI: Record<string, string> = {
  "osm-provinces": "Ranh giới tỉnh Việt Nam",
  "Vietnam provincial boundaries": "Ranh giới tỉnh Việt Nam",
  fwi: "Chỉ số thời tiết cháy của Canada",
  "Canadian Fire Weather Index": "Chỉ số thời tiết cháy của Canada",
};

/** Short lead-in before the verbatim legal sentence. */
const SOURCE_LEAD_VI: Record<string, string> = {
  "nasa-firms": "Điểm nhiệt từ NASA FIRMS.",
  "NASA FIRMS": "Điểm nhiệt từ NASA FIRMS.",
  "osm-provinces": "Ranh giới tỉnh Việt Nam.",
  "Vietnam provincial boundaries": "Ranh giới tỉnh Việt Nam.",
  "sentinel-2": "Ảnh Sentinel-2.",
  "Copernicus Sentinel-2": "Ảnh Sentinel-2.",
  "copernicus-dem": "Địa hình Copernicus DEM.",
  "Copernicus DEM GLO-30": "Địa hình Copernicus DEM.",
  "esa-worldcover": "Lớp phủ mặt đất ESA WorldCover.",
  "ESA WorldCover": "Lớp phủ mặt đất ESA WorldCover.",
  "ecmwf-ifs": "Dự báo ECMWF.",
  "ECMWF IFS": "Dự báo ECMWF.",
  era5: "Số liệu ERA5.",
  ERA5: "Số liệu ERA5.",
  fwi: "Chỉ số thời tiết cháy của Canada.",
  "Canadian Fire Weather Index": "Chỉ số thời tiết cháy của Canada.",
};

const SOURCE_LEAD_EN: Record<string, string> = {
  "nasa-firms": "Heat detections from NASA FIRMS.",
  "NASA FIRMS": "Heat detections from NASA FIRMS.",
  "osm-provinces": "Vietnam provincial boundaries.",
  "Vietnam provincial boundaries": "Vietnam provincial boundaries.",
  "sentinel-2": "Sentinel-2 image.",
  "Copernicus Sentinel-2": "Sentinel-2 image.",
  "copernicus-dem": "Copernicus DEM terrain.",
  "Copernicus DEM GLO-30": "Copernicus DEM terrain.",
  "esa-worldcover": "ESA WorldCover land cover.",
  "ESA WorldCover": "ESA WorldCover land cover.",
  "ecmwf-ifs": "ECMWF forecast.",
  "ECMWF IFS": "ECMWF forecast.",
  era5: "ERA5 climate data.",
  ERA5: "ERA5 climate data.",
  fwi: "Canadian Fire Weather Index.",
  "Canadian Fire Weather Index": "Canadian Fire Weather Index.",
};

/** Phrases that describe a licence. Licence titles such as ODbL-1.0 and CC BY 4.0 stay exact. */
const LICENCE_VI: Record<string, string> = {
  "NASA Earthdata open data": "Dữ liệu mở của NASA Earthdata",
  "NASA FIRMS data policy": "Chính sách dữ liệu NASA FIRMS",
  "Published Forestry Canada technical reports": "Báo cáo kỹ thuật đã công bố của Forestry Canada",
  "Copernicus Sentinel data legal notice": "Thông báo pháp lý về dữ liệu Copernicus Sentinel",
  "Copernicus WorldDEM-30 licence": "Giấy phép Copernicus WorldDEM-30",
};

export type SourceUsage = {
  /** Basemap actually on screen. */
  basemap: "gibs" | "sentinel" | "artistic" | "custom";
  /** Real elevation tiles, not the off switch and not the dev-only preview. */
  relief: boolean;
};

export function sourceName(id: string, name: string, lang: Lang): string {
  if (lang === "en") return name;
  return SOURCE_NAME_VI[id] ?? SOURCE_NAME_VI[name] ?? name;
}

function sourceLead(id: string, name: string, lang: Lang): string {
  const table = lang === "vi" ? SOURCE_LEAD_VI : SOURCE_LEAD_EN;
  return table[id] ?? table[name] ?? (lang === "vi" ? sourceName(id, name, lang) : name);
}

export function sourceLicence(licence: string, lang: Lang): string {
  if (lang === "en" || !licence) return licence;
  return LICENCE_VI[licence] ?? licence;
}

/** Lead-in, then the API's legal sentence unchanged, then a plain licence phrase. */
export function formatSource(
  source: { id: string; name: string; attribution: string; licence: string },
  lang: Lang,
): string {
  return [sourceLead(source.id, source.name, lang), source.attribution, sourceLicence(source.licence, lang)]
    .filter(Boolean)
    .join(" — ");
}

/** Sources the map is actually showing. Pipeline-only credits stay off this list. */
export function sourceShown(
  source: { id: string; name: string },
  usage: SourceUsage,
): boolean {
  const id = source.id;
  const name = source.name;
  if (id === "nasa-firms" || name === "NASA FIRMS") return true;
  if (id === "osm-provinces" || name === "Vietnam provincial boundaries") return true;
  if (usage.relief && (id === "copernicus-dem" || name === "Copernicus DEM GLO-30")) return true;
  return false;
}
