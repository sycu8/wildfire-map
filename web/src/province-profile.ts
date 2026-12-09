/** Public geographic profiles; historical incident counts are never derived from satellite detections. */
type Lang = "vi" | "en";
type Pair = readonly [string,string];
type Region = "north" | "central" | "mixed" | "south";
type Geo = readonly [string,string,string,Region];
const geography: readonly Geo[] = [
  [
    "ha-noi",
    "Hà Nội nằm bên sông Hồng. Từ đồng bằng quanh nội đô đi về phía tây, địa hình cao dần đến vùng núi Ba Vì.",
    "Hanoi lies on the Red River. West of the lowlands around the city centre, the land rises towards the Ba Vì mountains.",
    "north"
  ],
  [
    "cao-bang",
    "Cao Bằng nằm ở biên giới Đông Bắc Việt Nam. Những dãy núi đá vôi xen với thung lũng sông tạo nên cảnh quan đặc trưng của tỉnh.",
    "Cao Bằng lies on Vietnam’s northeastern border. Limestone ridges rise between river valleys across the province.",
    "north"
  ],
  [
    "tuyen-quang",
    "Tuyên Quang sau sắp xếp nối vùng đồi ven sông Lô với cao nguyên đá Đồng Văn và biên giới phía bắc. Phạm vi tỉnh gồm cả Hà Giang trước đây.",
    "Tuyên Quang stretches from the hills along the Lô River to the Đồng Văn karst plateau and the northern border. Its boundaries now include the former Hà Giang province.",
    "north"
  ],
  [
    "dien-bien",
    "Điện Biên nằm ở Tây Bắc, giáp Lào và Trung Quốc. Giữa các dãy núi là thung lũng Mường Thanh, nơi có cánh đồng lớn của vùng.",
    "Điện Biên borders Laos and China in northwestern Vietnam. The surrounding mountains open onto the broad rice plain of the Mường Thanh valley.",
    "north"
  ],
  [
    "lai-chau",
    "Lai Châu là tỉnh biên giới ở Tây Bắc. Sông Đà đi qua các thung lũng sâu giữa những dãy núi cao của tỉnh.",
    "Lai Châu is a northwestern border province. The Đà River passes through deep valleys between its high mountain ranges.",
    "north"
  ],
  [
    "son-la",
    "Sơn La có những cao nguyên xen giữa các thung lũng sông ở Tây Bắc. Mộc Châu và lưu vực sông Đà là hai nét địa lý dễ nhận ra trên bản đồ tỉnh.",
    "Plateaus alternate with river valleys across Sơn La. The Mộc Châu plateau and the Đà River basin are two features to look for on the provincial map.",
    "north"
  ],
  [
    "lao-cai",
    "Lào Cai trải từ biên giới phía bắc dọc theo lưu vực sông Hồng. Địa giới sau sắp xếp bao gồm cả vùng núi Hoàng Liên Sơn và các thung lũng của Yên Bái trước đây.",
    "Lào Cai follows the Red River basin south from the northern border. Its post-merger territory includes the Hoàng Liên Sơn mountains and valleys of the former Yên Bái province.",
    "north"
  ],
  [
    "thai-nguyen",
    "Thái Nguyên trải từ vùng trung du ở phía nam lên miền núi Bắc Kạn trước đây. Sông Cầu và vùng rừng quanh hồ Ba Bể là hai mốc để đọc bản đồ địa phương sau sắp xếp.",
    "Thái Nguyên extends from the northern midlands into the mountains of the former Bắc Kạn province. The Cầu River and the forests around Ba Bể Lake help orient readers on the new map.",
    "north"
  ],
  [
    "lang-son",
    "Lạng Sơn là tỉnh biên giới Đông Bắc, tiếp giáp Quảng Tây của Trung Quốc. Sông Kỳ Cùng và sông Thương chảy qua những thung lũng xen giữa các dãy núi của tỉnh.",
    "Lạng Sơn borders Guangxi, China, in northeastern Vietnam. The Kỳ Cùng and Thương rivers run through valleys between its mountain ranges.",
    "north"
  ],
  [
    "quang-ninh",
    "Quảng Ninh trải từ miền núi ở biên giới Việt–Trung xuống vùng biển Đông Bắc. Địa bàn tỉnh gồm cả vùng rừng trên đất liền và các đảo quanh vịnh Hạ Long, Bái Tử Long.",
    "Quảng Ninh stretches from mountains on the Chinese border to the northeastern coast. Its territory includes mainland forests and islands around Hạ Long and Bái Tử Long bays.",
    "north"
  ],
  [
    "bac-ninh",
    "Bắc Ninh sau sắp xếp gồm vùng đồng bằng ven sông Đuống và vùng đồi núi của Bắc Giang trước đây. Phía đông tỉnh có các cánh rừng thuộc sườn tây Yên Tử.",
    "Bắc Ninh combines the Đuống River plain with the hills of the former Bắc Giang province. In the east, forests cover the western slopes of the Yên Tử range.",
    "north"
  ],
  [
    "phu-tho",
    "Phú Thọ sau sắp xếp gồm Phú Thọ, Vĩnh Phúc và Hòa Bình trước đây. Địa hình chuyển từ vùng hợp lưu các sông ở Việt Trì đến núi Tam Đảo và thung lũng sông Đà.",
    "Phú Thọ now spans the former Phú Thọ, Vĩnh Phúc and Hòa Bình provinces. Its landscapes range from the river confluence at Việt Trì to the Tam Đảo mountains and the Đà River valley.",
    "north"
  ],
  [
    "hai-phong",
    "Hải Phòng nối vùng đồng bằng Hải Dương trước đây với các cửa sông ven biển và quần đảo Cát Bà. Trong cùng địa giới thành phố có cả đồng ruộng, đô thị cảng và rừng trên đảo đá vôi.",
    "Hải Phòng links the former Hải Dương plain with coastal estuaries and the Cát Bà archipelago. Farmland, the port city and forests on limestone islands all lie within its boundaries.",
    "north"
  ],
  [
    "hung-yen",
    "Hưng Yên nằm ở đồng bằng sông Hồng. Sau khi hợp nhất với Thái Bình, địa bàn tỉnh kéo dài từ các bãi bồi ven sông đến cửa sông và bờ biển.",
    "Hưng Yên lies in the Red River Delta. Following the merger with Thái Bình, it extends from inland riverbanks to estuaries on the coast.",
    "north"
  ],
  [
    "ninh-binh",
    "Ninh Bình gồm địa bàn Hà Nam, Nam Định và Ninh Bình trước sắp xếp. Từ vùng núi đá vôi Tràng An về phía biển, cảnh quan chuyển sang đồng bằng và các bãi bồi cửa sông.",
    "Ninh Bình brings together the former Hà Nam, Nam Định and Ninh Bình provinces. From the Tràng An limestone hills towards the sea, the landscape gives way to lowland fields and tidal flats.",
    "north"
  ],
  [
    "thanh-hoa",
    "Thanh Hóa trải từ biên giới với Lào đến biển. Sông Mã nối vùng núi phía tây với đồng bằng ven biển của tỉnh.",
    "Thanh Hóa stretches from the Lao border to the sea. The Mã River connects the western mountains with the coastal plain.",
    "central"
  ],
  [
    "nghe-an",
    "Nghệ An có vùng núi Trường Sơn dọc biên giới với Lào và đồng bằng ven biển về phía đông. Sông Lam là trục địa lý nối hai vùng này.",
    "Nghệ An encompasses the Trường Sơn mountains along the Lao border and low coastal plains to the east. The Lam River links these landscapes.",
    "central"
  ],
  [
    "ha-tinh",
    "Hà Tĩnh nằm ở Bắc Trung Bộ, giữa dãy Trường Sơn và biển. Từ vùng rừng núi phía tây, các thung lũng sông mở ra dải đồng bằng hẹp ở phía đông.",
    "Hà Tĩnh lies between the Trường Sơn range and the sea in north-central Vietnam. River valleys lead east from forested mountains to a narrow coastal plain.",
    "central"
  ],
  [
    "quang-tri",
    "Quảng Trị sau sắp xếp gồm cả Quảng Bình trước đây. Từ rừng núi đá vôi Phong Nha – Kẻ Bàng đến các cồn cát ven biển, cảnh quan thay đổi rõ rệt theo địa hình.",
    "Quảng Trị now includes the former Quảng Bình province. Its landscapes range from the forested limestone mountains of Phong Nha–Kẻ Bàng to coastal sand dunes.",
    "central"
  ],
  [
    "hue",
    "Huế là thành phố trực thuộc trung ương. Trong địa giới thành phố, sông Hương chảy từ vùng núi về đồng bằng, còn hệ đầm phá Tam Giang – Cầu Hai nằm dọc bờ biển.",
    "Huế is a centrally governed city. The Hương River flows from the hills to the plain, while the Tam Giang–Cầu Hai lagoon system follows the coast.",
    "central"
  ],
  [
    "da-nang",
    "Đà Nẵng sau sắp xếp gồm cả Quảng Nam trước đây. Từ bán đảo Sơn Trà và vùng cửa sông Thu Bồn, địa bàn thành phố mở rộng về phía tây đến vùng núi giáp Lào.",
    "Đà Nẵng now includes the former Quảng Nam province. Its territory reaches from the Sơn Trà peninsula and Thu Bồn estuary west to the mountains on the Lao border.",
    "central"
  ],
  [
    "quang-ngai",
    "Quảng Ngãi nối vùng ven biển miền Trung với cao nguyên và miền núi của Kon Tum trước đây. Trên bản đồ sau sắp xếp, cùng một tỉnh có cả rừng núi nội địa và đảo Lý Sơn.",
    "Quảng Ngãi links the central coast with the highlands of the former Kon Tum province. The same provincial map now covers inland mountain forests and Lý Sơn Island.",
    "mixed"
  ],
  [
    "gia-lai",
    "Gia Lai trải từ cao nguyên Pleiku xuống vùng ven biển Bình Định trước đây. Dải địa hình này nối các lưu vực sông ở Tây Nguyên với vùng đầm phá và đồng bằng quanh Quy Nhơn.",
    "Gia Lai stretches from the Pleiku plateau to the former Bình Định coast, linking highland river basins with the lagoons and plains around Quy Nhơn.",
    "mixed"
  ],
  [
    "khanh-hoa",
    "Khánh Hòa sau sắp xếp gồm cả Ninh Thuận trước đây. Dọc bờ biển có các vịnh và đồng bằng nhỏ, còn phía trong là vùng núi và những khu rừng khô quanh Núi Chúa.",
    "Khánh Hòa now includes the former Ninh Thuận province. Bays and small plains line the coast, with mountains inland and dry forests around Núi Chúa.",
    "central"
  ],
  [
    "dak-lak",
    "Đắk Lắk nối cao nguyên Buôn Ma Thuột với vùng ven biển Phú Yên trước đây. Sông Ba chảy từ vùng cao qua các thung lũng rồi ra biển ở Tuy Hòa.",
    "Đắk Lắk links the Buôn Ma Thuột plateau with the former Phú Yên coast. The Ba River runs from the highlands through valleys to the sea at Tuy Hòa.",
    "mixed"
  ],
  [
    "lam-dong",
    "Lâm Đồng sau sắp xếp gồm Lâm Đồng, Đắk Nông và Bình Thuận trước đây. Cảnh quan trải từ rừng trên các cao nguyên xuống vùng duyên hải và những đồi cát quanh Phan Thiết.",
    "Lâm Đồng now includes the former Lâm Đồng, Đắk Nông and Bình Thuận provinces. Its landscapes range from forested highlands to the coast and the sand dunes around Phan Thiết.",
    "mixed"
  ],
  [
    "dong-nai",
    "Đồng Nai gồm cả Bình Phước trước đây. Dòng Đồng Nai, hồ Trị An và các khu rừng ở phía bắc tỉnh là những mốc quan trọng khi xem bản đồ địa phương.",
    "Đồng Nai now includes the former Bình Phước province. The Đồng Nai River, Trị An Reservoir and the forests in the north are useful landmarks on its map.",
    "south"
  ],
  [
    "ho-chi-minh",
    "Thành phố Hồ Chí Minh sau sắp xếp gồm Thành phố Hồ Chí Minh, Bình Dương và Bà Rịa – Vũng Tàu trước đây. Từ vùng nội địa dọc sông Sài Gòn, địa bàn thành phố trải đến rừng ngập mặn Cần Giờ, bờ biển Vũng Tàu và Côn Đảo.",
    "Ho Chi Minh City now brings together the former city, Bình Dương and Bà Rịa–Vũng Tàu. Its territory follows the Sài Gòn River inland and reaches the Cần Giờ mangroves, the Vũng Tàu coast and the Côn Đảo islands.",
    "south"
  ],
  [
    "tay-ninh",
    "Tây Ninh sau sắp xếp nối vùng núi Bà Đen với miền đồng bằng của Long An trước đây. Phía tây và tây bắc tỉnh là biên giới với Campuchia.",
    "Tây Ninh links the area around Bà Đen Mountain with the lowlands of the former Long An province. Its western and northwestern boundaries meet Cambodia.",
    "south"
  ],
  [
    "dong-thap",
    "Đồng Tháp gồm Đồng Tháp và Tiền Giang trước đây. Theo dòng sông Tiền về phía hạ lưu, cảnh quan chuyển từ vùng đất ngập nước và vườn cây sang các cửa sông ven biển.",
    "Đồng Tháp combines the former Đồng Tháp and Tiền Giang provinces. Along the Tiền River, inland wetlands and orchards give way to tidal estuaries downstream.",
    "south"
  ],
  [
    "vinh-long",
    "Vĩnh Long sau sắp xếp gồm Vĩnh Long, Bến Tre và Trà Vinh trước đây. Các nhánh sông Cửu Long chia cắt những cù lao, đưa nước từ vùng vườn cây nội địa ra các cửa biển.",
    "Vĩnh Long now includes the former Vĩnh Long, Bến Tre and Trà Vinh provinces. Branches of the Mekong wind between river islands and carry water from inland orchards to the sea.",
    "south"
  ],
  [
    "an-giang",
    "An Giang gồm An Giang và Kiên Giang trước đây. Tỉnh có đồng bằng ngập lũ, vùng Bảy Núi, bờ biển phía tây và các đảo trong vịnh Thái Lan, trong đó có Phú Quốc.",
    "An Giang combines the former An Giang and Kiên Giang provinces. Its territory includes floodplains, the Bảy Núi hills, the western coast and Gulf of Thailand islands including Phú Quốc.",
    "south"
  ],
  [
    "can-tho",
    "Cần Thơ sau sắp xếp gồm thành phố Cần Thơ, Hậu Giang và Sóc Trăng trước đây. Từ đô thị bên sông Hậu, địa bàn thành phố kéo dài đến vùng cửa sông và bờ biển.",
    "Cần Thơ now spans the former city, Hậu Giang and Sóc Trăng. From the urban centre on the Hậu River, the city extends downstream to the estuary and the coast.",
    "south"
  ],
  [
    "ca-mau",
    "Cà Mau nằm ở cực nam của đồng bằng sông Cửu Long và gồm cả Bạc Liêu trước đây. Rừng tràm vùng U Minh và rừng ngập mặn ven biển là hai cảnh quan rừng khác nhau của tỉnh.",
    "Cà Mau lies at the southern tip of the Mekong Delta and includes the former Bạc Liêu province. The melaleuca forests of U Minh and the coastal mangroves are two distinct forest landscapes.",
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
  if(part==="overview") return '<section class="profile-intro" data-testid="profile-intro"><span class="profile-kicker">'+(vi?"HỒ SƠ ĐỊA PHƯƠNG":"REGIONAL PROFILE")+'</span><p>'+row[vi?1:2]+'</p>'+(d?source(d.geoSource):'<a class="profile-source" href="https://vnsdi.monre.gov.vn/home">'+(vi?"Bản đồ hành chính quốc gia":"National administrative map")+'</a>')+'</section>'+
    (forest?'<div class="profile-metrics"><div><strong>'+num(forest[1])+'%</strong><span>'+(vi?"Độ che phủ rừng · 2025":"Forest cover · 2025")+'</span></div><div><strong>'+Math.round(forest[0]).toLocaleString(loc)+' ha</strong><span>'+(vi?"Tổng diện tích rừng · 2025":"Total forest area · 2025")+'</span></div>'+source(forestSource)+'</div>':"");
  return '<section class="profile-panel"><h2>'+(vi?"Khí hậu và gió mùa":"Climate and monsoons")+'</h2><p>'+pick(climate[row[3]])+'</p></section>'+
    (d?'<section class="profile-panel" data-testid="fire-history"><h2>'+(vi?"Lịch sử cháy rừng":"Forest fire history")+'</h2><p>'+(vi?"Số vụ theo báo cáo 6 tháng đầu năm; không phải điểm nhiệt vệ tinh.":"Reported incidents in the first six months, not satellite hotspots.")+'</p>'+d.history.map((count,i)=>'<div class="profile-bar"><span>'+String(2025+i)+'</span><div><i style="width:'+String(100*count/Math.max(...d.history))+'%"></i></div><strong>'+count+'</strong></div>').join("")+source(d.source)+'</section><section class="profile-panel"><h2>'+(vi?"Bảo vệ rừng và tin tức":"Forest protection and news")+'</h2><ul class="profile-news">'+d.news.map(n=>'<li><a href="'+n.url+'">'+(vi?n.vi:n.en)+'</a><time datetime="'+n.date+'">'+n.date+'</time></li>').join("")+'</ul></section>':"");
}
