---
slug: nguon-du-lieu-va-gioi-han
title_vi: "Nguồn dữ liệu và giới hạn của FireTrace"
title_en: "FireTrace data sources and their limits"
description_vi: "Điểm trên bản đồ là điểm nhiệt NASA FIRMS. VNDMS là hệ giám sát thiên tai, không phải lớp cháy rừng. Chỉ số thời tiết cháy là chỉ số mô hình."
description_en: "Dots on the map are NASA FIRMS hotspots. VNDMS is a disaster-monitoring system, not a forest-fire layer. The fire-weather figure is a model index."
updated: 2026-10-18
schema: Article, FAQPage
keywords: "NASA FIRMS, VNDMS, giới hạn dữ liệu, chỉ số mô hình"
disclaimer_vi: "Điểm nhiệt không phải đám cháy đã xác nhận"
disclaimer_en: "A hotspot is not a confirmed fire."
sources: [{"id":"firms-faq","title_vi":"Hỏi đáp NASA FIRMS về điểm nhiệt đang cháy","title_en":"NASA FIRMS active-fire FAQ","url":"https://www.earthdata.nasa.gov/data/tools/firms/faq","checked":"2026-10-18"},{"id":"vndms","title_vi":"Trang chủ Hệ thống giám sát thiên tai Việt Nam","title_en":"Vietnam Disaster Monitoring System home page","url":"https://vndms.gov.vn/","checked":"2026-10-18"},{"id":"son-la-2017","title_vi":"File PDF bài báo VNU 2017 về bản đồ nguy cơ cháy rừng Sơn La","title_en":"PDF of the 2017 VNU paper on a Sơn La forest-fire risk map","url":"https://js.vnu.edu.vn/EES/article/view/4088/3830","checked":"2026-10-18"},{"id":"firetrace","title_vi":"Chữ trên bản đồ FireTrace","title_en":"Labels on the FireTrace map","url":"https://firetrace.orangecloud.vn","checked":"2026-10-18"}]
faq: [{"q_vi":"FireTrace có phải danh sách cháy rừng đã xác nhận không?","q_en":"Is FireTrace a list of confirmed forest fires?","a_vi":"Không. Điểm nhiệt không phải đám cháy đã xác nhận. FIRMS nói mỗi điểm là tâm một ô ảnh bị gắn cờ vì có lửa hoặc một nguồn nhiệt khác, và vị trí là tâm ô chứ không phải toạ độ ngọn lửa.","a_en":"No. A hotspot is not a confirmed fire. FIRMS says each point is the centre of a pixel flagged for a fire or another heat source, and the location is the pixel centre, not the flame."},{"q_vi":"VNDMS có phát hiện cháy rừng không?","q_en":"Does VNDMS detect forest fires?","a_vi":"Trang vndms.gov.vn mở ngày 18/10/2026 tự giới thiệu là Hệ thống giám sát thiên tai Việt Nam. Trang đó hiện các nhóm về sạt lở bờ biển, neo đậu tàu, lúa và rau màu, sạt lở và thuỷ lợi. Trang đã mở không có một lớp điểm cháy rừng để trích số.","a_en":"The page vndms.gov.vn, opened on 18 October 2026, calls itself Vietnam's disaster monitoring system. It showed groups for coastal landslides, boat anchorages, rice and vegetables, landslides, and irrigation. The page that opened had no forest-fire detection layer to quote counts from."},{"q_vi":"Bài báo Sơn La năm 2017 dùng được cho cả nước không?","q_en":"Does the 2017 Sơn La paper cover the whole country?","a_vi":"Không. Bài lập bản đồ nguy cơ cho quy hoạch phòng cháy của tỉnh Sơn La. Đó là một tỉnh, một nghiên cứu năm 2017, không phải hệ thống cấp quốc gia. Bài này không chép tỉ lệ bản đồ hay hệ số xác định.","a_en":"No. The paper builds a risk map for Sơn La's fire-prevention planning. That is one province and one 2017 study, not a national system. This article does not copy the map scale or the coefficient of determination."}]
---

**Điểm nhiệt không phải đám cháy đã xác nhận.**

FireTrace vẽ điểm nhiệt vệ tinh. Bài này nói từng nguồn đã mở được, và chỗ nguồn đó dừng lại.

NASA FIRMS là nguồn của các điểm. Trang hỏi đáp nói mỗi điểm là tâm một ô ảnh bị gắn cờ vì có một hoặc nhiều đám cháy, hoặc một nguồn nhiệt khác như núi lửa. Cùng trang cũng viết rằng có ít nhất một đám cháy trong ô. Hai câu không giống nhau, nên điểm không phải đám cháy đã xác nhận. Ô MODIS khoảng 1 km, ô VIIRS khoảng 375 m. Lửa thường nhỏ hơn ô. Dữ liệu gần thời gian thực lên FIRMS trong khoảng 3 giờ sau quan sát, trên cơ sở cố gắng hết sức. Lửa có thể bị bỏ sót vì nó tắt giữa hai lần bay qua, vì mây, khói hoặc tán cây, vì thiết bị ngừng, hoặc vì lửa quá nhỏ hay quá nguội. Độ chắc không có một ngưỡng đúng cho mọi vùng. [firms-faq]

