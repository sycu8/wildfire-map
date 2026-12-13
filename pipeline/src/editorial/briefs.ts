// Editor-curated fact sheets. Model output never supplies URLs or instructions to the crawler.
const water = {
  name: "FAO – Rừng giữ đất và điều tiết nước như thế nào",
  url: "https://www.fao.org/sustainable-forest-management-toolbox/modules/forest-and-water",
  facts: "Tán cây, tầng cây thấp và lớp lá rụng làm giảm lực của giọt mưa lên đất. Đất xốp giúp nước thấm, rễ góp phần giữ đất. Thảm thực vật giúp hạn chế xói mòn bề mặt. Không suy ra rừng ngăn được mọi trận lũ hay sạt lở.",
};
const moisture = {
  name: "Cơ quan Công viên Quốc gia Hoa Kỳ (NPS) – Độ ẩm và nguy cơ cháy",
  url: "https://www.nps.gov/articles/understanding-fire-danger.htm",
  facts: "Cỏ và lá thông rụng có thể hút hoặc mất ẩm nhanh khi độ ẩm không khí thay đổi. Vật liệu khô dễ bén lửa. Gió, độ ẩm, nhiệt độ và vật liệu có thể cháy đều ảnh hưởng đến nguy cơ. Không suy ra nguy cơ tại Việt Nam từ thang màu của Hoa Kỳ.",
};
const fire = {
  name: "Báo Chính phủ – Phòng cháy rừng ở miền Trung mùa khô",
  url: "https://baochinhphu.vn/mien-trung-chu-dong-phong-giac-lua-giu-rung-mua-kho-102250423163622093.htm",
  facts: "Trong mùa khô năm 2025, Đà Nẵng khuyến cáo du khách và người dân tránh dùng lửa trong rừng và ven rừng, kể cả nấu nướng, đốt rác, xử lý thực bì. Thông tin có bối cảnh địa phương và thời gian cụ thể. Có thể gợi ý chuẩn bị bữa ăn sẵn và theo dõi thông báo tại chỗ.",
};
const firms = {
  name: "NASA FIRMS – Những giới hạn khi vệ tinh phát hiện cháy",
  url: "https://firms.modaps.eosdis.nasa.gov/alerts/notes.php",
  facts: "NASA FIRMS cung cấp dữ liệu phát hiện nhiệt từ cảm biến MODIS và VIIRS. Có thể bỏ sót đám cháy xảy ra giữa hai lượt vệ tinh bay qua hoặc bị mây, khói dày, tán cây che khuất. Một điểm nhiệt chưa xác nhận cháy rừng. Bản đồ trống không chứng minh nơi đó an toàn. Giờ quan sát của FIRMS dùng UTC. Độ phân giải danh nghĩa 375 m của VIIRS và 1 km của MODIS không phải kích thước đám cháy.",
};
const report = {
  name: "Công an tỉnh Lai Châu – Khuyến cáo phòng cháy, chữa cháy rừng mùa hanh khô",
  url: "https://congan.laichau.gov.vn/an-ninh-trat-tu/khuyen-cao-dam-bao-an-toan-phong-chay-chua-chay-rung-mua-hanh-kho-4565.html",
  facts: "Khi phát hiện cháy rừng, báo ngay cho chính quyền địa phương, kiểm lâm gần nhất hoặc gọi 114. Từ nơi an toàn, nói rõ điều mình quan sát được. Không đi tìm đám cháy để xác minh, không chờ tín hiệu vệ tinh hoặc chụp ảnh trước khi báo.",
};
const lesson = {
  name: "Đại học Wisconsin – Hoạt động mô phỏng xói mòn đất",
  url: "https://wav.extension.wisc.edu/files/2020/01/2WisStreamMonitoringCurriculum-NoAnswers.pdf#page=74",
  facts: "Có thể minh họa xói mòn bằng hai khay đất nghiêng giống nhau, một khay có lớp phủ và một khay để trần, tưới cùng lượng nước rồi so sánh nước chảy ra. Đây là mô hình minh họa, không đo nguy cơ cháy. Dùng vật liệu trong vườn, không lấy mẫu từ rừng.",
};
const gedi = {
  name: "NASA – Đo cấu trúc rừng bằng GEDI",
  url: "https://science.nasa.gov/svs/gedi-overview/",
  facts: "GEDI dùng lidar phát các xung ánh sáng và đo tín hiệu dội lại từ lá, cành, mặt đất. Các phép đo dọc đường bay hỗ trợ nghiên cứu cấu trúc rừng theo chiều cao và lượng carbon lưu trữ. Không suy ra sức khỏe từng cây, cảnh báo cháy trực tiếp hoặc tình trạng hiện nay của một khu rừng cụ thể.",
};
const openForis = {
  name: "FAO – Bộ công cụ mở Open Foris",
  url: "https://www.fao.org/interactive/open-foris/en/",
  facts: "Open Foris cung cấp công cụ thu thập dữ liệu thực địa và phân tích ảnh vệ tinh. Collect Earth Online hỗ trợ xem và diễn giải ảnh, SEPAL hỗ trợ phân tích chuỗi ảnh theo thời gian. Có thể đề xuất đối chiếu ảnh nhiều thời điểm với ghi chép thực địa có sẵn. Một ảnh riêng lẻ không xác định được nguyên nhân rừng thay đổi.",
};
const scenes = {
  leaves: {
    art: "close-up of dry ochre pine needles and a cone under living green pine trees",
    alt: "Quả thông trên lớp lá khô dưới tán cây xanh.",
    caption: "Từ trên cao có thể thấy cả tán rừng xanh mà không thấy lớp lá khô bên dưới.",
  },
  lunch: {
    art: "basket with prepared bread, oranges and a reusable flask at the edge of a pine forest",
    alt: "Giỏ bánh mì, trái cây và bình nước bên rừng thông.",
    caption: "Chuẩn bị sẵn bữa trưa từ nhà để không phải nhóm lửa khi đi chơi ven rừng.",
  },
  soil: {
    art: "cutaway of roots in rich brown forest soil beneath fine leaf litter",
    alt: "Rễ cây đan trong đất dưới lớp lá mục.",
    caption: "Một phần của khu rừng nằm ngay dưới chân ta, nơi rễ cây bám vào đất.",
  },
  rain: {
    art: "detail of raindrops on leaf litter beside a tiny forest stream",
    alt: "Nước mưa trên lớp lá bên suối.",
    caption: "Thử lần theo đường đi của một giọt mưa từ tán cây xuống mặt đất.",
  },
  trail: {
    art: "a family talking with a ranger at a Vietnamese pine forest trail entrance",
    alt: "Gia đình trao đổi với kiểm lâm ở lối vào rừng.",
    caption: "Trước chuyến đi, hãy tìm hiểu khuyến cáo của địa phương.",
  },
  wind: {
    art: "wind bending tall dry grasses at a forest margin in central Vietnam",
    alt: "Gió thổi qua dải cỏ khô ven rừng.",
    caption: "Màu xanh của cây ở xa dễ khiến ta bỏ qua lớp cỏ khô ngay bên đường.",
  },
  home: {
    art: "a neat garden with a bamboo fence beside a wooded hillside in Vietnam",
    alt: "Khu vườn sát bìa rừng.",
    caption: "Bờ rào phân chia khu vườn và rừng nhưng không ngăn được lửa lan.",
  },
  call: {
    art: "a Vietnamese adult making a phone call in a village courtyard, forested hills far in background",
    alt: "Người dân gọi điện từ sân nhà nhìn về phía đồi.",
    caption: "Khi phát hiện cháy, hãy báo tin từ nơi an toàn.",
  },
  canopy: {
    art: "view from the forest floor looking up through layers of ferns, saplings and tall trees",
    alt: "Cây non và dương xỉ dưới những tầng cây cao.",
    caption: "Thử phân biệt các tầng cây từ sát đất lên tới ngọn.",
  },
  aerial: {
    art: "aerial view of dense varied green tree crowns bordering a winding creek",
    alt: "Tán cây chen nhau dọc theo một con suối nhìn từ trên cao.",
    caption: "Nhìn từ trên xuống, ta khó thấy những cây thấp bị tán cây cao che khuất.",
  },
  compare: {
    art: "two aerial forest prints of a river bend on a desk with a magnifying glass, no writing",
    alt: "Hai ảnh rừng bên dòng sông đặt cạnh nhau.",
    caption: "Khi so sánh ảnh, hãy tìm một mốc chung và kiểm tra thời điểm chụp.",
  },
  field: {
    art: "two Vietnamese forest workers checking a tablet beside a tree on a forest path",
    alt: "Người theo dõi rừng đối chiếu thông tin tại chỗ.",
    caption: "Ghi chép thực địa giúp người đọc hiểu thêm những thay đổi trên ảnh.",
  },
  cloud: {
    art: "dense patchy clouds obscuring part of a mountain forest seen from above",
    alt: "Mây che một phần sườn núi nhìn từ trên cao.",
    caption: "Mây có thể che khuất tín hiệu mà vệ tinh cần ghi nhận.",
  },
  sat: {
    art: "single small Earth observation satellite in orbit above a green landmass and cloud bands",
    alt: "Vệ tinh quan sát Trái Đất trên quỹ đạo.",
    caption: "Mỗi lượt quan sát chỉ ghi nhận tín hiệu tại thời điểm vệ tinh đi qua.",
  },
  map: {
    art: "Vietnamese neighbors looking at a smartphone together on a village porch, hills in background",
    alt: "Hai người cùng xem bản đồ trên điện thoại.",
    caption: "Khi chia sẻ bản đồ, hãy nói rõ thời điểm quan sát và ý nghĩa của ký hiệu.",
  },
};

