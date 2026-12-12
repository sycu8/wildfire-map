import type { Lang } from "../i18n.ts";

const vi = {
  back: "Về bản đồ",
  langLabel: "Ngôn ngữ",
  demo: "Dữ liệu minh hoạ: đám cháy, điểm nhiệt và bài báo trên trang này không có thật. Địa hình, ảnh vệ tinh, gió và OSM là thật.",
  loading: "Đang tải chi tiết đám cháy…",
  missing: "Không tìm thấy hồ sơ nguồn tin này. Đường dẫn có thể đã cũ hoặc dữ liệu chưa có.",
  titleIn: "Cháy rừng ở {place}",
  titleBare: "Cháy rừng",
  estimateTag: "Ước tính",
  stateActive: "Còn cháy",
  stateSmolder: "Có thể còn âm ỉ",
  stateQuiet: "Không thấy điểm nhiệt mới",
  intensity: "Cường độ",
  levelLow: "Thấp",
  levelMedium: "Vừa",
  levelHigh: "Cao",
  lastSeen: "Điểm nhiệt mới nhất: {when}",
  sceneTitle: "Cảnh 3D khu vực cháy",
  sceneLoad: "Xem cảnh 3D",
  sceneLoadSaveData: "Tải cảnh 3D (khoảng 1–2 MB)",
  sceneLoading: "Đang dựng cảnh 3D…",
  sceneFailed: "Thiết bị này chưa dựng được cảnh 3D.",
  scenePlay: "Chạy diễn biến",
  scenePause: "Tạm dừng",
  sceneReset: "Góc nhìn ban đầu",
  sceneBench: "Đo hiệu năng",
  sceneBenchRunning: "Đang đo… (8 giây)",
  sceneBenchResult: "{fps} khung/giây trung bình · khung chậm nhất 5%: {p95} ms · chất lượng {tier}",
  sceneTimeline: "Diễn biến",
  sceneNow: "Hiện tại",
  scenePast: "Điểm khởi phát",
  sceneFuture: "+24 giờ (ước tính)",
  sceneCaption: "Địa hình và ảnh vệ tinh là thật. Cây, lửa, khói, chim và thú là hình minh hoạ.",
  originTitle: "Điểm khởi phát",
  originBody: "Vệ tinh thấy điểm nhiệt đầu tiên lúc {when}.",
  originAt: "Tọa độ",
  originSat: "Vệ tinh",
  weatherTitle: "Gió và không khí",
  windFrom: "Gió từ hướng {dir}",
  windSpeed: "{kmh} km/h ({ms} m/s)",
  humidity: "Độ ẩm",
  temperature: "Nhiệt độ",
  weatherSource: "NOAA GFS, lượt chạy {run}, ô lưới cách {km} km",
  weatherNone: "Chưa có số liệu gió NOAA GFS cho vùng này.",
  ecmwfLine: "ECMWF ({source}) trưa {date}: {temp}°C, độ ẩm {rh}%, gió {kmh} km/h, mưa {mm} mm",
  severityTitle: "Mức độ",
  severityActive: "Có điểm nhiệt trong 24 giờ qua, nên coi như còn cháy.",
  severitySmolder: "24–48 giờ qua không có điểm nhiệt mới. Lửa có thể còn âm ỉ dưới tán rừng hoặc lớp lá khô và bùng lại.",
  severityQuiet: "Hơn 48 giờ không có điểm nhiệt mới. Có thể lửa đã tắt, nhưng mây hoặc khói có thể che vệ tinh.",
  severityCount: "{n} điểm nhiệt trong 24 giờ cuối, tổng {total} điểm",
  spreadTitle: "Lan rộng và ảnh hưởng",
  spreadArea: "Vùng có nguy cơ (24 giờ)",
  spreadHead: "Đầu lửa có thể đi",
  spreadNone: "Chưa ước tính hướng lan.",
  communes: "Xã",
  settlements: "Khu dân cư gần nhất",
  roads: "Đường",
  inPath: "trong vùng nguy cơ",
  containsOrigin: "nơi khởi phát",
  noneNearby: "Không có trong {km} km",
  osmUnavailable: "Chưa đọc được dữ liệu OpenStreetMap.",
  articlesTitle: "Tin báo liên quan",
  articlesNone: "Chưa có bài báo.",
  techDetails: "Chi tiết kỹ thuật",
  techPoints: "Các điểm nhiệt (giờ UTC, vĩ độ, kinh độ, FRP MW, vệ tinh)",
  techPerf: "Hiệu năng cảnh 3D",
  credits: "Nguồn dữ liệu",
  disclaimer: "Điểm nhiệt không phải đám cháy đã xác nhận. Mọi con số ở đây là ước tính để tham khảo; hãy làm theo hướng dẫn của kiểm lâm và chính quyền. Gọi 114 khi thấy cháy.",
  close: "Đóng",
  infoLabel: "Giải thích",
  infoEstimate: "Mọi con số trên trang này là ước tính để tham khảo. Chúng không thay thế thông báo của kiểm lâm và chính quyền địa phương.",
  infoSeverity: "Ước tính từ điểm nhiệt vệ tinh. Còn cháy: có điểm mới trong 24 giờ. Có thể âm ỉ: 24–48 giờ không có điểm mới. Cường độ theo năng lượng bức xạ (FRP) và số điểm, cùng ngưỡng với chú giải bản đồ. Mây và khói có thể che vệ tinh.",
  infoOrigin: "Điểm khởi phát là điểm nhiệt sớm nhất vệ tinh ghi được trong cụm này. Lửa có thể đã bắt đầu sớm hơn, giữa hai lần vệ tinh bay qua.",
  infoWeather: "Gió, độ ẩm và nhiệt độ lấy từ mô hình dự báo NOAA GFS (ô lưới 0,25°, khoảng 28 km), không phải trạm đo tại chỗ. Trong thung lũng và sườn núi, gió thật có thể khác nhiều.",
  infoSpread: "Vùng có nguy cơ là hình elip lan theo gió trong 24 giờ, từ mô hình đơn giản của FireTrace, không phải mô hình hành vi lửa. Mô hình chưa tính địa hình, loại nhiên liệu và lực lượng chữa cháy.",
  infoImpact: "Xã, khu dân cư và đường lấy từ OpenStreetMap (bản trích lưu sẵn trên FireTrace). OSM có thể thiếu thôn bản nhỏ hoặc đường mòn.",
  infoArticles: "Tin báo được liên kết theo vị trí và thời gian để tham khảo. Liên kết này không xác minh từng điểm nhiệt hay thay thế kết luận có căn cứ của người duyệt hồ sơ.",
  infoScene: "Cảnh dựng từ dữ liệu thật: địa hình Copernicus DEM 30 m, ảnh Landsat (NASA GIBS) và loại phủ đất ESA WorldCover. Cây mọc theo loại phủ đất. Lửa, khói, vùng cháy đen, chim và thú là hình minh hoạ theo diễn biến ước tính, không đúng từng vị trí.",
};

