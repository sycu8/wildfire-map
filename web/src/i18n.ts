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
    pageTitle: "FireTrace — Nơi vệ tinh ghi nhận nhiệt",
    pageDescription:
      "Bản đồ nhiệt vệ tinh tại Việt Nam. Mỗi điểm là nơi vệ tinh ghi nhận nhiệt, chưa phải đám cháy đã được xác nhận.",
    subtitle: "Nơi vệ tinh ghi nhận nhiệt",
    skip: "Tới bản đồ",
    satellite: "Ảnh vệ tinh",
    artistic: "Bản đồ vẽ",
    flat: "Bản đồ phẳng",
    relief: "Bản đồ 3D",
    flatAction: "Bản đồ phẳng",
    reliefAction: "Bản đồ 3D",
    reliefPressed: "Đang xem bản đồ 3D",
    flatPressed: "Đang xem bản đồ phẳng",
    h24: "24 giờ",
    d7: "7 ngày",
    d30: "30 ngày",
    y1: "1 năm",
    y5: "5 năm",
    fallbackTotals: "Đếm từng điểm vì bảng ngày chưa đủ.",
    disclaimer: "Đây không phải dịch vụ cảnh báo chính thức.",
    aboutLink: "Giới thiệu",
    aboutTitle: "Về FireTrace",
    aboutWhat:
      "FireTrace là bản đồ những nơi vệ tinh ghi nhận nhiệt tại Việt Nam. Mỗi điểm chưa phải đám cháy đã có người kiểm tra.",
    aboutUpdate:
      "Giờ trên bản đồ là lần vệ tinh ghi nhận nhiệt mới nhất, theo giờ Việt Nam (UTC+7). Dữ liệu được làm mới nhiều lần trong ngày. Vệ tinh không gửi số liệu ngay.",
    aboutContact:
      "Trang này không có hộp thư riêng. Đây không phải dịch vụ cảnh báo chính thức. Khi có việc khẩn, hãy gọi 114 (cứu hỏa).",
    homeLink: "Về bản đồ",
    demoLong: "Dữ liệu minh hoạ",
    demoShort: "Minh hoạ",
    updated: "Cập nhật",
    until: "Hiện đến",
    firms: "Mỗi điểm là nơi vệ tinh ghi nhận nhiệt, chưa phải đám cháy đã được xác nhận.",
    loading: "Đang tải…",
    updating: "Đang cập nhật dữ liệu",
    empty: "Không có điểm nhiệt trong khoảng thời gian này.",
    error: "Chưa tải được dữ liệu. Kiểm tra mạng rồi thử lại.",
    errorRange: "Khoảng thời gian này dài hơn mức máy chủ cho phép. Hãy chọn một năm hoặc ngắn hơn.",
    yearSlice: "Bản đồ đang hiện năm {year}. Số ở cuối thanh là tổng cả 5 năm.",
    total: "Điểm nhiệt",
    heat: "Cường độ cháy",
    list: "Tỉnh thành",
    islands: "Đặc khu Hoàng Sa (TP Đà Nẵng) và Đặc khu Trường Sa (tỉnh Khánh Hòa)",
    islandHoangShort: "Hoàng Sa",
    islandHoangFull: "Đặc khu Hoàng Sa (TP Đà Nẵng)",
    islandTruongShort: "Trường Sa",
    islandTruongFull: "Đặc khu Trường Sa (tỉnh Khánh Hòa)",
    close: "Đóng",
    details: "Chi tiết",
    confidence: "Độ tin cậy",
    sat: "Vệ tinh",
    detected: "Lúc ghi nhận",
    sources: "Nguồn",
    point: "điểm",
    points: "điểm",
    showingHeat: "Quá nhiều điểm để vẽ từng điểm. Bản đồ đang hiện vùng nhiệt của cả {total} điểm.",
    showingColumns: "Quá nhiều điểm để vẽ từng điểm. Bản đồ đang hiện cột nhiệt cho cả {total} điểm.",
    showingDots: "Đang hiện {shown} điểm mới nhất trong số {total}.",
    cursorOff: "Thanh thời gian tắt vì có quá nhiều điểm. Số liệu tính cho cả khoảng.",
    sheetOpen: "Mở chi tiết",
    sheetClose: "Thu gọn",
    mapLabel: "Bản đồ",
    panelLabel: "Chi tiết tỉnh thành",
    reliefOff: "Bản đồ 3D đang tắt.",
    reliefDemo:
      "Địa hình minh hoạ trên máy dev, có đường bờ geoBoundaries Việt Nam (VNM-ADM0-46766057, CC BY 4.0).",
    reliefLive: "Địa hình lấy từ ảnh độ cao trên máy chủ.",
    terrainLead: "Địa hình 3D.",
    terrainFlat: "Đang xem bản đồ phẳng. Bấm Bản đồ 3D để thấy địa hình.",
    langLabel: "Ngôn ngữ",
    langVi: "VI – Tiếng Việt",
    langEn: "EN – Tiếng Anh",
    modeLabel: "Kiểu bản đồ",
    windowLabel: "Khoảng thời gian",
    reliefLabel: "Bản đồ phẳng hoặc 3D",
    helpLabel: "Mở hướng dẫn",
    creditLabel: "Nguồn ảnh bản đồ",
    utc: "UTC+7",
    gibsLead: "Ảnh vệ tinh của NASA.",
    gibsNote: "Ảnh vệ tinh NASA GIBS Blue Marble, tháng 1 năm 2004.",
    artisticLead: "Bản đồ vẽ.",
    sentinelLead: "Ảnh Sentinel-2.",
    satelliteLead: "Ảnh vệ tinh.",
    infoFrpLabel: "Giải thích cường độ cháy",
    infoFrp: "Cường độ cháy là độ mạnh của nhiệt mà vệ tinh đo được. Số càng cao, nhiệt càng mạnh. Tên kỹ thuật là FRP.",
    infoDetectionLabel: "Giải thích điểm trên bản đồ",
    infoDetection: "Mỗi điểm là nơi vệ tinh ghi nhận nhiệt. Đó chưa phải đám cháy đã có người kiểm tra.",
    infoWindowLabel: "Giải thích khoảng thời gian",
    infoWindow: "Các nút 24 giờ, 7 ngày, 30 ngày, 1 năm và 5 năm chọn khoảng thời gian. Nút 5 năm lấy năm năm tính tới hôm nay. Số liệu là cả khoảng đó. Bản đồ vẽ từng năm theo thanh thời gian.",
    infoModeLabel: "Giải thích kiểu bản đồ",
    infoMode: "Ảnh vệ tinh là ảnh chụp từ trên cao. Bản đồ vẽ dùng cùng ảnh đó, trên nền sáng, kèm đường đồng mức.",
    infoIslandsLabel: "Giải thích hai đặc khu",
    infoIslands:
      "Đặc khu Hoàng Sa (TP Đà Nẵng) và Đặc khu Trường Sa (tỉnh Khánh Hòa) là hai vùng của Việt Nam. Tên và đường bao vẫn hiện trên biển.",
    infoFreshLabel: "Giải thích lần cập nhật",
    infoFresh: "Cập nhật là lần cuối dữ liệu được làm mới. Vệ tinh không gửi số liệu ngay.",
    infoConfidenceLabel: "Giải thích độ tin cậy",
    infoConfidence:
      "Độ tin cậy là mức vệ tinh chắc rằng nó ghi nhận nhiệt: thấp, bình thường hoặc cao. Một số vệ tinh ghi phần trăm. Nó không xác nhận có cháy.",
    infoLabelLabel: "Giải thích nhãn điểm nóng",
    infoLabel:
      "Chỉ hiện điểm có lớp phủ WorldCover là rừng cây (10) hoặc rừng ngập mặn (95). Điểm chưa có lớp phủ, đất trồng kể cả Sơn La, đất xây dựng, và lớp khác bị ẩn. 'Điểm nhiệt trong vùng rừng' khi lớp phủ là rừng, độ tin cậy không thấp, và có thêm một lần vệ tinh thấy nhiệt trong 24 giờ, cách dưới 1 km. Điểm rừng không đủ điều kiện đó vẫn hiện. Nhiệt quanh năm (ít nhất 8 tháng trong 12 tháng, không dồn vào tháng 2–4) bị ẩn. Cháy lặp theo mùa vẫn hiện. Giờ lưu ở UTC và hiện theo UTC+7.",
    infoCoverLabel: "Giải thích loại rừng",
    infoCover: "Loại rừng lấy từ bản đồ ESA WorldCover. Đó không phải kiểm tra dưới đất.",
    infoWeatherLabel: "Giải thích thời tiết",
    infoWeather: "Thời tiết là số NASA POWER của ngày đó, theo giờ Việt Nam. Đây không phải dự báo.",
    infoAreaLabel: "Giải thích diện tích cháy",
    infoArea: "Diện tích cháy chỉ hiện khi có số đã kiểm. Vệt pixel của vệ tinh không phải diện tích cháy.",
    infoSusceptibilityLabel: "Giải thích mức dễ cháy theo loại rừng",
    infoSusceptibility:
      "Thang của Nguyễn Ngọc Thạch, Đặng Ngô Bảo Toàn, Phạm Xuân Cảnh (2017), Bảng 2, chỉ cho Sơn La. Các lớp là rừng lá rộng thường xanh giàu (IIIa), nương rẫy, và tre, nứa, Loi, rừng phục hồi (NR), rừng trồng thông hoặc keo (RT). Đất trồng ở Sơn La không hiện trên bản đồ. Tên lớp nương rẫy vẫn nằm trong thang. Loại rừng khác chưa khớp thì hiện không có dữ liệu. Bài báo không được chép bản đồ.",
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
      "Không phải điểm trên bản đồ. Nguyễn Ngọc Thạch, Đặng Ngô Bảo Toàn, Phạm Xuân Cảnh (2017) mô tả mức dễ cháy và ghi nhận lịch sử cháy ở Sơn La.",
    fireBefore: "Ảnh trước",
    fireAfter: "Ảnh sau",
    fireNews: "Tin và báo cáo",
    fireMissing: "Chưa có hồ sơ thêm cho điểm này.",
    fireHum: "ẩm",
    fireWind: "gió",
    fireRain: "mưa",
    infoTimelineLabel: "Giải thích thanh thời gian",
    infoTimeline: "Kéo thanh để xem điểm nhiệt đến lúc bạn chọn. Nếu có quá nhiều điểm, thanh tắt và số liệu tính cho cả khoảng.",
    tourModeTitle: "Ảnh hay bản đồ vẽ",
    tourModeBody: "Đổi giữa ảnh vệ tinh và bản đồ vẽ. Đây không phải dịch vụ cảnh báo chính thức.",
    tourReliefTitle: "Bản đồ 3D",
    tourReliefBody:
      "Khi đang xem bản đồ 3D, nút hiện Bản đồ phẳng. Bấm để nhìn từ trên xuống. Khi đang xem bản đồ phẳng, nút hiện Bản đồ 3D. Bấm để thấy địa hình. Máy nhỏ mở sẵn bản đồ phẳng.",
    tourWindowTitle: "Khoảng thời gian",
    tourWindowBody: "Chọn 24 giờ, 7 ngày, 30 ngày, 1 năm hoặc 5 năm. 5 năm tính tới hôm nay và bản đồ vẽ từng năm.",
    tourTimelineTitle: "Kéo theo thời gian",
    tourTimelineBody: "Kéo thanh để xem điểm nhiệt xuất hiện tới lúc bạn chọn.",
    tourLangTitle: "Đổi ngôn ngữ",
    tourLangBody: "Chuyển giữa tiếng Việt và tiếng Anh.",
    tourListTitle: "Tỉnh và điểm nhiệt",
    tourListBody: "Bấm một tỉnh trong danh sách, hoặc bấm một điểm trên bản đồ, để xem chi tiết.",
    tourInfoTitle: "Nút giải thích",
    tourInfoBody: "Bấm ⓘ cạnh một từ để đọc nghĩa ngắn. Bấm ra ngoài, nút đóng, hoặc Esc để tắt.",
    call114Title: "Gọi cứu hỏa",
    call114Body: "Cảnh sát phòng cháy, chữa cháy và cứu nạn, cứu hộ.",
    infoCall114Label: "Giải thích số 114",
    infoCall114:
      "114 là tổng đài của Cảnh sát phòng cháy, chữa cháy và cứu nạn, cứu hộ. Chỉ gọi khi có cháy, nổ, tai nạn hoặc sự cố. Điểm nhiệt trên bản đồ chưa phải đám cháy đã xác nhận.",
    provincePage: "Mở trang tỉnh",
    zonePage: "Mở trang đặc khu",
    checklistLink: "Việc nên làm khi ở gần cháy rừng",
    backMap: "Về bản đồ",
    recentHotspots: "Điểm nhiệt 7 ngày gần đây",
    stats7: "7 ngày",
    stats30: "30 ngày",
    noHotspots: "Không có điểm nhiệt trong 7 ngày này.",
    notices: "Thông báo",
    noNotices: "Chưa có thông báo trên trang này.",
    pageMissing: "Không có trang này.",
    infoHotspotLabel: "Giải thích điểm nhiệt",
    infoHotspot: "Điểm nhiệt là chỗ vệ tinh thấy nhiệt. Đó chưa phải đám cháy đã được kiểm tra dưới đất.",
    infoStatsLabel: "Giải thích số liệu",
    infoStats: "7 ngày và 30 ngày là số ngày theo giờ UTC, tính cả hôm nay. Số đếm là điểm nhiệt vệ tinh, không phải số đám cháy đã xác nhận.",
    tourBack: "Trước",
    tourNext: "Tiếp",
    tourSkip: "Bỏ qua",
    tourDone: "Xong",
    tourStep: "Bước",
    layers: "Lớp bản đồ",
    layerImagery: "Ảnh",
    layerBurn: "Vùng cháy",
    layerPath: "Đường cháy lan thực tế",
    layerFront: "Mép lửa",
    layerContours: "Đường đồng mức",
    layerLabels: "Nhãn",
    layerHotspots: "Điểm nhiệt",
    layerProvinces: "Ranh giới",
    play: "Phát",
    pause: "Dừng",
    fireTour: "Xem các đám lớn",
    dockToggle: "Biểu đồ",
    dockHide: "Ẩn biểu đồ",
    chartHotspots: "Số điểm nhiệt",
    chartFrp: "Cường độ cháy",
    chartElev: "Độ cao",
    compareTitle: "Trước và sau",
    compareChip: "Trước/sau",
    compareBefore: "Trước",
    compareAfter: "Sau",
    reliefTerrarium:
      "Địa hình Terrarium từ SRTM (công cộng, USGS). Khi máy chủ có ảnh Copernicus DEM, bản đồ dùng ảnh đó.",
    infoLayersLabel: "Giải thích lớp bản đồ",
    infoLayers: "Bật hoặc tắt ảnh, vùng cháy, đường cháy lan thực tế, mép lửa, ước tính cháy lan, đường đồng mức, nhãn và điểm nhiệt.",
    infoCompareLabel: "Giải thích ảnh trước và sau",
    infoCompare: "Trước là ảnh màu thật. Sau là ảnh làm nổi vùng cháy. Kéo thanh để so hai ảnh.",
    layerSpread: "Ước tính cháy lan",
    spreadTitle: "Ước tính cháy lan",
    spreadEstimate: "ước tính từ mô hình",
    spreadDemo: "Mô phỏng",
    spreadDemoNote: "Chưa có dữ liệu gió đã lưu. Bản đồ đang dùng gió mô phỏng.",
    spreadLiveNote: "Gió, độ ẩm và nhiệt độ lấy từ dữ liệu đã lưu.",
    spreadTemp: "Nhiệt độ",
    spreadHumidity: "Độ ẩm",
    spreadWind: "Gió",
    spreadFrom: "Gió thổi từ",
    spreadToward: "Thổi về hướng",
    spreadKm: "Lan khoảng {km} km sau {hours} giờ",
    spreadLead: "Có thể lan về hướng {direction} khoảng {km} km trong {hours} giờ tới (ước tính từ mô hình)",
    spreadLeadShort: "Có thể lan chưa tới 1 km về hướng {direction} trong {hours} giờ tới (ước tính từ mô hình)",
    spreadNorth: "Bắc",
    spreadNorthEast: "Đông Bắc",
    spreadEast: "Đông",
    spreadSouthEast: "Đông Nam",
    spreadSouth: "Nam",
    spreadSouthWest: "Tây Nam",
    spreadWest: "Tây",
    spreadNorthWest: "Tây Bắc",
    spreadWindLight: "Gió nhẹ",
    spreadWindModerate: "Gió vừa",
    spreadWindStrong: "Gió mạnh",
    spreadAirDry: "Không khí khô",
    spreadAirMid: "Không khí ẩm vừa",
    spreadAirHumid: "Không khí ẩm",
    spreadFeelCool: "Mát",
    spreadFeelMild: "Ấm",
    spreadFeelHot: "Nóng",
    spreadFeelVeryHot: "Rất nóng",
    spreadConditions: "{feel}, khoảng {c} °C. {wind}. {air}.",
    spreadTechnical: "Chi tiết kỹ thuật",
    spreadRun: "Lần chạy GFS",
    spreadRunNone: "Chưa có lần chạy nào được lưu.",
    spreadIndex: "Chỉ số mô hình",
    spreadEmpty: "Hiện chưa có điểm nhiệt nào.",
    spreadOff: "Lớp ước tính cháy lan đang tắt.",
    spreadHorizon: "Số giờ tới",
    spreadHour: "{hours} giờ",
    infoSpreadLabel: "Giải thích ước tính cháy lan",
    infoSpread:
      "Đây là ước tính từ mô hình, không phải đám cháy đã được xác nhận. Vùng cháy lan trên bản đồ lớn dần khi bạn bấm phát hoặc kéo thanh thời gian. Khi vùng lan còn nhỏ, mũi tên được vẽ dài hơn để dễ thấy hướng. Số km trong bảng là khoảng cách do mô hình ước tính.",
    infoSpreadSourceLabel: "Nguồn gió và độ ẩm",
    infoSpreadSourceDemo:
      "Chưa có dữ liệu thời tiết đã lưu. Gió trên bản đồ là gió mô phỏng, chỉ để minh họa hướng lan, không phải số đo thật.",
    infoSpreadSourceLive:
      "Nhiệt độ, độ ẩm và gió lấy từ dự báo NOAA GFS 0,25°, dữ liệu công khai của Cơ quan Khí quyển và Đại dương Quốc gia Hoa Kỳ (NOAA), qua NOMADS. Bản đồ dùng dữ liệu đã lưu, cập nhật khoảng 6 giờ một lần.",
    infoIndexLabel: "Giải thích chỉ số mô hình",
    infoIndex:
      "Chỉ số mô hình gộp độ ẩm, nhiệt độ và gió thành một số từ 0 đến 100. Số càng cao thì trời càng khô, nóng và gió càng mạnh. Đây không phải cảnh báo cháy chính thức.",
  },
  {
    pageTitle: "FireTrace — Where a satellite recorded heat",
    pageDescription:
      "A map of satellite heat in Vietnam. Each dot is where a satellite recorded heat, not a confirmed fire.",
    subtitle: "Where a satellite recorded heat",
    skip: "Skip to map",
    satellite: "Satellite",
    artistic: "Drawn map",
    flat: "Flat map",
    relief: "3D map",
    flatAction: "Flat map",
    reliefAction: "3D map",
    reliefPressed: "3D map is on",
    flatPressed: "Flat map is on",
    h24: "24 hours",
    d7: "7 days",
    d30: "30 days",
    y1: "1 year",
    y5: "5 years",
    fallbackTotals: "Counted spot by spot. The daily table is not complete.",
    disclaimer: "This is not an official warning service.",
    aboutLink: "About",
    aboutTitle: "About FireTrace",
    aboutWhat:
      "FireTrace is a map of places a satellite recorded heat in Vietnam. A dot is not a fire someone has checked.",
    aboutUpdate:
      "The time on the map is the latest heat a satellite recorded, in Vietnam time (UTC+7). The feed is refreshed several times a day. Satellites do not send data instantly.",
    aboutContact:
      "This page has no separate inbox. This is not an official warning service. In an emergency, call 114 (fire).",
    homeLink: "Back to the map",
    demoLong: "Demo data",
    demoShort: "Demo",
    updated: "Updated",
    until: "Show until",
    firms: "Each dot is a place a satellite recorded heat, not a confirmed fire.",
    loading: "Loading…",
    updating: "Updating data",
    empty: "No heat spots in this period.",
    error: "Could not load the data. Check the network and try again.",
    errorRange: "This time span is longer than the server allows. Choose a year or a shorter period.",
    yearSlice: "The map is showing {year}. The totals at the end of the bar cover all five years.",
    total: "Heat spots",
    heat: "Fire intensity",
    list: "Provinces",
    islands: "Đặc khu Hoàng Sa (TP Đà Nẵng) and Đặc khu Trường Sa (tỉnh Khánh Hòa)",
    islandHoangShort: "Hoang Sa",
    islandHoangFull: "Hoang Sa Special Zone (Da Nang)",
    islandTruongShort: "Truong Sa",
    islandTruongFull: "Truong Sa Special Zone (Khanh Hoa)",
    close: "Close",
    details: "Details",
    confidence: "Confidence",
    sat: "Satellite",
    detected: "Recorded",
    sources: "Sources",
    point: "point",
    points: "points",
    showingHeat: "Too many spots to draw one by one. The map shows heat areas for all {total} detections.",
    showingColumns: "Too many spots to draw one by one. The map shows heat columns for all {total} detections.",
    showingDots: "Showing the latest {shown} of {total} spots.",
    cursorOff: "The time bar is off because there are too many spots. The numbers cover the whole period.",
    sheetOpen: "Show details",
    sheetClose: "Collapse",
    mapLabel: "Map",
    panelLabel: "Province details",
    reliefOff: "The 3D view is off.",
    reliefDemo:
      "Demo terrain on the dev server, using the geoBoundaries Viet Nam coast (VNM-ADM0-46766057, CC BY 4.0).",
    reliefLive: "Terrain comes from the elevation images on the server.",
    terrainLead: "3D terrain.",
    terrainFlat: "The flat map is on. Press 3D map to show the terrain.",
    langLabel: "Language",
    langVi: "VI – Vietnamese",
    langEn: "EN – English",
    modeLabel: "Map style",
    windowLabel: "Time span",
    reliefLabel: "Flat or 3D map",
    helpLabel: "Open the guide",
    creditLabel: "Map image credit",
    utc: "UTC+7",
    gibsLead: "NASA satellite image.",
    gibsNote: "NASA GIBS Blue Marble satellite image, January 2004.",
    artisticLead: "Drawn map.",
    sentinelLead: "Sentinel-2 image.",
    satelliteLead: "Satellite image.",
    infoFrpLabel: "Explain fire intensity",
    infoFrp: "Fire intensity is the strength of the heat the satellite measured. A higher number means stronger heat. The technical name is FRP.",
    infoDetectionLabel: "Explain a map dot",
    infoDetection: "A dot is a place a satellite recorded heat. It is not a fire someone has checked.",
    infoWindowLabel: "Explain the time span",
    infoWindow: "The 24 hour, 7 day, 30 day, 1 year, and 5 year buttons pick a period. The 5 year button covers the five years up to today. The numbers cover that whole span. The map draws one year at a time as you move the time bar.",
    infoModeLabel: "Explain the map style",
    infoMode: "Satellite is a photo from above. Drawn map uses that same photo on a light background, with contour lines.",
    infoIslandsLabel: "Explain the two special zones",
    infoIslands:
      "Đặc khu Hoàng Sa (TP Đà Nẵng) and Đặc khu Trường Sa (tỉnh Khánh Hòa) are two Vietnamese zones. Their names and outlines stay on the sea.",
    infoFreshLabel: "Explain the update time",
    infoFresh: "Updated is the last time this data was refreshed. Satellites do not send data instantly.",
    infoConfidenceLabel: "Explain confidence",
    infoConfidence:
      "Confidence is how sure the satellite is that it recorded heat: low, normal, or high. Some satellites use a percent. It does not confirm a fire.",
    infoLabelLabel: "Explain the heat label",
    infoLabel:
      "Only a WorldCover tree-cover (10) or mangrove (95) point stays on the map. A point with no class, cropland including Sơn La, built-up, and any other class is hidden. 'Hotspot in forest' needs forest cover, confidence that is not low, and another pass within 24 hours and about 1 km. A forest point without that second pass stays on the map. Year-round heat (at least 8 of 12 months, and not concentrated in February–April) is hidden. Repeat seasonal burning stays. Times are stored in UTC and shown in UTC+7.",
    infoCoverLabel: "Explain forest type",
    infoCover: "Forest type comes from the ESA WorldCover map. It is not a check on the ground.",
    infoWeatherLabel: "Explain the weather",
    infoWeather: "Weather is the NASA POWER number for that day, in Vietnam time. It is not a forecast.",
    infoAreaLabel: "Explain burned area",
    infoArea: "Burned area appears only when a checked number exists. A satellite pixel is not a burned area.",
    infoSusceptibilityLabel: "Explain forest-type susceptibility",
    infoSusceptibility:
      "Classes from Nguyễn Ngọc Thạch, Đặng Ngô Bảo Toàn, Phạm Xuân Cảnh (2017), Table 2, for Sơn La only. The classes are rich evergreen broadleaf (IIIa), a swidden field (nương rẫy), and bamboo, nứa, Loi, regenerating forest (NR), and pine or acacia plantation (RT). Cropland in Sơn La is not shown on the map. The scale still names a swidden field. Any other forest type with no match shows no data. The paper's maps are not copied.",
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
      "Not map points. Nguyễn Ngọc Thạch, Đặng Ngô Bảo Toàn, Phạm Xuân Cảnh (2017) describe fire susceptibility and a historical record for Sơn La.",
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
    tourReliefTitle: "3D map",
    tourReliefBody:
      "While the 3D map is on, the button reads Flat map. Press it to look straight down. While the flat map is on, the button reads 3D map. Press it to show the terrain. A small device starts flat.",
    tourWindowTitle: "Time span",
    tourWindowBody: "Choose 24 hours, 7 days, 30 days, 1 year, or 5 years. Five years runs up to today, and the map draws one year at a time.",
    tourTimelineTitle: "Move through time",
    tourTimelineBody: "Drag the bar to show heat spots up to the moment you pick.",
    tourLangTitle: "Change language",
    tourLangBody: "Switch between Vietnamese and English.",
    tourListTitle: "Provinces and heat spots",
    tourListBody: "Click a province in the list, or a dot on the map, to see details.",
    tourInfoTitle: "Explain buttons",
    tourInfoBody: "Click ⓘ next to a word for a short meaning. Click outside, the close button, or Esc to dismiss.",
    call114Title: "Call fire and rescue",
    call114Body: "Vietnam fire and rescue.",
    infoCall114Label: "Explain 114",
    infoCall114:
      "114 is the switchboard of Vietnam's fire and rescue police. Call only for a fire, explosion, accident, or incident. A hotspot on the map is not a confirmed fire.",
    provincePage: "Open province page",
    zonePage: "Open special zone page",
    checklistLink: "What to do near a forest fire",
    backMap: "Back to the map",
    recentHotspots: "Hotspots in the last 7 days",
    stats7: "7 days",
    stats30: "30 days",
    noHotspots: "No hotspots in these 7 days.",
    notices: "Notices",
    noNotices: "No notices on this page yet.",
    pageMissing: "This page is not available.",
    infoHotspotLabel: "Explain hotspot",
    infoHotspot: "A hotspot is a place a satellite saw heat. It is not a fire someone has confirmed on the ground.",
    infoStatsLabel: "Explain the numbers",
    infoStats: "7 days and 30 days are UTC calendar days, including today. The count is satellite hotspots, not confirmed fires.",
    tourBack: "Back",
    tourNext: "Next",
    tourSkip: "Skip",
    tourDone: "Done",
    tourStep: "Step",
    layers: "Map layers",
    layerImagery: "Image",
    layerBurn: "Burned area",
    layerPath: "Observed fire spread",
    layerFront: "Fire edge",
    layerContours: "Contour lines",
    layerLabels: "Labels",
    layerHotspots: "Heat spots",
    layerProvinces: "Borders",
    play: "Play",
    pause: "Pause",
    fireTour: "Show large fires",
    dockToggle: "Charts",
    dockHide: "Hide charts",
    chartHotspots: "Heat spots",
    chartFrp: "Fire intensity",
    chartElev: "Elevation",
    compareTitle: "Before and after",
    compareChip: "Before/after",
    compareBefore: "Before",
    compareAfter: "After",
    reliefTerrarium:
      "Terrain is a Terrarium grid from SRTM (public domain, U.S. Geological Survey). When this site has Copernicus DEM images, the map uses those.",
    infoLayersLabel: "Explain map layers",
    infoLayers: "Turn the image, burned area, observed fire spread, fire edge, fire spread estimate, contour lines, labels, and heat spots on or off.",
    infoCompareLabel: "Explain before and after",
    infoCompare: "Before is a true-colour photo. After is a photo that makes the burned area stand out. Drag to compare them.",
    layerSpread: "Fire spread estimate",
    spreadTitle: "Fire spread estimate",
    spreadEstimate: "model estimate",
    spreadDemo: "Simulation",
    spreadDemoNote: "No stored wind yet. The map is using simulated wind.",
    spreadLiveNote: "Wind, humidity, and temperature come from the stored copy.",
    spreadTemp: "Temperature",
    spreadHumidity: "Humidity",
    spreadWind: "Wind",
    spreadFrom: "Wind from the",
    spreadToward: "Blowing toward the",
    spreadKm: "About {km} km after {hours} hours",
    spreadLead: "May spread about {km} km to the {direction} in the next {hours} hours (model estimate)",
    spreadLeadShort: "May spread under 1 km to the {direction} in the next {hours} hours (model estimate)",
    spreadNorth: "north",
    spreadNorthEast: "north-east",
    spreadEast: "east",
    spreadSouthEast: "south-east",
    spreadSouth: "south",
    spreadSouthWest: "south-west",
    spreadWest: "west",
    spreadNorthWest: "north-west",
    spreadWindLight: "Light wind",
    spreadWindModerate: "Moderate wind",
    spreadWindStrong: "Strong wind",
    spreadAirDry: "Dry air",
    spreadAirMid: "Moderate humidity",
    spreadAirHumid: "Humid air",
    spreadFeelCool: "Cool",
    spreadFeelMild: "Mild",
    spreadFeelHot: "Hot",
    spreadFeelVeryHot: "Very hot",
    spreadConditions: "{feel}, about {c} °C. {wind}. {air}.",
    spreadTechnical: "Technical details",
    spreadRun: "GFS run",
    spreadRunNone: "No stored run yet.",
    spreadIndex: "Model index",
    spreadEmpty: "No heat spots up to this moment.",
    spreadOff: "The spread estimate layer is off.",
    spreadHorizon: "Hours ahead",
    spreadHour: "{hours} h",
    infoSpreadLabel: "Explain the spread estimate",
    infoSpread:
      "This is a model estimate, not a confirmed fire. The shape grows when you play or drag the time bar. If the spread is short, the arrow is drawn longer so the direction is visible. The kilometres in the panel are the model distance.",
    infoSpreadSourceLabel: "Wind and humidity source",
    infoSpreadSourceDemo: "No weather is stored yet. The wind on the map is a simulation, so you can see the spread direction. It is not a measurement.",
    infoSpreadSourceLive:
      "Temperature, humidity, and wind come from the NOAA GFS 0.25° forecast, U.S. National Oceanic and Atmospheric Administration (NOAA) public data, via NOMADS. The map only reads the stored copy, about every 6 hours.",
    infoIndexLabel: "Explain the model index",
    infoIndex:
      "The model index turns humidity, temperature, and wind into a number from 0 to 100. A higher number means drier, hotter air and stronger wind. It is not an official fire warning.",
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
  fwi: "Chỉ số mô hình",
  "Canadian Fire Weather Index": "Chỉ số mô hình",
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
  fwi: "Chỉ số mô hình.",
  "Canadian Fire Weather Index": "Chỉ số mô hình.",
};

const SOURCE_LEAD_EN: Record<string, string> = {
  "nasa-firms": "Hotspots in forest from NASA FIRMS.",
  "NASA FIRMS": "Hotspots in forest from NASA FIRMS.",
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
  fwi: "Model index.",
  "Canadian Fire Weather Index": "Model index.",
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

function isModelIndex(id: string, name: string): boolean {
  return id === "fwi" || name === "Canadian Fire Weather Index";
}

export function sourceName(id: string, name: string, lang: Lang): string {
  if (isModelIndex(id, name)) return lang === "vi" ? "Chỉ số mô hình" : "Model index";
  if (lang === "en") return name;
  return SOURCE_NAME_VI[id] ?? SOURCE_NAME_VI[name] ?? name;
}

function sourceLead(id: string, name: string, lang: Lang): string {
  if (isModelIndex(id, name)) return lang === "vi" ? "Chỉ số mô hình." : "Model index.";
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
