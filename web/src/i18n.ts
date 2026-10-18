export type Lang = "vi" | "en";

/** PDF byline of DOI 10.25073/2588-1094/vnuees.4088. Three authors, so there is no "et al." Facts are cited. Figures and maps are not copied. */
export const THACH_DOI = "https://doi.org/10.25073/2588-1094/vnuees.4088";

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
    y5: "5 năm",
    disclaimer: "Đây không phải dịch vụ cảnh báo chính thức.",
    aboutLink: "Giới thiệu",
    aboutTitle: "Về FireTrace",
    aboutWhat:
      "FireTrace là bản đồ chỗ vệ tinh thấy nhiệt tại Việt Nam. Mỗi điểm chưa phải đám cháy đã được kiểm tra dưới đất.",
    aboutUpdate:
      "Giờ trên bản đồ là lần vệ tinh thấy nhiệt mới nhất, theo giờ Việt Nam (UTC+7). Dữ liệu được làm mới nhiều lần trong ngày. Vệ tinh không báo ngay.",
    aboutContact:
      "Trang này không có hộp thư riêng. Đây không phải dịch vụ cảnh báo chính thức. Khi có việc khẩn, hãy gọi 114 (cứu hỏa / fire).",
    homeLink: "Về bản đồ",
    demoLong: "Dữ liệu minh hoạ",
    demoShort: "Minh hoạ",
    updated: "Cập nhật",
    until: "Xem tới lúc",
    firms: "Mỗi điểm là chỗ vệ tinh thấy nhiệt, chưa phải cháy đã được xác nhận.",
    loading: "Đang tải…",
    empty: "Không thấy điểm nhiệt trong khoảng thời gian này.",
    error: "Chưa tải được dữ liệu. Kiểm tra mạng rồi thử lại.",
    errorRange: "Khoảng thời gian này dài hơn mức máy chủ cho phép. Hãy chọn một năm hoặc ngắn hơn.",
    yearSlice: "Bản đồ đang vẽ năm {year}. Số ở cuối thanh là cả 5 năm.",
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
    infoWindow: "Các nút 24 giờ, 7 ngày, 30 ngày, 1 năm và 5 năm chọn khoảng thời gian. Nút 5 năm bắt đầu từ năm 2021. Số liệu là cả khoảng đó. Bản đồ vẽ từng năm theo thanh thời gian.",
    infoModeLabel: "Giải thích kiểu bản đồ",
    infoMode: "Vệ tinh là ảnh chụp từ trên cao. Nghệ thuật là cùng ảnh đó, vẽ trên nền sáng với đường đồng mức.",
    infoIslandsLabel: "Giải thích Hoàng Sa và Trường Sa",
    infoIslands: "Hoàng Sa và Trường Sa là hai quần đảo của Việt Nam. Tên và đường bao vẫn hiện trên biển.",
    infoFreshLabel: "Giải thích lần cập nhật",
    infoFresh: "Cập nhật là lần cuối dữ liệu được làm mới. Vệ tinh không báo nhiệt ngay lập tức.",
    infoConfidenceLabel: "Giải thích độ chắc",
    infoConfidence: "Độ chắc là mức vệ tinh tin rằng nó thấy nhiệt: thấp, thường hoặc cao. Một số vệ tinh ghi phần trăm. Nó không xác nhận có cháy.",
    infoLabelLabel: "Giải thích nhãn điểm nóng",
    infoLabel:
      "Ẩn điểm ngoài đất Việt Nam, và điểm đã có lớp phủ không phải rừng. Điểm chưa có lớp WorldCover vẫn hiện, nhãn là phát hiện điểm nóng. Nhiệt quanh năm (ít nhất 8 tháng trong 12 tháng, không dồn vào tháng 2–4) bị ẩn. Cháy lặp theo mùa vẫn hiện. 'Khả năng cao là cháy rừng' khi lớp phủ là rừng, độ chắc không thấp, và có thêm một lần vệ tinh thấy nhiệt trong 24 giờ, cách dưới 1 km. Điểm trên đất trồng ở Sơn La được ghi là 'Đốt nương rẫy', không phải cháy rừng. Giờ lưu ở UTC và hiện theo UTC+7.",
    infoCoverLabel: "Giải thích loại rừng",
    infoCover: "Loại rừng lấy từ bản đồ ESA WorldCover. Đó không phải kiểm tra dưới đất.",
    infoWeatherLabel: "Giải thích thời tiết",
    infoWeather: "Thời tiết là số NASA POWER của ngày đó, theo giờ Việt Nam. Đây không phải dự báo.",
    infoAreaLabel: "Giải thích diện tích cháy",
    infoArea: "Diện tích cháy chỉ hiện khi có số đã kiểm. Vệt pixel của vệ tinh không phải diện tích cháy.",
    infoSusceptibilityLabel: "Giải thích mức dễ cháy theo loại rừng",
    infoSusceptibility:
      "Thang của Nguyễn Ngọc Thạch, Đặng Ngô Bảo Toàn, Phạm Xuân Cảnh (2017), Bảng 2, chỉ cho Sơn La. 1 là thấp nhất: rừng lá rộng thường xanh giàu (IIIa). 3 là nương rẫy. 5 là cao nhất: tre, nứa, Loi, rừng phục hồi (NR), rừng trồng thông hoặc keo (RT). Điểm trên đất trồng ở Sơn La hiện mức 3 và nhãn đốt nương rẫy. Loại rừng khác chưa khớp thì hiện không có dữ liệu. Bài báo không được chép bản đồ.",
    infoImageryLabel: "Giải thích ảnh trước và sau",
    infoImagery: "Ảnh là Sentinel-2 nếu đã lưu. Không có thì dùng ảnh NASA GIBS. Ngày ghi dưới ảnh.",
    noData: "không có dữ liệu",
    fireClose: "Đóng điểm",
    fireTime: "Lúc thấy",
    firePlace: "Nơi",
    fireCoords: "Tọa độ",
    fireSensor: "Vệ tinh",
    fireConfidence: "Độ chắc",
    fireHeat: "Độ nóng",
    fireForest: "Loại rừng",
    fireWeather: "Thời tiết ngày đó",
    fireArea: "Diện tích cháy",
    fireSusceptibility: "Mức dễ cháy theo loại rừng",
    fireHistory: "Ghi nhận lịch sử",
    fireHistoryBody:
      "Không phải điểm trên bản đồ. Nguyễn Ngọc Thạch, Đặng Ngô Bảo Toàn, Phạm Xuân Cảnh (2017) ghi Sơn La có 327 vụ cháy và 1.005,9 ha từ 2001 đến 2015. Bảng 5, số vụ 2011–2015: Bắc Yên 24, Thuận Châu 16, Sốp Cộp 15, Mường La 15.",
    fireBefore: "Ảnh trước",
    fireAfter: "Ảnh sau",
    fireNews: "Tin và báo cáo",
    fireMissing: "Chưa có hồ sơ thêm cho điểm này.",
    fireHum: "ẩm",
    fireWind: "gió",
    fireRain: "mưa",
    infoTimelineLabel: "Giải thích thanh thời gian",
    infoTimeline: "Kéo thanh để xem điểm nhiệt tới lúc bạn chọn. Nếu có quá nhiều điểm, thanh tắt và số liệu là cả khoảng.",
    tourModeTitle: "Ảnh hay bản đồ vẽ",
    tourModeBody: "Đổi giữa ảnh vệ tinh và bản đồ vẽ. Đây không phải dịch vụ cảnh báo chính thức.",
    tourReliefTitle: "Xem nổi",
    tourReliefBody: "Khi núi đang nổi, nút hiện Xem phẳng. Bấm để xem từ trên xuống. Khi nhìn từ trên xuống, nút hiện Xem nổi. Bấm để nâng núi lên. Máy nhỏ mở sẵn dạng phẳng.",
    tourWindowTitle: "Khoảng thời gian",
    tourWindowBody: "Chọn 24 giờ, 7 ngày, 30 ngày, 1 năm hoặc 5 năm. 5 năm bắt đầu từ năm 2021 và bản đồ vẽ từng năm.",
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
    layers: "Lớp bản đồ",
    layerImagery: "Ảnh",
    layerBurn: "Vùng cháy",
    layerPath: "Đường lan",
    layerFront: "Mép lửa",
    layerContours: "Đường đồng mức",
    layerLabels: "Nhãn",
    layerHotspots: "Điểm nhiệt",
    layerProvinces: "Ranh giới",
    play: "Phát",
    pause: "Dừng",
    fireTour: "Xem đám lớn",
    dockToggle: "Biểu đồ",
    dockHide: "Ẩn biểu đồ",
    chartHotspots: "Số điểm nhiệt",
    chartFrp: "Độ nóng",
    chartElev: "Độ cao",
    compareTitle: "Trước và sau",
    compareBefore: "Trước",
    compareAfter: "Sau",
    reliefTerrarium:
      "Địa hình Terrarium từ SRTM (công cộng, USGS). Khi máy chủ có ảnh Copernicus DEM, bản đồ dùng ảnh đó.",
    infoLayersLabel: "Giải thích lớp bản đồ",
    infoLayers: "Bật hoặc tắt ảnh, vùng cháy, đường lan, mép lửa, đường đồng mức, nhãn và điểm nhiệt.",
    infoCompareLabel: "Giải thích ảnh trước và sau",
    infoCompare: "Trước là ảnh màu thật. Sau là ảnh làm nổi vùng cháy. Kéo thanh để so hai ảnh.",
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
    y5: "5 years",
    disclaimer: "This is not an official warning service.",
    aboutLink: "About",
    aboutTitle: "About FireTrace",
    aboutWhat:
      "FireTrace is a map of places a satellite saw heat in Vietnam. A dot is not a fire someone has checked on the ground.",
    aboutUpdate:
      "The time on the map is the latest heat a satellite saw, in Vietnam time (UTC+7). The feed is refreshed several times a day. Satellites do not report instantly.",
    aboutContact:
      "This page has no separate inbox. This is not an official warning service. In an emergency, call 114 (cứu hỏa / fire).",
    homeLink: "Back to the map",
    demoLong: "Demo data",
    demoShort: "Demo",
    updated: "Updated",
    until: "Show up to",
    firms: "Each dot is a place a satellite saw heat, not a confirmed fire.",
    loading: "Loading…",
    empty: "No heat in this time period.",
    error: "Could not load the data. Check the network and try again.",
    errorRange: "This time span is longer than the server allows. Choose a year or a shorter period.",
    yearSlice: "The map is drawing {year}. The totals at the end of the bar cover all five years.",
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
    infoWindow: "The 24 hour, 7 day, 30 day, 1 year, and 5 year buttons pick a period. The 5 year button starts in 2021. The numbers cover that whole span. The map draws one year at a time as you move the time bar.",
    infoModeLabel: "Explain the map style",
    infoMode: "Satellite is a photo from above. Artistic uses that same photo, drawn on a light background with contour lines.",
    infoIslandsLabel: "Explain Hoàng Sa and Trường Sa",
    infoIslands: "Hoàng Sa and Trường Sa are two Vietnamese island groups. Their names and outlines stay on the sea.",
    infoFreshLabel: "Explain the update time",
    infoFresh: "Updated is the last time this data was refreshed. Satellites do not report heat instantly.",
    infoConfidenceLabel: "Explain certainty",
    infoConfidence: "Certainty is how sure the satellite is that it saw heat: low, usual, or high. Some satellites use a percent. It does not confirm a fire.",
    infoLabelLabel: "Explain the heat label",
    infoLabel:
      "A dot is hidden outside Vietnam, or when a stored land-cover class is not forest. A point with no WorldCover class stays on the map as a heat detection. Year-round heat (at least 8 of 12 months, and not concentrated in February–April) is hidden. Repeat seasonal burning stays. 'Likely forest fire' needs forest cover, confidence that is not low, and another pass within 24 hours and about 1 km. Heat on cropland in Sơn La is labelled 'Agricultural burning', not a forest fire. Times are stored in UTC and shown in UTC+7.",
    infoCoverLabel: "Explain forest type",
    infoCover: "Forest type comes from the ESA WorldCover map. It is not a check on the ground.",
    infoWeatherLabel: "Explain the weather",
    infoWeather: "Weather is the NASA POWER number for that day, in Vietnam time. It is not a forecast.",
    infoAreaLabel: "Explain burned area",
    infoArea: "Burned area appears only when a checked number exists. A satellite pixel is not a burned area.",
    infoSusceptibilityLabel: "Explain forest-type susceptibility",
    infoSusceptibility:
      "Scale from Nguyễn Ngọc Thạch, Đặng Ngô Bảo Toàn, Phạm Xuân Cảnh (2017), Table 2, for Sơn La only. 1 is lowest: rich evergreen broadleaf (IIIa). 3 is a swidden field (nương rẫy). 5 is highest: bamboo, nứa, Loi, regenerating forest (NR), and pine or acacia plantation (RT). Heat on cropland in Sơn La shows 3 and is labelled agricultural burning. Any other forest type with no match shows no data. The paper's maps are not copied.",
    infoImageryLabel: "Explain the before and after pictures",
    infoImagery: "The picture is Sentinel-2 when one is stored. Otherwise it is a NASA GIBS picture. The date is under the picture.",
    noData: "no data",
    fireClose: "Close detection",
    fireTime: "Seen at",
    firePlace: "Place",
    fireCoords: "Coordinates",
    fireSensor: "Satellite",
    fireConfidence: "Certainty",
    fireHeat: "Heat",
    fireForest: "Forest type",
    fireWeather: "Weather that day",
    fireArea: "Burned area",
    fireSusceptibility: "Forest-type susceptibility",
    fireHistory: "Historical record",
    fireHistoryBody:
      "Not map points. Nguyễn Ngọc Thạch, Đặng Ngô Bảo Toàn, Phạm Xuân Cảnh (2017) record 327 fires and 1,005.9 ha in Sơn La from 2001 to 2015. Table 5 counts for 2011–2015: Bắc Yên 24, Thuận Châu 16, Sốp Cộp 15, Mường La 15.",
    fireBefore: "Before",
    fireAfter: "After",
    fireNews: "News and reports",
    fireMissing: "No extra record for this detection.",
    fireHum: "humidity",
    fireWind: "wind",
    fireRain: "rain",
    infoTimelineLabel: "Explain the time bar",
    infoTimeline: "Drag the bar to show heat up to the time you pick. If there are too many spots, the bar turns off and the numbers cover the whole period.",
    tourModeTitle: "Photo or drawn map",
    tourModeBody: "Switch between the satellite photo and the drawn map. This is not an official warning service.",
    tourReliefTitle: "Raised view",
    tourReliefBody: "While the mountains are raised, the button reads Flat view. Press it to look straight down. While the view is top-down, the button reads Raised view. Press it to raise the mountains. A small device starts flat.",
    tourWindowTitle: "Time span",
    tourWindowBody: "Choose 24 hours, 7 days, 30 days, 1 year, or 5 years. 5 years starts in 2021, and the map draws one year at a time.",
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
    layers: "Map layers",
    layerImagery: "Image",
    layerBurn: "Burned area",
    layerPath: "Spread path",
    layerFront: "Fire edge",
    layerContours: "Contour lines",
    layerLabels: "Labels",
    layerHotspots: "Heat spots",
    layerProvinces: "Borders",
    play: "Play",
    pause: "Pause",
    fireTour: "Tour large fires",
    dockToggle: "Charts",
    dockHide: "Hide charts",
    chartHotspots: "Heat spots",
    chartFrp: "Heat",
    chartElev: "Elevation",
    compareTitle: "Before and after",
    compareBefore: "Before",
    compareAfter: "After",
    reliefTerrarium:
      "Terrain is a Terrarium grid from SRTM (public domain, U.S. Geological Survey). When this site has Copernicus DEM images, the map uses those.",
    infoLayersLabel: "Explain map layers",
    infoLayers: "Turn the image, burned area, spread path, fire edge, contour lines, labels, and heat spots on or off.",
    infoCompareLabel: "Explain before and after",
    infoCompare: "Before is a true-colour photo. After is a photo that makes the burned area stand out. Drag to compare them.",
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
  "thach-2017": "Nguyễn Ngọc Thạch, Đặng Ngô Bảo Toàn, Phạm Xuân Cảnh 2017",
  "Nguyễn Ngọc Thạch, Đặng Ngô Bảo Toàn, Phạm Xuân Cảnh 2017": "Nguyễn Ngọc Thạch, Đặng Ngô Bảo Toàn, Phạm Xuân Cảnh 2017",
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
  "thach-2017": "Bài báo về mức dễ cháy theo loại rừng ở Sơn La.",
  "Nguyễn Ngọc Thạch, Đặng Ngô Bảo Toàn, Phạm Xuân Cảnh 2017": "Bài báo về mức dễ cháy theo loại rừng ở Sơn La.",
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
  "thach-2017": "Paper on forest-type fire susceptibility in Sơn La.",
  "Nguyễn Ngọc Thạch, Đặng Ngô Bảo Toàn, Phạm Xuân Cảnh 2017": "Paper on forest-type fire susceptibility in Sơn La.",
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
  if (id === "esa-worldcover" || name === "ESA WorldCover") return true;
  if (id === "thach-2017" || name === "Nguyễn Ngọc Thạch, Đặng Ngô Bảo Toàn, Phạm Xuân Cảnh 2017") return true;
  if (usage.relief && (id === "copernicus-dem" || name === "Copernicus DEM GLO-30")) return true;
  return false;
}
