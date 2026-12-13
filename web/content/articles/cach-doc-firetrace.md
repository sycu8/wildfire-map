---
slug: cach-doc-firetrace
title_vi: "Cách đọc bản đồ FireTrace"
title_en: "How to read the FireTrace map"
description_vi: "Để đọc một điểm trên FireTrace, hãy xem giờ vệ tinh bay qua, tên cảm biến và nguồn đối chiếu. Khoảng thời gian đang chọn quyết định những điểm nào xuất hiện trên bản đồ."
description_en: "To read a FireTrace point, check the satellite pass time, sensor and supporting report. The selected time window determines which observations appear on the map."
updated: 2026-12-13
schema: Article, FAQPage
keywords: "FireTrace, cách đọc bản đồ, độ chắc, độ nóng, chỉ số mô hình"
disclaimer_vi: "Điểm nhiệt không phải đám cháy đã xác nhận"
disclaimer_en: "A hotspot is not a confirmed fire."
sources: [{"id":"firetrace","title_vi":"Chữ trên bản đồ FireTrace","title_en":"Labels on the FireTrace map","url":"https://chayrung.vn","checked":"2026-10-18"},{"id":"firms-faq","title_vi":"Hỏi đáp NASA FIRMS về điểm nhiệt đang cháy","title_en":"NASA FIRMS active-fire FAQ","url":"https://www.earthdata.nasa.gov/data/tools/firms/faq","checked":"2026-10-18"}]
faq: [{"q_vi": "Một điểm trên bản đồ nghĩa là gì?", "q_en": "What does a dot on the map mean?", "a_vi": "Đó là tâm một ô ảnh mà vệ tinh ghi nhận nhiệt bất thường. Bạn có thể mở thẻ điểm để xem cảm biến và giờ quan sát.", "a_en": "It marks the centre of a pixel where a satellite detected unusual heat. Open the point to see the sensor and observation time."}, {"q_vi": "Độ tin cậy cao có xác nhận cháy không?", "q_en": "Does high certainty confirm a fire?", "a_vi": "Độ tin cậy cao cho biết tín hiệu phát hiện rõ hơn. Để xác nhận cháy rừng, vẫn cần thông tin từ hiện trường.", "a_en": "High confidence means the sensor detected a clearer signal. Confirmation of a forest fire still requires evidence from the ground."}, {"q_vi": "Chỉ số thời tiết cháy trên bản đồ có phải cấp dự báo I đến V không?", "q_en": "Is the fire-weather number on the map forecast level I to V?", "a_vi": "FWI là chỉ số mô hình. Cấp I–V là cấp dự báo do địa phương công bố. Hãy đọc cấp ghi trên thông báo của nơi bạn quan tâm.", "a_en": "FWI is a model index. For the official level from I to V, read the notice issued for the locality."}]
---

**Điểm nhiệt không phải đám cháy đã xác nhận.**

## Bắt đầu bằng thời điểm quan sát

Chọn khoảng thời gian bạn muốn xem rồi mở một điểm trên bản đồ. Nếu chọn 30 ngày, một dấu chấm còn hiện hôm nay có thể là quan sát từ nhiều tuần trước. Khi thu nhỏ bản đồ, một cụm có thể gộp nhiều quan sát. [firetrace]