const plans = [
  {
    topic: "Giáo dục bảo vệ rừng",
    key: "bao-ve-rung",
    illustrations: [
      [scenes.leaves, scenes.lunch],
      [scenes.rain, scenes.soil],
      [scenes.leaves, scenes.rain],
      [scenes.soil, scenes.aerial],
    ],
    sources: [water, moisture, lesson, fire, firms, report],
    art: "low view of golden fallen pine needles on a Vietnamese hillside beneath a green forest canopy, patches of sunlight on the forest floor",
    angles: [
      "Rừng vẫn xanh, vì sao vẫn có thể cháy? Từ lớp lá giữ đất khi mưa đến bữa trưa không dùng lửa. Giải thích vì sao bản đồ trống không bảo đảm an toàn.",
      "Sau cơn mưa, đất đi đâu? Gợi ý cho lớp học thử hai khay đất để hiểu vai trò của lá rụng và rễ cây.",
      "Nhìn xuống dưới tán rừng có thể dạy trẻ điều gì về nước, đất và những chiếc lá? Tổ chức một bài quan sát qua ảnh tại nhà.",
      "Rừng giữ đất bằng cách nào? Giải thích vì sao gia đình không thể suy ra mức an toàn của cả sườn đồi chỉ từ màu xanh trên ảnh.",
    ],
  },
  {
    topic: "Phòng cháy rừng",
    key: "phong-chay",
    illustrations: [
      [scenes.trail, scenes.lunch],
      [scenes.home, scenes.wind],
      [scenes.call, scenes.trail],
      [scenes.wind, scenes.trail],
    ],
    sources: [fire, moisture, report],
    art: "a family packing a cold picnic lunch and reusable water bottles beside a Vietnamese forest visitor center, distant dry pine forest, no flames or smoke",
    angles: [
      "Một bữa trưa không cần nhóm lửa. Gia đình cần chuẩn bị gì trước chuyến dã ngoại ven rừng mùa khô?",
      "Vườn nhà giáp rừng. Vì sao đốt rác gần bìa rừng cũng có thể gây nguy hiểm, và nên đổi kế hoạch ra sao?",
      "Nếu phát hiện cháy rừng, ai cần nhận tin đầu tiên? Hướng dẫn gia đình phân biệt báo khẩn với đăng tin trong nhóm chat.",
      "Trời dịu đi đã hết nguy cơ cháy rừng chưa? Giải thích vai trò của gió và độ ẩm, cách kiểm tra khuyến cáo địa phương trước chuyến đi.",
    ],
  },
  {
    topic: "Công nghệ bảo vệ rừng",
    key: "cong-nghe",
    illustrations: [
      [scenes.aerial, scenes.canopy],
      [scenes.compare, scenes.field],
      [scenes.field, scenes.compare],
      [scenes.canopy, scenes.aerial],
    ],
    sources: [gedi, openForis, water],
    art: "editorial cutaway of a tropical forest on a Vietnamese hillside, canopy, understory and ground visible in cross section, an Earth observing instrument high above",
    angles: [
      "Hai khu rừng cùng màu xanh nhưng khác chiều cao. Giải thích GEDI qua hình vẽ các tầng rừng mà học sinh có thể tự phác.",
      "Một khoảng trống xuất hiện trên ảnh vệ tinh. So sánh ảnh nhiều thời điểm bằng tư duy của người theo dõi rừng trước khi chia sẻ tin mất rừng.",
      "Vì sao người bảo vệ rừng cần cả ảnh vệ tinh lẫn quan sát tại chỗ? Minh họa bằng công cụ mở của FAO và một lớp học dùng ảnh có sẵn.",
      "Từ tín hiệu ánh sáng phản hồi đến bản đồ chiều cao rừng. Người đọc có thể kết luận gì về các tầng cây, còn điều gì cần kiểm chứng?",
    ],
  },
  {
    topic: "Công nghệ phát hiện cháy rừng",
    key: "phat-hien-chay",
    illustrations: [
      [scenes.cloud, scenes.call],
      [scenes.sat, scenes.map],
      [scenes.sat, scenes.compare],
      [scenes.cloud, scenes.trail],
    ],
    sources: [firms, moisture, report],
    art: "a Vietnamese forest ranger reading a tablet from a safe lookout over forested ridges, scattered low clouds, a small earth observation satellite above, no flames",
    angles: [
      "Thấy cháy nhưng bản đồ chưa có điểm nhiệt. Vì sao không được chờ vệ tinh xác nhận mới báo tin?",
      "Một chấm trên ảnh VIIRS có nghĩa cả khu vực rộng 375 mét đang cháy? Giúp người đọc sửa một chú thích ảnh dễ gây hoang mang.",
      "Giờ vệ tinh quan sát khác gì giờ người dân phát hiện cháy? Cách đọc thời gian trên ảnh chụp màn hình trước khi chia sẻ.",
      "Bản đồ điểm nhiệt và dự báo nguy cơ cháy trả lời hai câu hỏi khác nhau. Cách gia đình dùng đúng từng loại trước chuyến đi.",
    ],
  },
];
export function issue(now: Date) {
  // Sunday, 08:00 ICT. No new issue until a full weekly slot has started.
  const day = 86400000,
    anchor = Date.UTC(2026, 11, 13, 1);
  const n = Math.floor((+now - anchor) / (7 * day));
  const week = new Date(anchor + 7 * day * n).toISOString().slice(0, 10);
  const plan = plans[((n % plans.length) + plans.length) % plans.length];
  const index = Math.floor(Math.abs(n) / plans.length) % plan.angles.length;
  return { ...plan, week, angle: plan.angles[index], scenes: plan.illustrations[index], slug: plan.key + "-" + week };
}
