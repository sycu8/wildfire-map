---
slug: nguon-du-lieu-va-gioi-han
title_vi: "FireTrace lấy dữ liệu từ đâu?"
title_en: "Where does FireTrace get its data?"
description_vi: "Vệ tinh thấy gì, địa phương xác nhận gì, và thời tiết cho biết điều gì? Ba câu hỏi ấy cần ba loại nguồn khác nhau."
description_en: "What did the satellite detect? What was reported on the ground? What does the weather suggest? Each question calls for a different source."
updated: 2026-12-09
schema: Article, FAQPage
keywords: "NASA FIRMS, VNDMS, giới hạn dữ liệu, chỉ số mô hình"
disclaimer_vi: "Điểm nhiệt không phải đám cháy đã xác nhận"
disclaimer_en: "A hotspot is not a confirmed fire."
sources: [{"id":"firms-faq","title_vi":"Hỏi đáp NASA FIRMS về điểm nhiệt đang cháy","title_en":"NASA FIRMS active-fire FAQ","url":"https://www.earthdata.nasa.gov/data/tools/firms/faq","checked":"2026-10-18"},{"id":"vndms","title_vi":"Trang chủ Hệ thống giám sát thiên tai Việt Nam","title_en":"Vietnam Disaster Monitoring System home page","url":"https://vndms.gov.vn/","checked":"2026-10-18"},{"id":"son-la-2017","title_vi":"File PDF bài báo VNU 2017 về bản đồ nguy cơ cháy rừng Sơn La","title_en":"PDF of the 2017 VNU paper on a Sơn La forest-fire risk map","url":"https://js.vnu.edu.vn/EES/article/view/4088/3830","checked":"2026-10-18"},{"id":"firetrace","title_vi":"Chữ trên bản đồ FireTrace","title_en":"Labels on the FireTrace map","url":"https://firetrace.orangecloud.vn","checked":"2026-10-18"}]
faq: [{"q_vi":"FireTrace có phải danh sách cháy rừng đã xác nhận không?","q_en":"Is FireTrace a list of confirmed forest fires?","a_vi":"Không. Điểm nhiệt không phải đám cháy đã xác nhận. FIRMS nói mỗi điểm là tâm một ô ảnh bị gắn cờ vì có lửa hoặc một nguồn nhiệt khác, và vị trí là tâm ô chứ không phải toạ độ ngọn lửa.","a_en":"No. A hotspot is not a confirmed fire. FIRMS says each point is the centre of a pixel flagged for a fire or another heat source, and the location is the pixel centre, not the flame."},{"q_vi":"VNDMS có phát hiện cháy rừng không?","q_en":"Does VNDMS detect forest fires?","a_vi":"Trang vndms.gov.vn mở ngày 18/10/2026 tự giới thiệu là Hệ thống giám sát thiên tai Việt Nam. Trang đó hiện các nhóm về sạt lở bờ biển, neo đậu tàu, lúa và rau màu, sạt lở và thuỷ lợi. Trang đã mở không có một lớp điểm cháy rừng để trích số.","a_en":"The page vndms.gov.vn, opened on 18 October 2026, calls itself Vietnam's disaster monitoring system. It showed groups for coastal landslides, boat anchorages, rice and vegetables, landslides, and irrigation. The page that opened had no forest-fire detection layer to quote counts from."},{"q_vi":"Bài báo Sơn La năm 2017 dùng được cho cả nước không?","q_en":"Does the 2017 Sơn La paper cover the whole country?","a_vi":"Không. Bài lập bản đồ nguy cơ cho quy hoạch phòng cháy của tỉnh Sơn La. Đó là một tỉnh, một nghiên cứu năm 2017, không phải hệ thống cấp quốc gia. Bài này không chép tỉ lệ bản đồ hay hệ số xác định.","a_en":"No. The paper builds a risk map for Sơn La's fire-prevention planning. That is one province and one 2017 study, not a national system. This article does not copy the map scale or the coefficient of determination."}]
---

**Điểm nhiệt không phải đám cháy đã xác nhận.**

## Muốn biết vệ tinh đã thấy gì

Mở thẻ điểm và xem tên cảm biến cùng giờ quan sát. NASA FIRMS phân phối các điểm nhiệt từ MODIS và VIIRS. Tọa độ là tâm ô ảnh. Tín hiệu này giúp khoanh vùng tìm hiểu, nhưng riêng nó chưa cho biết bao nhiêu rừng đã cháy. [firms-faq]

## Muốn tìm hiểu một vụ việc

Nếu có bài báo đi kèm, hãy mở bài gốc và kiểm tra địa điểm, ngày xảy ra cháy và người cung cấp số liệu. Ngày đăng bài có thể khác ngày xảy ra vụ việc. Một số liệu thiệt hại được báo cáo cho cả vụ cũng không thể chia đều cho các điểm vệ tinh. [firetrace]

## Muốn hiểu nguy cơ

FWI là chỉ số mô hình về thời tiết cháy. Nghiên cứu Sơn La năm 2017 cho thấy cách lập bản đồ nguy cơ ở một địa phương. Còn VNDMS là hệ thống giám sát thiên tai. Mỗi nguồn trả lời một câu hỏi riêng, và không thể cộng chúng lại thành tổng số vụ cháy rừng. [firetrace] [son-la-2017] [vndms]

## Nguồn

- Hỏi đáp NASA FIRMS: https://www.earthdata.nasa.gov/data/tools/firms/faq [firms-faq]
- VNDMS: https://vndms.gov.vn/ [vndms]
- Nghiên cứu Sơn La (2017): https://doi.org/10.25073/2588-1094/vnuees.4088 [son-la-2017]
- Chữ trên bản đồ FireTrace: https://firetrace.orangecloud.vn [firetrace]

---en---

**A hotspot is not a confirmed fire.**

## To see what the satellite observed

Open the point and look for the sensor and observation time. NASA FIRMS distributes hotspots detected by MODIS and VIIRS. Its coordinates mark the pixel centre. The signal helps narrow down an area of interest, but cannot by itself tell you how much forest burned. [firms-faq]

## To understand an incident

When a report is linked, open the original and check the place, the incident date and who supplied the figures. Publication may come later. An estimate for the whole incident cannot be divided evenly among satellite detections. [firetrace]

## To understand risk

The Fire Weather Index (FWI) is a model index. A 2017 Sơn La study illustrates how researchers mapped risk in one province. VNDMS, in turn, monitors natural disasters. The three sources address different questions and cannot be added together to count forest fires. [firetrace] [son-la-2017] [vndms]

## Sources

- NASA FIRMS FAQ: https://www.earthdata.nasa.gov/data/tools/firms/faq [firms-faq]
- VNDMS: https://vndms.gov.vn/ [vndms]
- Sơn La study (2017): https://doi.org/10.25073/2588-1094/vnuees.4088 [son-la-2017]
- Labels on the FireTrace map: https://firetrace.orangecloud.vn [firetrace]
