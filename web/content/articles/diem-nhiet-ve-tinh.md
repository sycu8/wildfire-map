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
faq: [{"q_vi": "Điểm nhiệt có phải đám cháy đã xác nhận không?", "q_en": "Is a hotspot a confirmed fire?", "a_vi": "Một điểm đánh dấu nơi cảm biến ghi nhận nhiệt. Muốn biết nguyên nhân, cần đối chiếu với thông tin tại chỗ.", "a_en": "A hotspot marks a heat signal. Evidence from the ground helps establish what caused it."}, {"q_vi": "Ô ảnh lớn cỡ nào?", "q_en": "How big is the pixel?", "a_vi": "Kích thước danh định là khoảng 375 m với VIIRS và 1 km với MODIS. Ghim nằm ở tâm ô ảnh.", "a_en": "Nominal pixel size is about 375 m for VIIRS and 1 km for MODIS. The pin marks the centre."}, {"q_vi": "Độ tin cậy cao có nghĩa là đã có cháy không?", "q_en": "Does high confidence mean there is a fire?", "a_vi": "Chưa đủ để kết luận. Độ tin cậy mô tả chất lượng phát hiện của cảm biến, còn nguyên nhân phát nhiệt cần được xác minh riêng.", "a_en": "No. Confidence describes the quality of the detection. The cause of the heat needs separate verification."}]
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