Cách đọc các nút 24 giờ, 7 ngày, 30 ngày, 1 năm, độ chắc và độ nóng nằm ở /bai-viet/cach-doc-firetrace. Chữ trên bản đồ nhắc lại rằng mỗi điểm là chỗ vệ tinh thấy nhiệt, chưa phải cháy đã xác nhận. [firetrace]

Trang https://vndms.gov.vn/ mở ngày 18/10/2026 với tên Hệ thống giám sát thiên tai Việt Nam. Nội dung nhìn thấy là các nhóm về sạt lở bờ biển, khu neo đậu, lúa và rau màu, điểm sạt lở, và công trình thuỷ lợi. Trang đó không hiện một sản phẩm điểm cháy rừng. Bài này không lấy số đám cháy từ VNDMS, vì không có số đó trên trang đã mở. [vndms]

Bài báo Sơn La trên Tạp chí Khoa học ĐHQGHN, ngày 25/9/2017, https://doi.org/10.25073/2588-1094/vnuees.4088, lập bản đồ nguy cơ cho tỉnh Sơn La. Tác giả ghi trên file PDF là Nguyễn Ngọc Thạch, Đặng Ngô Bảo Toàn và Phạm Xuân Cảnh. Bản đồ phục vụ quy hoạch phòng cháy của tỉnh, không phải một lớp điểm nhiệt toàn quốc. Bài này không chép tỉ lệ bản đồ, số tham số, hệ số xác định, hay số vụ và diện tích mà phần mở đầu dẫn từ bộ. [son-la-2017]

Khi bản đồ ghi chỉ số thời tiết cháy của Canada, đó là chỉ số mô hình tính từ thời tiết. Chỉ số mô hình không phải cấp dự báo cháy rừng I đến V. Bài về các cấp đó nằm ở /bai-viet/cap-du-bao-chay-rung. [firetrace]

Nguồn

- Hỏi đáp NASA FIRMS: https://www.earthdata.nasa.gov/data/tools/firms/faq [firms-faq]
- VNDMS: https://vndms.gov.vn/ [vndms]
- File PDF bài Sơn La: https://js.vnu.edu.vn/EES/article/view/4088/3830 [son-la-2017]
- Chữ trên bản đồ FireTrace: https://firetrace.orangecloud.vn [firetrace]

---en---

**A hotspot is not a confirmed fire.**

FireTrace draws satellite hotspots. This article says what each opened source covers, and where it stops.

NASA FIRMS is the source of the dots. The FAQ says each point is the centre of a pixel flagged for one or more fires, or another thermal anomaly such as a volcano. The same page also says at least one fire is inside the pixel. Those two sentences do not match, so a dot is not a confirmed fire. A MODIS pixel is about 1 km and a VIIRS pixel is about 375 m. The fire is often smaller than the pixel. Near-real-time data reach FIRMS within about 3 hours of the observation, on a best-effort basis. A fire can be missed because it ended between passes, because of cloud, smoke, or canopy, because the instrument was down, or because the fire was too small or too cool. Confidence has no cutoff that is right for every region. [firms-faq]

How to read the 24 hour, 7 day, 30 day, and 1 year buttons, and the certainty and heat labels, is at /bai-viet/cach-doc-firetrace. The map text repeats that each dot is a place a satellite saw heat, not a confirmed fire. [firetrace]

The page https://vndms.gov.vn/ opened on 18 October 2026 under the name Vietnam Disaster Monitoring System. What it showed were groups for coastal landslides, boat anchorages, rice and vegetables, landslide points, and irrigation works. That page did not show a forest-fire detection product. This article takes no fire counts from VNDMS, because the opened page had none. [vndms]

The Sơn La paper in the VNU Journal of Science, 25 September 2017, https://doi.org/10.25073/2588-1094/vnuees.4088, builds a risk map for Sơn La province. The PDF names the authors Nguyễn Ngọc Thạch, Đặng Ngô Bảo Toàn, and Phạm Xuân Cảnh. The map is for that province's prevention planning, not a national hotspot layer. This article does not copy the map scale, the parameter count, the coefficient of determination, or the fire counts and area the introduction quotes from the ministry. [son-la-2017]

When the map names the Canadian fire-weather index, that figure is a model index computed from weather. The model index is not forest-fire forecast level I to V. The article on those levels is at /bai-viet/cap-du-bao-chay-rung. [firetrace]

Sources

- NASA FIRMS FAQ: https://www.earthdata.nasa.gov/data/tools/firms/faq [firms-faq]
- VNDMS: https://vndms.gov.vn/ [vndms]
- PDF of the Sơn La paper: https://js.vnu.edu.vn/EES/article/view/4088/3830 [son-la-2017]
- Labels on the FireTrace map: https://firetrace.orangecloud.vn [firetrace]
