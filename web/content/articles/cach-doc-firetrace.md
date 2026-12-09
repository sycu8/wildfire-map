---
slug: cach-doc-firetrace
title_vi: "Cách đọc bản đồ FireTrace"
title_en: "How to read the FireTrace map"
description_vi: "Khi thấy một chấm đỏ gần nhà, hãy xem vệ tinh đi qua lúc nào. Chi tiết nhỏ đó giúp bạn đọc đúng phần còn lại của bản đồ."
description_en: "When a red dot appears near home, check when the satellite passed overhead. That time gives the rest of the map its context."
updated: 2026-12-09
schema: Article, FAQPage
keywords: "FireTrace, cách đọc bản đồ, độ chắc, độ nóng, chỉ số mô hình"
disclaimer_vi: "Điểm nhiệt không phải đám cháy đã xác nhận"
disclaimer_en: "A hotspot is not a confirmed fire."
sources: [{"id":"firetrace","title_vi":"Chữ trên bản đồ FireTrace","title_en":"Labels on the FireTrace map","url":"https://firetrace.orangecloud.vn","checked":"2026-10-18"},{"id":"firms-faq","title_vi":"Hỏi đáp NASA FIRMS về điểm nhiệt đang cháy","title_en":"NASA FIRMS active-fire FAQ","url":"https://www.earthdata.nasa.gov/data/tools/firms/faq","checked":"2026-10-18"}]
faq: [{"q_vi":"Một điểm trên bản đồ nghĩa là gì?","q_en":"What does a dot on the map mean?","a_vi":"Chữ trên FireTrace nói mỗi điểm là chỗ vệ tinh thấy nhiệt, chưa phải đám cháy đã được xác nhận. NASA FIRMS nói đó là tâm một ô ảnh bị gắn cờ vì có lửa hoặc một nguồn nhiệt khác.","a_en":"The FireTrace label says each dot is a place a satellite saw heat, not a confirmed fire. NASA FIRMS says it is the centre of a pixel flagged for a fire or another heat source."},{"q_vi":"Độ chắc cao có xác nhận cháy không?","q_en":"Does high certainty confirm a fire?","a_vi":"Không. FireTrace ghi rằng độ chắc là mức vệ tinh chắc đã thấy nhiệt, ở mức thấp, thường hoặc cao, hoặc một phần trăm. Nó không xác nhận đám cháy. FIRMS cũng nói không có một ngưỡng dùng cho mọi vùng.","a_en":"No. FireTrace says certainty is how sure the satellite is that it saw heat: low, usual, or high, or a percent. It does not confirm a fire. FIRMS also says there is no cutoff for every region."},{"q_vi":"Chỉ số thời tiết cháy trên bản đồ có phải cấp dự báo I đến V không?","q_en":"Is the fire-weather number on the map forecast level I to V?","a_vi":"Không. Khi FireTrace ghi chỉ số thời tiết cháy của Canada, đó là chỉ số mô hình. Nó không phải năm cấp dự báo cháy rừng của cơ quan nhà nước.","a_en":"No. When FireTrace names the Canadian fire-weather index, that figure is a model index. It is not the five official forest-fire forecast levels."}]
---

**Điểm nhiệt không phải đám cháy đã xác nhận.**

## Bắt đầu bằng thời điểm quan sát

Chọn khoảng thời gian bạn muốn xem rồi mở một điểm trên bản đồ. Nếu chọn 30 ngày, một dấu chấm còn hiện hôm nay có thể là quan sát từ nhiều tuần trước. Khi thu nhỏ bản đồ, một cụm có thể gộp nhiều quan sát. [firetrace]

## Ba con số kể ba chuyện khác nhau

Giờ quan sát cho biết lúc vệ tinh ghi nhận tín hiệu. Độ tin cậy cho biết mức chắc chắn của phép phát hiện. FRP cho biết công suất bức xạ nhiệt tại lần quan sát đó. Muốn biết bao nhiêu héc-ta rừng bị ảnh hưởng, bạn cần số liệu diện tích từ một nguồn khác. [firms-faq]

FWI là chỉ số mô hình về thời tiết cháy. Để biết cấp dự báo I–V đang áp dụng ở nơi mình sống, hãy xem thông báo của địa phương. Nếu thẻ điểm có bài báo, hãy đối chiếu cả địa danh lẫn ngày xảy ra vụ việc. [firetrace]

## Nguồn

- Chữ trên bản đồ FireTrace, đọc ngày 18/10/2026: https://firetrace.orangecloud.vn [firetrace]
- Hỏi đáp NASA FIRMS: https://www.earthdata.nasa.gov/data/tools/firms/faq [firms-faq]

---en---

**A hotspot is not a confirmed fire.**

## Start with the observation time

Choose a time window and open a point on the map. In the 30-day view, a dot you see today may come from a pass several weeks ago. Zoom out and several observations may appear as one cluster. [firetrace]

## Read each number on its own terms

The timestamp tells you when the satellite passed. Confidence describes the detection. Fire radiative power (FRP) measures the rate of radiant heat release at that moment. To find out how many hectares burned, look for a separate assessment of the area. [firms-faq]

The Fire Weather Index (FWI) is a model index. Check your local notice for the official level on the I–V scale. When a point links to a news report, compare both the place and the date of the incident. [firetrace]

## Sources

- Labels on the FireTrace map, read on 18 October 2026: https://firetrace.orangecloud.vn [firetrace]
- NASA FIRMS FAQ: https://www.earthdata.nasa.gov/data/tools/firms/faq [firms-faq]