![Bộ lọc 30 ngày đang được chọn, cạnh bản đồ là danh sách tỉnh có điểm nhiệt.](/article-media/range-vi.webp)
Bước 1. Chọn “30 ngày” ở thanh trên. Danh sách bên phải cho biết tỉnh nào có điểm trong khoảng đã chọn. Ảnh chụp ngày 10/12/2026. [Mở bản đồ FireTrace](https://chayrung.vn/). Nền bản đồ: OpenFreeMap, OpenMapTiles, [© OpenStreetMap](https://www.openstreetmap.org/copyright).

## Ba con số kể ba chuyện khác nhau

Giờ quan sát cho biết lúc vệ tinh ghi nhận tín hiệu. Độ tin cậy cho biết mức chắc chắn của phép phát hiện. FRP cho biết công suất bức xạ nhiệt tại lần quan sát đó. Muốn biết bao nhiêu héc-ta rừng bị ảnh hưởng, bạn cần số liệu diện tích từ một nguồn khác. [firms-faq]

FWI là chỉ số mô hình về thời tiết cháy. Để biết cấp dự báo I–V đang áp dụng ở nơi mình sống, hãy xem thông báo của địa phương. Nếu thẻ điểm có bài báo, hãy đối chiếu cả địa danh lẫn ngày xảy ra vụ việc. [firetrace]

![Bản đồ phóng vào Nghệ An, danh sách bên phải mở chi tiết của tỉnh.](/article-media/province-vi.webp)
Bước 2. Chọn “Nghệ An” trong danh sách để xem điểm quan sát và thời gian ghi nhận. Nhãn “Vừa” đi với điểm nhiệt đang xem. Ảnh chụp ngày 10/12/2026. [Mở bản đồ FireTrace](https://chayrung.vn/). Nền bản đồ: OpenFreeMap, OpenMapTiles, [© OpenStreetMap](https://www.openstreetmap.org/copyright).

## Vì sao bản đồ 7 ngày có nhiều chấm hơn bản đồ 24 giờ?

Thử chọn một tỉnh và giữ nguyên mức thu phóng. Xem trong 24 giờ trước, sau đó chuyển sang 7 ngày. Nếu một chấm chỉ xuất hiện ở lần xem thứ hai, hãy mở thẻ điểm và đọc ngày quan sát. Một tín hiệu từ hôm kia vẫn thuộc khoảng 7 ngày dù khung 24 giờ đã đi qua. Nếu cùng vị trí được vệ tinh quan sát nhiều lần, số lần ghi nhận cũng có thể tăng. Đếm các chấm trên màn hình vì thế chưa cho biết tỉnh đã xảy ra bao nhiêu vụ cháy. [firetrace]

## Nếu gửi bản đồ cho người khác, nên gửi kèm gì?

Một ảnh chụp chỉ có chấm đỏ rất dễ bị hiểu là tin cháy vừa xảy ra. Hãy ghi tên địa phương, khoảng thời gian đang xem và giờ quan sát trên thẻ điểm. Nếu có bài báo, gửi cả đường dẫn để người nhận đọc bối cảnh. Ví dụ, một chú thích như “quan sát vệ tinh trong 7 ngày qua, chưa rõ tình trạng hiện tại” nói chính xác hơn “ở đây đang cháy”.

![Hai người cùng xem các điểm trên bản đồ điện thoại.](/article-media/chia-se-ban-do.webp)
Khi chia sẻ bản đồ, hãy kèm khoảng thời gian đã chọn và giờ quan sát. Tranh minh họa do Workers AI tạo.

## Nguồn

- Chữ trên bản đồ FireTrace, đọc ngày 18/10/2026: https://chayrung.vn [firetrace]
- Hỏi đáp NASA FIRMS: https://www.earthdata.nasa.gov/data/tools/firms/faq [firms-faq]

---en---

**A hotspot is not a confirmed fire.**

## Start with the observation time

Choose a time window and open a point on the map. In the 30-day view, a dot you see today may come from a pass several weeks ago. Zoom out and several observations may appear as one cluster. [firetrace]

![The 30-day filter is selected above the map and the province list is on the right.](/article-media/range-en.webp)
Step 1. Select “30 days” in the top bar. The list shows which provinces have observations in that window. Screenshot taken 10 December 2026. [Open the FireTrace map](https://chayrung.vn/). Basemap: OpenFreeMap, OpenMapTiles, [© OpenStreetMap](https://www.openstreetmap.org/copyright).

## Read each number on its own terms

The timestamp tells you when the satellite passed. Confidence describes the detection. Fire radiative power (FRP) measures the rate of radiant heat release at that moment. To find out how many hectares burned, look for a separate assessment of the area. [firms-faq]

The Fire Weather Index (FWI) is a model index. Check your local notice for the official level on the I–V scale. When a point links to a news report, compare both the place and the date of the incident. [firetrace]

![The map zooms to Nghe An and the side panel shows its observations.](/article-media/province-en.webp)
Step 2. Select “Nghe An” in the list to see the observation and its time. “Medium” refers to the hotspot shown here. Screenshot taken 10 December 2026. [Open the FireTrace map](https://chayrung.vn/). Basemap: OpenFreeMap, OpenMapTiles, [© OpenStreetMap](https://www.openstreetmap.org/copyright).

## Why does the seven-day view show more dots than the 24-hour view?

Keep the province and zoom level fixed. Start with 24 hours, switch to seven days and open a point that has just appeared. A pass from two days ago belongs in the second view even though it has dropped out of the first. Repeated passes can also record heat in the same place. Counting the marks on screen will therefore give you a different number from a count of separate fire incidents. [firetrace]

## What should I include when I share the map?

A screenshot of a red dot can look like breaking news. Include the locality, the selected time window and the pass time shown on the point card. Share the original report if one is linked. A caption such as “Satellite observation from the past seven days; current conditions unknown” gives the reader the information needed to interpret the image.

![Two people looking at map markers on a phone.](/article-media/chia-se-ban-do.webp)
Include the selected date range and observation time when sharing a map. Illustration generated with Workers AI.

## Sources

- Labels on the FireTrace map, read on 18 October 2026: https://chayrung.vn [firetrace]
- NASA FIRMS FAQ: https://www.earthdata.nasa.gov/data/tools/firms/faq [firms-faq]
