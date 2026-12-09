/** Public geographic profiles; historical incident counts are never derived from satellite detections. */
type Lang = "vi" | "en";
type Pair = readonly [string,string];
type Region = "north" | "central" | "mixed" | "south";
type Geo = readonly [string,string,string,Region];
const geography: readonly Geo[] = [
  [
    "ha-noi",
    "Đồng bằng sông Hồng, có vùng đồi núi phía Tây.",
    "Red River Delta with western hills.",
    "north"
  ],
  [
    "cao-bang",
    "Miền núi biên giới Đông Bắc, địa hình đá vôi và thung lũng.",
    "Northeastern border mountains, limestone terrain and valleys.",
    "north"
  ],
  [
    "tuyen-quang",
    "Vùng núi phía Bắc, bao gồm địa bàn Hà Giang trước sáp nhập.",
    "Northern mountains, including former Ha Giang.",
    "north"
  ],
  [
    "dien-bien",
    "Miền núi Tây Bắc, có thung lũng Điện Biên và biên giới với Lào.",
    "Northwestern mountains, Dien Bien valley and Laos border.",
    "north"
  ],
  [
    "lai-chau",
    "Vùng núi cao Tây Bắc, thượng nguồn sông Đà.",
    "Northwestern highlands, upper Da River.",
    "north"
  ],
  [
    "son-la",
    "Cao nguyên và núi Tây Bắc, lưu vực sông Đà.",
    "Northwestern plateaus and mountains in the Da River basin.",
    "north"
  ],
  [
    "lao-cai",
    "Vùng núi Hoàng Liên Sơn và lưu vực sông Hồng, gồm Yên Bái trước đây.",
    "Hoang Lien Son mountains and Red River basin, including former Yen Bai.",
    "north"
  ],
  [
    "thai-nguyen",
    "Vùng chuyển tiếp trung du và miền núi phía Bắc, gồm Bắc Kạn trước đây; giáp Cao Bằng, Lạng Sơn, Bắc Ninh, Hà Nội, Phú Thọ và Tuyên Quang.",
    "Northern midlands and mountains, including former Bac Kan; borders Cao Bang, Lang Son, Bac Ninh, Hanoi, Phu Tho and Tuyen Quang.",
    "north"
  ],
  [
    "lang-son",
    "Tỉnh biên giới Đông Bắc giáp Quảng Tây (Trung Quốc), địa hình núi đá vôi và lưu vực sông Kỳ Cùng, sông Thương.",
    "Northeastern border province facing Guangxi (China), with limestone mountains and Ky Cung and Thuong river basins.",
    "north"
  ],
  [
    "quang-ninh",
    "Vùng ven biển Đông Bắc, có núi, đảo và biên giới với Trung Quốc.",
    "Northeastern coast with mountains, islands and a border with China.",
    "north"
  ],
  [
    "bac-ninh",
    "Đồng bằng và trung du phía Bắc, gồm Bắc Giang trước đây.",
    "Northern delta and midlands, including former Bac Giang.",
    "north"
  ],
  [
    "phu-tho",
    "Trung du và miền núi, gồm Vĩnh Phúc và Hòa Bình trước đây.",
    "Northern midlands and mountains, including former Vinh Phuc and Hoa Binh.",
    "north"
  ],
  [
    "hai-phong",
    "Vùng đồng bằng và ven biển cửa sông, có quần đảo Cát Bà.",
    "Delta and coastal estuaries, including the Cat Ba islands.",
    "north"
  ],
  [
    "hung-yen",
    "Đồng bằng sông Hồng, gồm vùng ven biển Thái Bình trước đây.",
    "Red River Delta including former coastal Thai Binh.",
    "north"
  ],
  [
    "ninh-binh",
    "Đồng bằng, núi đá vôi và ven biển, gồm Hà Nam và Nam Định trước đây.",
    "Delta, limestone mountains and coast, including former Ha Nam and Nam Dinh.",
    "north"
  ],
  [
    "thanh-hoa",
    "Từ núi phía Tây đến đồng bằng và bờ biển Bắc Trung Bộ.",
    "From western mountains to the North Central coastal plain.",
    "central"
  ],
  [
    "nghe-an",
    "Bắc Trung Bộ, có dãy Trường Sơn và lưu vực sông Lam.",
    "North Central region, Truong Son mountains and Lam River basin.",
    "central"
  ],
  [
    "ha-tinh",
    "Ven biển Bắc Trung Bộ và dãy Trường Sơn.",
    "North Central coast and Truong Son mountains.",
    "central"
  ],
  [
    "quang-tri",
    "Trải dài từ dãy Trường Sơn đến biển, gồm Quảng Bình trước đây.",
    "From Truong Son mountains to the coast, including former Quang Binh.",
    "central"
  ],
  [
    "hue",
    "Dãy Trường Sơn, đầm phá và đồng bằng ven biển.",
    "Truong Son mountains, lagoons and coastal plains.",
    "central"
  ],
  [
    "da-nang",
    "Vùng ven biển và miền núi phía Tây, gồm Quảng Nam trước đây.",
    "Coast and western mountains, including former Quang Nam.",
    "central"
  ],
  [
    "quang-ngai",
    "Từ cao nguyên Kon Tum đến vùng ven biển Quảng Ngãi.",
    "From the Kon Tum highlands to the Quang Ngai coast.",
    "mixed"
  ],
  [
    "gia-lai",
    "Cao nguyên Gia Lai và vùng ven biển Bình Định trước đây.",
    "Gia Lai highlands and former Binh Dinh coast.",
    "mixed"
  ],
  [
    "khanh-hoa",
    "Ven biển Nam Trung Bộ, gồm Ninh Thuận trước đây.",
    "South Central coast including former Ninh Thuan.",
    "central"
  ],
  [
    "dak-lak",
    "Tây Nguyên và vùng ven biển Phú Yên trước đây.",
    "Central Highlands and former Phu Yen coast.",
    "mixed"
  ],
  [
    "lam-dong",
    "Cao nguyên, vùng đồi núi và ven biển Bình Thuận trước đây.",
    "Highlands, hills and former Binh Thuan coast.",
    "mixed"
  ],
  [
    "dong-nai",
    "Đông Nam Bộ, gồm Bình Phước trước đây và lưu vực sông Đồng Nai.",
    "Southeastern region including former Binh Phuoc and Dong Nai River basin.",
    "south"
  ],
  [
    "ho-chi-minh",
    "Vùng đô thị Đông Nam Bộ, ven biển và rừng ngập mặn Cần Giờ.",
    "Southeastern urban region, coast and Can Gio mangroves.",
    "south"
  ],
  [
    "tay-ninh",
    "Vùng Đông Nam Bộ và đồng bằng phía Tây, gồm Long An trước đây.",
    "Southeastern region and western delta, including former Long An.",
    "south"
  ],
  [
    "dong-thap",
    "Đồng bằng sông Cửu Long, gồm Tiền Giang trước đây.",
    "Mekong Delta including former Tien Giang.",
    "south"
  ],
  [
    "vinh-long",
    "Đồng bằng sông Cửu Long và vùng cửa sông, gồm Bến Tre và Trà Vinh trước đây.",
    "Mekong Delta and estuaries, including former Ben Tre and Tra Vinh.",
    "south"
  ],
  [
    "an-giang",
    "Đồng bằng, vùng Bảy Núi, ven biển và đảo thuộc Kiên Giang trước đây.",
    "Delta, Seven Mountains, coast and islands of former Kien Giang.",
    "south"
  ],
  [
    "can-tho",
    "Đồng bằng sông Cửu Long, gồm Hậu Giang và Sóc Trăng trước đây.",
    "Mekong Delta including former Hau Giang and Soc Trang.",
    "south"
  ],
  [
    "ca-mau",
    "Bán đảo cực Nam, rừng ngập mặn và vùng U Minh.",
    "Southernmost peninsula, mangroves and U Minh wetlands.",
    "south"
  ]
];
const climate: Record<Region,Pair> = {
  north:["Gió mùa Đông Bắc vào mùa lạnh, có các đợt khô hanh; mùa hè nóng ẩm, mưa nhiều. Cần lưu ý khô hạn và gió mạnh.","Northeast monsoon in the cool season with dry spells; hot, humid, rainy summers. Watch for dry conditions and strong winds."],
  central:["Gió mùa Đông Bắc và mưa theo mùa; một số khu vực chịu gió phơn khô nóng. Thời kỳ khô hạn khác nhau theo địa hình.","Northeast monsoon and seasonal rain; some areas experience hot, dry foehn winds. Dry periods vary with terrain."],
  mixed:["Khí hậu thay đổi giữa cao nguyên và duyên hải. Mùa khô ở cao nguyên và thời kỳ khô nóng ven biển không nhất thiết trùng nhau.","Climate varies between highlands and coast. The highland dry season and coastal hot, dry periods do not necessarily coincide."],
  south:["Gió mùa Tây Nam thường mang mưa; mùa khô có thể kéo dài, làm giảm độ ẩm của thảm thực vật.","The southwest monsoon generally brings rain; extended dry periods can reduce vegetation moisture."]
};
// Ministry of Agriculture and Environment Decision 1106/QĐ-BNNMT, Appendix I, 31 Dec 2025.
const forest2025: Record<string,readonly [number,number]> = {
  "tuyen-quang": [
    907406,
    62.2
  ],
  "cao-bang": [
    380781,
    54.61
  ],
  "lai-chau": [
    511510,
    53.88
  ],
  "lao-cai": [
    860494,
    61.5
  ],
  "thai-nguyen": [
    552191,
    61.7
  ],
  "dien-bien": [
    438178,
    45.52
  ],
  "lang-son": [
    603940,
    64.31
  ],
  "son-la": [
    676688,
    47.43
  ],
  "phu-tho": [
    453668,
    43.37
  ],
  "bac-ninh": [
    167657,
    31.16
  ],
  "quang-ninh": [
    368079,
    45.8
  ],
  "ha-noi": [
    18790,
    5.33
  ],
  "hai-phong": [
    22250,
    6.44
  ],
  "hung-yen": [
    4084,
    1.54
  ],
  "ninh-binh": [
    36440,
    8.9
  ],
  "thanh-hoa": [
    644797,
    54.09
  ],
  "nghe-an": [
    1065714,
    59.16
  ],
  "ha-tinh": [
    337594,
    52
  ],
  "quang-tri": [
    840376,
    61.01
  ],
  "hue": [
    305673,
    57.15
  ],
  "da-nang": [
    745027,
    58.25
  ],
  "quang-ngai": [
    966901,
    59.45
  ],
  "gia-lai": [
    1032517,
    45.72
  ],
  "dak-lak": [
    776509,
    41.06
  ],
  "khanh-hoa": [
    410750,
    47.19
  ],
  "lam-dong": [
    1128884,
    45.91
  ],
  "dong-nai": [
    335585,
    25.25
  ],
  "tay-ninh": [
    85328,
    9.61
  ],
  "ho-chi-minh": [
    72720,
    10.74
  ],
  "dong-thap": [
    7745,
    1.23
  ],
  "an-giang": [
    88392,
    8.73
  ],
  "vinh-long": [
    16122,
    2.3
  ],
  "can-tho": [
    13394,
    1.63
  ],
  "ca-mau": [
    95367,
    9.31
  ]
};
const forestSource="https://cdn.haiphong.gov.vn/gov-hpg/5892/tintuc/2026/4/lt-den-bn-2995-dd639111484895089633.pdf";
const details: Record<string,{history:[number,number];source:string;geoSource:string;news:{vi:string;en:string;date:string;url:string}[]}> = {
  "lang-son":{history:[30,1],source:"https://langson.gov.vn/tinchuyende/lang-son-dat-nhieu-ket-qua-tich-cuc-trong-bao-ve-va-phat-trien-rung-6-thang-dau-nam-2026.html",geoSource:"https://langson.gov.vn/tong-quan/khai-quat-dac-diem",news:[
    {vi:"Biên phòng Chi Ma, Ba Sơn và kiểm lâm phối hợp bảo vệ rừng",en:"Chi Ma and Ba Son border guards coordinate forest protection with rangers",date:"2026-07-08",url:"https://baolangson.vn/ky-ket-quy-che-phoi-hop-trong-cong-tac-quan-ly-bao-ve-rung-5098617.html"},
    {vi:"Tổ chức trực phòng cháy rừng 24/24 giờ",en:"Round-the-clock forest fire prevention duty",date:"2025-04-23",url:"https://sonnmt.langson.gov.vn/tin-tuc-su-kien/lam-nghiep-kiem-lam/nguy-co-chay-rung-cao-lang-son-to-chuc-truc-24-24-gio.html"}]},
  "thai-nguyen":{history:[12,1],source:"https://kiemlam.thainguyen.gov.vn/tin-hoat-dong/chi-cuc-kiem-lam-to-chuc-hoi-nghi-so-ket-6-thang-dau-nam-2026-ve-cong-tac-lam-nghiep-kiem-lam-273315",geoSource:"https://thainguyen.gov.vn/dieu-kien-tu-nhien/gioi-thieu-chung-ve-dieu-kien-tu-nhien-cua-tinh-thai-nguyen-257021",news:[
    {vi:"Kiểm lâm Thái Nguyên – Gần dân để giữ rừng",en:"Thai Nguyen rangers work with communities to protect forests",date:"2026-05-18",url:"https://kiemlam.thainguyen.gov.vn/tin-hoat-dong/kiem-lam-thai-nguyen-gan-dan-de-giu-rung-265116"},
    {vi:"Kế hoạch 178: tăng cường bảo vệ và phòng cháy rừng",en:"Plan 178: strengthening forest protection and fire prevention",date:"2026-04-23",url:"https://thainguyen.gov.vn/thong-tin-ke-hoach/ke-hoach-178-tang-cuong-cong-tac-quan-ly-bao-ve-phat-trien-rung-va-phong-chay-chua-chay-rung-tren-dia-ban-tinh-thai-nguyen-nam-2026-260815"}]}
};
export const profileSlugs = geography.map(row=>row[0]);
export function profileHtml(slug:string, lang:Lang, part:"overview"|"details"="overview"):string {
  const row = geography.find(item=>item[0]===slug);
  if(!row) return "";
  const vi=lang==="vi", loc=vi?"vi-VN":"en-US", pick=(pair:Pair)=>pair[vi?0:1];
  const d=details[slug], forest=forest2025[slug];
  const source=(url:string)=>'<a class="profile-source" href="'+url+'">'+(vi?"Nguồn":"Source")+'</a>';
  const num=(n:number)=>n.toLocaleString(loc,{maximumFractionDigits:2});
  if(part==="overview") return '<section class="profile-intro" data-testid="profile-intro"><span class="profile-kicker">'+(vi?"HỒ SƠ ĐỊA PHƯƠNG":"REGIONAL PROFILE")+'</span><p>'+row[vi?1:2]+'</p>'+(d?source(d.geoSource):"")+'</section>'+
    (forest?'<div class="profile-metrics"><div><strong>'+num(forest[1])+'%</strong><span>'+(vi?"Độ che phủ rừng · 2025":"Forest cover · 2025")+'</span></div><div><strong>'+Math.round(forest[0]).toLocaleString(loc)+' ha</strong><span>'+(vi?"Tổng diện tích rừng · 2025":"Total forest area · 2025")+'</span></div>'+source(forestSource)+'</div>':"");
  return '<section class="profile-panel"><h2>'+(vi?"Khí hậu và gió mùa":"Climate and monsoons")+'</h2><p>'+pick(climate[row[3]])+'</p></section>'+
    (d?'<section class="profile-panel" data-testid="fire-history"><h2>'+(vi?"Lịch sử cháy rừng":"Forest fire history")+'</h2><p>'+(vi?"Số vụ theo báo cáo 6 tháng đầu năm; không phải điểm nhiệt vệ tinh.":"Reported incidents in the first six months, not satellite hotspots.")+'</p>'+d.history.map((count,i)=>'<div class="profile-bar"><span>'+String(2025+i)+'</span><div><i style="width:'+String(100*count/Math.max(...d.history))+'%"></i></div><strong>'+count+'</strong></div>').join("")+source(d.source)+'</section><section class="profile-panel"><h2>'+(vi?"Bảo vệ rừng và tin tức":"Forest protection and news")+'</h2><ul class="profile-news">'+d.news.map(n=>'<li><a href="'+n.url+'">'+(vi?n.vi:n.en)+'</a><time datetime="'+n.date+'">'+n.date+'</time></li>').join("")+'</ul></section>':"");
}
