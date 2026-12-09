---
slug: diem-nhiet-ve-tinh
title_vi: "Điểm nhiệt vệ tinh là gì?"
title_en: "What is a satellite hotspot?"
description_vi: "Vệ tinh nhìn mặt đất theo từng ô. Hiểu kích thước một ô ảnh sẽ giúp bạn biết một chấm trên bản đồ có thể cho biết đến đâu."
description_en: "A satellite reads the ground one pixel at a time. The size of that pixel matters when you try to locate the source of a hotspot."
updated: 2026-12-09
schema: Article, FAQPage
keywords: "điểm nhiệt, vệ tinh, FIRMS, MODIS, VIIRS"
disclaimer_vi: "Điểm nhiệt không phải đám cháy đã xác nhận"
disclaimer_en: "A hotspot is not a confirmed fire."
sources: [{"id":"firms-faq","title_vi":"Hỏi đáp NASA FIRMS về điểm nhiệt đang cháy","title_en":"NASA FIRMS active-fire FAQ","url":"https://www.earthdata.nasa.gov/data/tools/firms/faq","checked":"2026-10-18"}]
faq: [{"q_vi":"Điểm nhiệt có phải đám cháy đã xác nhận không?","q_en":"Is a hotspot a confirmed fire?","a_vi":"Không. NASA FIRMS nói mỗi điểm là tâm một ô ảnh bị gắn cờ vì có một hoặc nhiều đám cháy, hoặc một nguồn nhiệt khác như núi lửa. Cùng trang đó cũng viết rằng có ít nhất một đám cháy trong ô. Hai câu này không giống nhau, nên một điểm nhiệt chưa phải đám cháy đã được kiểm tra dưới đất.","a_en":"No. NASA FIRMS says each point is the centre of a pixel flagged for one or more fires, or another thermal anomaly such as a volcano. The same page also says at least one fire is inside the pixel. Those two sentences do not say the same thing, so a hotspot is not a fire someone has checked on the ground."},{"q_vi":"Ô ảnh lớn cỡ nào?","q_en":"How big is the pixel?","a_vi":"Với MODIS, ô ảnh khoảng 1 km. Với VIIRS, ô ảnh khoảng 375 m. Vị trí ghi trên bản đồ là tâm ô, không phải toạ độ ngọn lửa. Lửa thường nhỏ hơn ô ảnh.","a_en":"For MODIS the pixel is about 1 km. For VIIRS it is about 375 m. The mapped location is the centre of the pixel, not the coordinates of the flame. The fire is often smaller than the pixel."},{"q_vi":"Độ chắc cao có nghĩa là đã có cháy không?","q_en":"Does high confidence mean there is a fire?","a_vi":"Không. Độ chắc giúp người xem cân nhắc chất lượng của từng ô. NASA nói ý nghĩa của số này có thể khác nhau theo vùng, và không có một ngưỡng dùng được cho mọi nơi.","a_en":"No. Confidence helps a reader judge the quality of one pixel. NASA says its meaning can differ by region, and there is no cutoff that works everywhere."}]
---

**Điểm nhiệt không phải đám cháy đã xác nhận.**

## Bên trong một chấm trên bản đồ

Hãy hình dung một ô ảnh nằm vắt qua sườn đồi và thung lũng. Khi cảm biến ghi nhận tín hiệu nhiệt bất thường trong ô đó, NASA FIRMS cung cấp tọa độ tâm ô. Nguồn nhiệt có thể nằm lệch khỏi vị trí ghim trên bản đồ. [firms-faq]

Ở độ phân giải danh định, một ô VIIRS rộng khoảng 375 m, còn một ô MODIS khoảng 1 km. Kích thước thay đổi theo góc quét. Cả ô ảnh có thể sáng lên trên bản đồ dù nguồn nhiệt chỉ chiếm một phần nhỏ bên trong. [firms-faq]

## Vì sao có khói mà bản đồ vẫn trống?

Vệ tinh chỉ quan sát được vào lúc bay qua. Mây, khói dày hoặc tán cây có thể che khuất nguồn nhiệt. Ngược lại, một nguồn nhiệt ngoài rừng cũng có thể tạo tín hiệu. Vì thế, cả chấm màu lẫn khoảng trống đều cần được đọc cùng thời điểm và thông tin tại chỗ. [firms-faq]

## Nguồn

- Hỏi đáp NASA FIRMS: https://www.earthdata.nasa.gov/data/tools/firms/faq [firms-faq]

---en---

**A hotspot is not a confirmed fire.**

## What sits behind the pin

Imagine a pixel that straddles a hillside and a valley. When a sensor picks up unusual heat within it, NASA FIRMS reports the centre of the pixel. The heat source can be some distance from the pin. [firms-faq]

A nominal VIIRS pixel is about 375 m across. A MODIS pixel is about 1 km. Their footprints vary with the viewing angle, and a heat source may occupy only a small fraction of either pixel. [firms-faq]

## Why the map can be blank even when you see smoke

A satellite gets a look as it passes overhead. Clouds, dense smoke or tree cover can obscure a fire. Other heat sources can also register as hotspots. Read both detections and gaps alongside the observation time and reports from the ground. [firms-faq]

## Sources

- NASA FIRMS FAQ: https://www.earthdata.nasa.gov/data/tools/firms/faq [firms-faq]
