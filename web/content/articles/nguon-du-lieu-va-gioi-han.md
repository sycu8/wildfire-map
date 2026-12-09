---
slug: nguon-du-lieu-va-gioi-han
title_vi: "FireTrace lấy dữ liệu từ đâu?"
title_en: "Where does FireTrace get its data?"
description_vi: "Hiểu nguồn quan sát, chỉ số mô hình và những giới hạn của bản đồ."
description_en: "Understand observations, model indices and map limitations."
updated: 2026-12-09
schema: Article, FAQPage
keywords: "NASA FIRMS, VNDMS, giới hạn dữ liệu, chỉ số mô hình"
disclaimer_vi: "Điểm nhiệt không phải đám cháy đã xác nhận"
disclaimer_en: "A hotspot is not a confirmed fire."
sources: [{"id":"firms-faq","title_vi":"Hỏi đáp NASA FIRMS về điểm nhiệt đang cháy","title_en":"NASA FIRMS active-fire FAQ","url":"https://www.earthdata.nasa.gov/data/tools/firms/faq","checked":"2026-10-18"},{"id":"vndms","title_vi":"Trang chủ Hệ thống giám sát thiên tai Việt Nam","title_en":"Vietnam Disaster Monitoring System home page","url":"https://vndms.gov.vn/","checked":"2026-10-18"},{"id":"son-la-2017","title_vi":"File PDF bài báo VNU 2017 về bản đồ nguy cơ cháy rừng Sơn La","title_en":"PDF of the 2017 VNU paper on a Sơn La forest-fire risk map","url":"https://js.vnu.edu.vn/EES/article/view/4088/3830","checked":"2026-10-18"},{"id":"firetrace","title_vi":"Chữ trên bản đồ FireTrace","title_en":"Labels on the FireTrace map","url":"https://firetrace.orangecloud.vn","checked":"2026-10-18"}]
faq: [{"q_vi":"FireTrace có phải danh sách cháy rừng đã xác nhận không?","q_en":"Is FireTrace a list of confirmed forest fires?","a_vi":"Không. Điểm nhiệt không phải đám cháy đã xác nhận. FIRMS nói mỗi điểm là tâm một ô ảnh bị gắn cờ vì có lửa hoặc một nguồn nhiệt khác, và vị trí là tâm ô chứ không phải toạ độ ngọn lửa.","a_en":"No. A hotspot is not a confirmed fire. FIRMS says each point is the centre of a pixel flagged for a fire or another heat source, and the location is the pixel centre, not the flame."},{"q_vi":"VNDMS có phát hiện cháy rừng không?","q_en":"Does VNDMS detect forest fires?","a_vi":"Trang vndms.gov.vn mở ngày 18/10/2026 tự giới thiệu là Hệ thống giám sát thiên tai Việt Nam. Trang đó hiện các nhóm về sạt lở bờ biển, neo đậu tàu, lúa và rau màu, sạt lở và thuỷ lợi. Trang đã mở không có một lớp điểm cháy rừng để trích số.","a_en":"The page vndms.gov.vn, opened on 18 October 2026, calls itself Vietnam's disaster monitoring system. It showed groups for coastal landslides, boat anchorages, rice and vegetables, landslides, and irrigation. The page that opened had no forest-fire detection layer to quote counts from."},{"q_vi":"Bài báo Sơn La năm 2017 dùng được cho cả nước không?","q_en":"Does the 2017 Sơn La paper cover the whole country?","a_vi":"Không. Bài lập bản đồ nguy cơ cho quy hoạch phòng cháy của tỉnh Sơn La. Đó là một tỉnh, một nghiên cứu năm 2017, không phải hệ thống cấp quốc gia. Bài này không chép tỉ lệ bản đồ hay hệ số xác định.","a_en":"No. The paper builds a risk map for Sơn La's fire-prevention planning. That is one province and one 2017 study, not a national system. This article does not copy the map scale or the coefficient of determination."}]
---

**Điểm nhiệt không phải đám cháy đã xác nhận.**

## Quan sát vệ tinh

NASA FIRMS cung cấp điểm nhiệt từ MODIS và VIIRS. Tọa độ là tâm ô ảnh; dữ liệu có thể đến trễ, bỏ sót cháy hoặc ghi nhận nguồn nhiệt khác. [firms-faq]

## Dữ liệu và nghiên cứu bổ trợ

VNDMS là hệ thống giám sát thiên tai; trang được kiểm tra ngày 18/10/2026 không cung cấp lớp điểm cháy rừng để thống kê. Nghiên cứu Sơn La năm 2017 là bản đồ nguy cơ địa phương, không phải lớp phát hiện toàn quốc. [vndms] [son-la-2017]

## Giới hạn cần nhớ

FWI là chỉ số mô hình về thời tiết cháy, không phải cấp dự báo chính thức. FireTrace là công cụ hỗ trợ giáo dục và quan sát, không thay thế thông báo cơ quan chức năng. [firetrace]

## Nguồn

- Hỏi đáp NASA FIRMS: https://www.earthdata.nasa.gov/data/tools/firms/faq [firms-faq]
- VNDMS: https://vndms.gov.vn/ [vndms]
- Nghiên cứu Sơn La (2017): https://doi.org/10.25073/2588-1094/vnuees.4088 [son-la-2017]
- Chữ trên bản đồ FireTrace: https://firetrace.orangecloud.vn [firetrace]

---en---

**A hotspot is not a confirmed fire.**

## Satellite observations

NASA FIRMS provides MODIS and VIIRS hotspots. Coordinates mark pixel centres; observations may arrive late, miss fires or detect other heat sources. [firms-faq]

## Supporting data and research

VNDMS is a disaster monitoring system; the page checked on 18 October 2026 did not provide a wildfire hotspot layer for counting fires. The 2017 Sơn La study maps local risk, not nationwide detections. [vndms] [son-la-2017]

## Remember the limits

The Fire Weather Index (FWI) is a model index. Official forecast levels are issued separately. FireTrace supports education and observation; it does not replace official notices. [firetrace]

## Sources

- NASA FIRMS FAQ: https://www.earthdata.nasa.gov/data/tools/firms/faq [firms-faq]
- VNDMS: https://vndms.gov.vn/ [vndms]
- Sơn La study (2017): https://doi.org/10.25073/2588-1094/vnuees.4088 [son-la-2017]
- Labels on the FireTrace map: https://firetrace.orangecloud.vn [firetrace]
