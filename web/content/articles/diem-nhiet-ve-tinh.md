---
slug: diem-nhiet-ve-tinh
title_vi: "Điểm nhiệt vệ tinh là gì?"
title_en: "What is a satellite hotspot?"
description_vi: "Điểm nhiệt là vị trí một ô ảnh có tín hiệu nhiệt bất thường khi vệ tinh bay qua. Tọa độ trên bản đồ đánh dấu tâm ô, còn nguồn nhiệt có thể nằm ở chỗ khác trong ô đó."
description_en: "A hotspot marks a pixel where a satellite detected unusual heat during a pass. Its coordinates locate the centre of the pixel; the heat source can lie elsewhere within it."
updated: 2026-12-13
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

![Ảnh Terra/MODIS bao quát miền Nam Việt Nam, có dải khói xám bên bờ biển phía tây nam.](/article-media/terra-20020402.webp)
Ngày 02/04/2002, cảm biến MODIS trên vệ tinh Terra ghi nhận các điểm đỏ ở Việt Nam, Lào và Campuchia. Hãy nhìn xuống phần tây nam Việt Nam: dải khói xám trôi ra biển, còn những điểm đỏ đánh dấu vị trí cảm biến phát hiện nhiệt. [Jacques Descloitres, MODIS Land Rapid Response Team, NASA GSFC](https://science.nasa.gov/earth/earth-observatory/biomass-burning-in-southeast-asia-9395/).

## Vì sao có khói mà bản đồ vẫn trống?

Vệ tinh chỉ quan sát được vào lúc bay qua. Mây, khói dày hoặc tán cây có thể che khuất nguồn nhiệt. Ngược lại, một nguồn nhiệt ngoài rừng cũng có thể tạo tín hiệu. Vì thế, cả chấm màu lẫn khoảng trống đều cần được đọc cùng thời điểm và thông tin tại chỗ. [firms-faq]

![Mây trắng dày che khuất một phần rừng trên sườn núi.](/article-media/may-che-tan-rung.webp)
Mây dày có thể che tín hiệu nhiệt trong lúc vệ tinh bay qua. Tranh minh họa do Workers AI tạo.

## Ô ảnh rộng 375 m có phải toàn bộ diện tích đó đã cháy?

Hãy hình dung một nguồn nhiệt nhỏ nằm sát mép ô ảnh. Cảm biến có thể ghi nhận tín hiệu dù phần lớn ô vẫn là rừng xanh. FireTrace hiển thị điểm ở tâm ô. Nếu phóng to đến mức nhìn rõ từng con đường, ghim vẫn là tâm ô ảnh ban đầu. Việc phóng to bản đồ không làm phép đo vệ tinh chính xác hơn. Vì thế không thể lấy cạnh ô nhân với chính nó để báo cáo số héc-ta rừng bị cháy. [firms-faq]

## Hai lần vệ tinh nhìn thấy nhiệt cho biết điều gì?

Nếu hai lần bay qua đều phát hiện nhiệt gần nhau, bạn có thêm hai mốc quan sát để đối chiếu. Hãy đọc giờ của từng lần và xem chúng có đến từ cùng cảm biến hay không. Khoảng thời gian giữa hai lần bay vẫn là một khoảng trống. Chỉ hai dấu chấm chưa thể cho biết ngọn lửa đã đi theo đường nào, cháy liên tục bao lâu hay lực lượng tại chỗ đã xử lý xong chưa. [firms-faq]

## Nguồn

- Hỏi đáp NASA FIRMS: https://www.earthdata.nasa.gov/data/tools/firms/faq [firms-faq]

---en---

**A hotspot is not a confirmed fire.**

## What sits behind the pin

Imagine a pixel that straddles a hillside and a valley. When a sensor picks up unusual heat within it, NASA FIRMS reports the centre of the pixel. The heat source can be some distance from the pin. [firms-faq]

A nominal VIIRS pixel is about 375 m across. A MODIS pixel is about 1 km. Their footprints vary with the viewing angle, and a heat source may occupy only a small fraction of either pixel. [firms-faq]

![Terra MODIS view of southern Vietnam with a grey smoke plume near the southwestern coast.](/article-media/terra-20020402.webp)
On 2 April 2002, Terra’s MODIS sensor recorded hotspots in Vietnam, Laos and Cambodia. Look near the southwestern tip of Vietnam: a grey plume drifts out to sea, while red marks identify heat detections. [Jacques Descloitres, MODIS Land Rapid Response Team, NASA GSFC](https://science.nasa.gov/earth/earth-observatory/biomass-burning-in-southeast-asia-9395/).

## Why the map can be blank even when you see smoke

A satellite gets a look as it passes overhead. Clouds, dense smoke or tree cover can obscure a fire. Other heat sources can also register as hotspots. Read both detections and gaps alongside the observation time and reports from the ground. [firms-faq]

![Dense clouds obscure part of a forested mountainside.](/article-media/may-che-tan-rung.webp)
Thick clouds can obscure a heat signal during a satellite pass. Illustration generated with Workers AI.

## Does a 375 m pixel mean that the whole area burned?

Picture a small heat source near the edge of a pixel. A sensor can register its heat while most of the pixel remains green woodland. FireTrace places the pin at the centre. Zoom in until individual roads appear and the pin still represents the original pixel centre. Zooming changes the map scale, not the precision of the observation. Multiplying pixel width by pixel height is therefore not a way to estimate hectares burned. [firms-faq]

## What do two detections tell us?

Two nearby detections on separate passes give you two observation times to compare. Check each timestamp and whether the same sensor made both observations. There is still a gap between those moments. The two dots alone cannot trace a flame front, establish how long a fire burned continuously or tell you when crews brought it under control. [firms-faq]

## Sources

- NASA FIRMS FAQ: https://www.earthdata.nasa.gov/data/tools/firms/faq [firms-faq]