type DiveCopy = Record<keyof typeof vi, string>;

const en: DiveCopy = {
  back: "Back to map",
  langLabel: "Language",
  demo: "Demo data: the fire, hotspots, and articles on this page are made up. The terrain, imagery, wind, and OSM data are real.",
  loading: "Loading fire details…",
  missing: "This source record was not found. The link may be old or the data unavailable.",
  titleIn: "Forest fire in {place}",
  titleBare: "Forest fire",
  estimateTag: "Estimate",
  stateActive: "Still burning",
  stateSmolder: "May still smoulder",
  stateQuiet: "No new hotspot",
  intensity: "Intensity",
  levelLow: "Low",
  levelMedium: "Medium",
  levelHigh: "High",
  lastSeen: "Newest hotspot: {when}",
  sceneTitle: "3D view of the fire area",
  sceneLoad: "Open the 3D view",
  sceneLoadSaveData: "Load the 3D view (about 1–2 MB)",
  sceneLoading: "Building the 3D view…",
  sceneFailed: "This device could not build the 3D view.",
  scenePlay: "Play the timeline",
  scenePause: "Pause",
  sceneReset: "Reset view",
  sceneBench: "Measure performance",
  sceneBenchRunning: "Measuring… (8 seconds)",
  sceneBenchResult: "{fps} fps average · slowest 5% of frames: {p95} ms · quality {tier}",
  sceneTimeline: "Timeline",
  sceneNow: "Now",
  scenePast: "Origin",
  sceneFuture: "+24 h (estimate)",
  sceneCaption: "Terrain and imagery are real. Trees, flames, smoke, birds, and animals are illustrations.",
  originTitle: "Origin",
  originBody: "Satellites first saw a hotspot at {when}.",
  originAt: "Coordinates",
  originSat: "Satellite",
  weatherTitle: "Wind and air",
  windFrom: "Wind from the {dir}",
  windSpeed: "{kmh} km/h ({ms} m/s)",
  humidity: "Humidity",
  temperature: "Temperature",
  weatherSource: "NOAA GFS, {run} run, grid cell {km} km away",
  weatherNone: "There is no NOAA GFS wind for this area yet.",
  ecmwfLine: "ECMWF ({source}) noon {date}: {temp}°C, humidity {rh}%, wind {kmh} km/h, rain {mm} mm",
  severityTitle: "Severity",
  severityActive: "There were hotspots in the last 24 hours, so treat it as still burning.",
  severitySmolder: "No new hotspot in the last 24–48 hours. It may still smoulder under the canopy or in leaf litter and flare up again.",
  severityQuiet: "No new hotspot for over 48 hours. It may be out, but cloud or smoke can hide it from satellites.",
  severityCount: "{n} hotspots in the last 24 hours, {total} in total",
  spreadTitle: "Spread and impact",
  spreadArea: "Area at risk (24 h)",
  spreadHead: "Head of the fire could travel",
  spreadNone: "No spread direction estimated yet.",
  communes: "Communes",
  settlements: "Nearest settlements",
  roads: "Roads",
  inPath: "in the area at risk",
  containsOrigin: "where it started",
  noneNearby: "None within {km} km",
  osmUnavailable: "OpenStreetMap data could not be read.",
  articlesTitle: "Related news",
  articlesNone: "No articles yet.",
  techDetails: "Technical details",
  techPoints: "Hotspots (UTC time, latitude, longitude, FRP MW, satellite)",
  techPerf: "3D view performance",
  credits: "Data sources",
  disclaimer: "A hotspot is not a confirmed fire. Every number here is an estimate for reference; follow forest rangers and local authorities. Call 114 if you see a fire.",
  close: "Close",
  infoLabel: "Explain",
  infoEstimate: "Every number on this page is an estimate for reference. It does not replace notices from forest rangers and local authorities.",
  infoSeverity: "Estimated from satellite hotspots. Still burning: a new hotspot within 24 hours. May smoulder: none for 24–48 hours. Intensity comes from radiative power (FRP) and the number of hotspots, with the same thresholds as the map legend. Cloud and smoke can hide a fire.",
  infoOrigin: "The origin is the earliest hotspot satellites recorded in this cluster. The fire may have started earlier, between two satellite passes.",
  infoWeather: "Wind, humidity, and temperature come from the NOAA GFS forecast model (0.25° grid, about 28 km), not a station on the ground. In valleys and on slopes the real wind can differ a lot.",
  infoSpread: "The area at risk is a wind-driven ellipse for 24 hours from FireTrace's simple model, not a fire behaviour model. It does not account for terrain, fuel type, or firefighting.",
  infoImpact: "Communes, settlements, and roads come from OpenStreetMap (an extract stored on FireTrace). OSM can miss small hamlets or tracks.",
  infoArticles: "News is linked by location and time for reference. This does not verify individual hotspots or replace an evidence-based case review.",
  infoScene: "Built from real data: Copernicus DEM 30 m terrain, Landsat imagery (NASA GIBS), and ESA WorldCover land cover. Trees follow the land cover. Flames, smoke, the burnt area, birds, and animals illustrate the estimated timeline, not exact positions.",
};

