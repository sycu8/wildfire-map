---
slug: diem-nhiet-ve-tinh
title_vi: "Điểm nhiệt vệ tinh là gì?"
title_en: "What is a satellite hotspot?"
description_vi: "Vệ tinh phát hiện nhiệt như thế nào và vì sao cần xác minh thực địa."
description_en: "How satellites detect heat and why ground verification matters."
updated: 2026-12-09
schema: Article, FAQPage
keywords: "điểm nhiệt, vệ tinh, FIRMS, MODIS, VIIRS"
disclaimer_vi: "Điểm nhiệt không phải đám cháy đã xác nhận"
disclaimer_en: "A hotspot is not a confirmed fire."
sources: [{"id":"firms-faq","title_vi":"Hỏi đáp NASA FIRMS về điểm nhiệt đang cháy","title_en":"NASA FIRMS active-fire FAQ","url":"https://www.earthdata.nasa.gov/data/tools/firms/faq","checked":"2026-10-18"}]
faq: [{"q_vi":"Điểm nhiệt có phải đám cháy đã xác nhận không?","q_en":"Is a hotspot a confirmed fire?","a_vi":"Không. NASA FIRMS nói mỗi điểm là tâm một ô ảnh bị gắn cờ vì có một hoặc nhiều đám cháy, hoặc một nguồn nhiệt khác như núi lửa. Cùng trang đó cũng viết rằng có ít nhất một đám cháy trong ô. Hai câu này không giống nhau, nên một điểm nhiệt chưa phải đám cháy đã được kiểm tra dưới đất.","a_en":"No. NASA FIRMS says each point is the centre of a pixel flagged for one or more fires, or another thermal anomaly such as a volcano. The same page also says at least one fire is inside the pixel. Those two sentences do not say the same thing, so a hotspot is not a fire someone has checked on the ground."},{"q_vi":"Ô ảnh lớn cỡ nào?","q_en":"How big is the pixel?","a_vi":"Với MODIS, ô ảnh khoảng 1 km. Với VIIRS, ô ảnh khoảng 375 m. Vị trí ghi trên bản đồ là tâm ô, không phải toạ độ ngọn lửa. Lửa thường nhỏ hơn ô ảnh.","a_en":"For MODIS the pixel is about 1 km. For VIIRS it is about 375 m. The mapped location is the centre of the pixel, not the coordinates of the flame. The fire is often smaller than the pixel."},{"q_vi":"Độ chắc cao có nghĩa là đã có cháy không?","q_en":"Does high confidence mean there is a fire?","a_vi":"Không. Độ chắc giúp người xem cân nhắc chất lượng của từng ô. NASA nói ý nghĩa của số này có thể khác nhau theo vùng, và không có một ngưỡng dùng được cho mọi nơi.","a_en":"No. Confidence helps a reader judge the quality of one pixel. NASA says its meaning can differ by region, and there is no cutoff that works everywhere."}]
---

**Điểm nhiệt không phải đám cháy đã xác nhận.**

## Một dấu hiệu từ vệ tinh

NASA FIRMS đánh dấu ô ảnh có tín hiệu nhiệt bất thường. Tọa độ là tâm ô ảnh, không phải vị trí chính xác của ngọn lửa. Ô MODIS khoảng 1 km, VIIRS khoảng 375 m; kích thước thay đổi theo góc quét. [firms-faq]

## Vì sao có thể sai hoặc bỏ sót?

Nguồn nhiệt khác, nhiễu quan sát hoặc ánh sáng phản chiếu có thể tạo điểm nhiệt. Mây, khói dày, tán cây và khoảng cách giữa các lần bay qua có thể che khuất cháy. Độ tin cậy cao không thay thế xác minh thực địa. [firms-faq]

Dữ liệu gần thời gian thực có độ trễ; không thấy điểm nhiệt không có nghĩa là không có cháy.

## Nguồn

- Hỏi đáp NASA FIRMS: https://www.earthdata.nasa.gov/data/tools/firms/faq [firms-faq]

---en---

**A hotspot is not a confirmed fire.**

## A satellite signal

NASA FIRMS flags pixels with unusual thermal signals. Coordinates identify the pixel centre, not the exact flame location. MODIS pixels are roughly 1 km and VIIRS roughly 375 m, varying with scan geometry. [firms-faq]

## Why errors and omissions occur

Other heat sources, observation artefacts and reflected sunlight can produce hotspots. Clouds, thick smoke, canopy and gaps between passes can hide fires. High confidence is not ground verification. [firms-faq]

Near-real-time data have delays; no hotspot does not establish that no fire exists.

## Sources

- NASA FIRMS FAQ: https://www.earthdata.nasa.gov/data/tools/firms/faq [firms-faq]
