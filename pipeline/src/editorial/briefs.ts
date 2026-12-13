// Editor-curated fact sheets. Model output never supplies URLs or instructions to the crawler.
const restoration = {
  name: "FAO – Theo dõi và chăm sóc rừng phục hồi",
  url: "https://www.fao.org/sustainable-forest-management-toolbox/modules/forest-restoration/",
  facts:
    "Cần theo dõi cả cây trồng và cây tái sinh. FAO gợi ý xem xét sinh trưởng, tỷ lệ sống sau 3–6 tháng và đánh giá nhu cầu trồng dặm cuối mùa khô. Đây là mốc tham khảo, không phải quy định tại Việt Nam. Cây con hoặc chồi tự nhiên sẵn có là dấu hiệu nên xem xét tái sinh tự nhiên.",
};
const regeneration = {
  name: "FAO – Khi nào có thể dựa vào tái sinh tự nhiên",
  url: "https://www.fao.org/sustainable-forest-management/toolbox/modules/forest-restoration/in-more-depth/en/",
  facts: "Có thể cân nhắc tận dụng cây con và chồi mọc tự nhiên sau khi đánh giá điều kiện tại chỗ.",
};
const openForis = {
  name: "FAO – Bộ công cụ Open Foris",
  url: "https://www.fao.org/interactive/open-foris/en/",
  facts:
    "Các công cụ mở của FAO hỗ trợ thiết kế phiếu khảo sát, thu thập và quản lý dữ liệu thực địa. Collect Earth Online cho phép diễn giải ảnh vệ tinh. Có thể đề xuất đối chiếu ghi chép tại cùng một vị trí qua các lần khảo sát với ảnh vệ tinh. Không thể đếm chính xác từng cây non chỉ từ màu xanh trên ảnh.",
};
const sierra = {
  name: "FAO – Kiểm kê rừng tại Sierra Leone",
  url: "https://www.fao.org/forest-monitoring/blog/detail/blog/2026/10/15/from-field-tablet-to-forest-conservation--how-open-foris-arena-and-collect-earth-online-are-protecting-sierra-leone%27s-forest-reserves/en",
  facts:
    "Tại Sierra Leone, kiểm kê rừng quốc gia kết hợp số đo ngoài thực địa với diễn giải ảnh vệ tinh. Open Foris Arena và Collect Earth Online được dùng trong công việc này. Dữ liệu phục vụ phân vùng, theo dõi lâu dài và lập kế hoạch phục hồi ở Vườn quốc gia Western Area Peninsula. Không gán kết quả định lượng.",
};
const gedi = {
  name: "NASA – Quan sát cấu trúc rừng bằng GEDI",
  url: "https://www.nasa.gov/blogs/spacestation/2024/05/04/return-of-the-gedi-space-station-instrument-returns-to-forest-monitoring/",
  facts:
    "Thiết bị GEDI trên Trạm Vũ trụ Quốc tế đã dùng lidar, đo khoảng cách bằng ánh sáng. Tín hiệu phản hồi từ thảm thực vật và mặt đất giúp nghiên cứu độ cao tán cây, mật độ thực vật và cấu trúc theo chiều đứng. Chỉ mô tả ứng dụng đã có, không hứa dữ liệu thời gian thực, không khẳng định đo từng cây.",
};
const fire = {
  name: "Báo Chính phủ – Phòng cháy rừng ở miền Trung mùa khô",
  url: "https://baochinhphu.vn/mien-trung-chu-dong-phong-giac-lua-giu-rung-mua-kho-102250423163622093.htm",
  facts:
    "Trong mùa khô năm 2025, Đà Nẵng khuyến cáo du khách và người dân tránh dùng lửa trong rừng và ven rừng, gồm nấu nướng, đốt rác, xử lý thực bì. Nắng nóng và nhiều ngày không mưa làm thực bì khô, dễ bắt lửa. Người dân cần phát hiện sớm và báo cơ quan chức năng từ vị trí an toàn.",
};
const fireGov = {
  name: "Báo Chính phủ – Công tác phòng cháy và chữa cháy rừng",
  url: "https://baochinhphu.vn/quyet-liet-trien-khai-cac-bien-phap-cap-bach-vephong-chay-chua-chay-rung-102260625190624898.htm",
  facts:
    "Chỉ đạo năm 2026 nhấn mạnh trực phòng cháy, kiểm soát việc dùng lửa trong và gần rừng, nhất là hoạt động đốt nương, xử lý thực bì. Khuyến nghị cộng đồng theo dõi thông báo và tuân thủ hướng dẫn của chính quyền địa phương. Tránh tiếp cận đám cháy. Không có dữ liệu để nêu cấp nguy cơ hiện tại.",
};
const plans = [
  {
    topic: "Trồng và phục hồi rừng",
    key: "trong-rung",
    sources: [restoration, regeneration, openForis],
    art: "Vietnamese hillside, a small native tree seedling in the foreground, two field workers recording sapling growth with a tablet, recovering forest behind them",
    angles: [
      "Cây còn sống sau mùa khô đầu tiên. Theo dõi một lô rừng trồng bằng phiếu điện tử và những lần trở lại thực địa",
      "Những chồi cây có sẵn có thể thay đổi quyết định trồng bổ sung ra sao",
      "Từ ảnh chụp cùng vị trí đến bản ghi sống chết của cây con, một cách cộng đồng theo dõi rừng",
      "Vì sao ảnh vệ tinh xanh chưa trả lời được câu hỏi có cần trồng dặm",
    ],
  },
  {
    topic: "Phòng cháy rừng",
    key: "phong-chay",
    sources: [fire, fireGov],
    art: "a sunlit Vietnamese pine forest trail in dry season, amber leaf litter and distant green ridges, a small group of hikers leaving the forest, no fires or smoke",
    angles: [
      "Chuẩn bị chuyến đi rừng mùa khô không dùng lửa, từ bữa trưa đến lúc trở về",
      "Ranh giới vườn nhà và rừng, một nơi bắt đầu việc phòng cháy",
      "Vì sao việc báo sớm từ nơi an toàn có ích hơn đi tìm đám khói",
      "Thông báo phòng cháy ở địa phương làm thay đổi kế hoạch đi rừng thế nào",
    ],
  },
  {
    topic: "Công nghệ bảo vệ rừng thế giới",
    key: "cong-nghe",
    sources: [gedi, sierra, openForis],
    art: "layered tropical forest canopy viewed from above, a winding river, atmospheric perspective and a subtle orbital earth observation motif at the top",
    angles: [
      "Độ cao của rừng nhìn từ quỹ đạo. GEDI đo được gì và việc gì phải xuống tận rừng",
      "Từ máy tính bảng ở Sierra Leone đến quyết định phục hồi rừng, bài học cho cộng đồng Việt Nam",
      "Hai cánh rừng cùng màu xanh nhưng khác cấu trúc, cách quan sát bằng ánh sáng",
      "Ai kiểm tra lại ảnh vệ tinh. Câu chuyện kiểm kê ở Western Area Peninsula",
    ],
  },
  {
    topic: "Lâm nghiệp cộng đồng",
    key: "lam-nghiep",
    sources: [openForis, sierra, restoration],
    art: "community forest survey group comparing a paper map and tablet beside a tropical forest nursery, close-up foliage and morning sunlight",
    angles: [
      "Khi một ô khảo sát được nhiều người trở lại, làm sao để ghi chép có thể so sánh",
      "Cộng đồng có thể học gì từ cách phối hợp ảnh vệ tinh và số đo tại Sierra Leone",
      "Theo dõi cây tái sinh khác gì kiểm đếm cây mới trồng",
      "Một cuốn sổ theo dõi rừng cần ghi những gì để mùa sau còn dùng được",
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
  const angle = plan.angles[Math.floor(Math.abs(n) / plans.length) % plan.angles.length];
  return { ...plan, week, angle, slug: plan.key + "-" + week };
}