export const DIVE_COPY: Record<Lang, DiveCopy> = { vi, en };
export type DiveKey = keyof typeof vi;

export function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => (key in values ? String(values[key]) : match));
}

const COMPASS = {
  vi: ["bắc", "bắc đông bắc", "đông bắc", "đông đông bắc", "đông", "đông đông nam", "đông nam", "nam đông nam", "nam", "nam tây nam", "tây nam", "tây tây nam", "tây", "tây tây bắc", "tây bắc", "bắc tây bắc"],
  en: ["north", "north-northeast", "northeast", "east-northeast", "east", "east-southeast", "southeast", "south-southeast", "south", "south-southwest", "southwest", "west-southwest", "west", "west-northwest", "northwest", "north-northwest"],
};

export function compass16(deg: number, lang: Lang): string {
  const index = Math.round((((deg % 360) + 360) % 360) / 22.5) % 16;
  return COMPASS[lang][index];
}

/** Eight points, matching the plain spread sentence from the API. */
export function compass8(deg: number, lang: Lang): string {
  const index = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return COMPASS[lang][index * 2];
}

export function formatNumber(value: number, lang: Lang, digits = 1): string {
  return new Intl.NumberFormat(lang === "vi" ? "vi-VN" : "en-GB", { maximumFractionDigits: digits }).format(value);
}

/** "06Z 19/10" from "20261019T06Z". */
export function gfsRun(run: string): string {
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})Z$/.exec(run);
  return match ? `${match[4]}Z ${match[3]}/${match[2]}` : run;
}
