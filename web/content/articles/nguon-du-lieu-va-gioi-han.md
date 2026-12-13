---
slug: nguon-du-lieu-va-gioi-han
title_vi: "FireTrace lấy dữ liệu từ đâu?"
title_en: "Where does FireTrace get its data?"
description_vi: "FireTrace kết hợp quan sát vệ tinh, tin đối chiếu và dữ liệu thời tiết. Trước khi trích một con số, hãy xác định nó mô tả một điểm nhiệt, cả vụ cháy hay nguy cơ tại địa phương."
description_en: "FireTrace brings together satellite observations, reports and weather data. Before quoting a number, check whether it describes one detection, the whole incident or local fire danger."
updated: 2026-12-13
schema: Article, FAQPage
keywords: "NASA FIRMS, VNDMS, giới hạn dữ liệu, chỉ số mô hình"
disclaimer_vi: "Điểm nhiệt không phải đám cháy đã xác nhận"
disclaimer_en: "A hotspot is not a confirmed fire."
sources: [{"id": "firms-faq", "title_vi": "Hỏi đáp NASA FIRMS về điểm nhiệt đang cháy", "title_en": "NASA FIRMS active-fire FAQ", "url": "https://www.earthdata.nasa.gov/data/tools/firms/faq", "checked": "2026-10-18"}, {"id": "vndms", "title_vi": "Trang chủ Hệ thống giám sát thiên tai Việt Nam", "title_en": "Vietnam Disaster Monitoring System home page", "url": "https://vndms.gov.vn/", "checked": "2026-10-18"}, {"id": "son-la-2017", "title_vi": "File PDF bài báo VNU 2017 về bản đồ nguy cơ cháy rừng Sơn La", "title_en": "PDF of the 2017 VNU paper on a Sơn La forest-fire risk map", "url": "https://js.vnu.edu.vn/EES/article/view/4088/3830", "checked": "2026-10-18"}, {"id": "firetrace", "title_vi": "Chữ trên bản đồ FireTrace", "title_en": "Labels on the FireTrace map", "url": "https://chayrung.vn", "checked": "2026-10-18"}, {"id": "son-la-report", "title_vi": "Nhân Dân, vụ cháy rừng tại Sơn La", "title_en": "Nhân Dân report on the Sơn La fire", "url": "https://nhandan.vn/son-la-chay-rung-trong-dem-thiet-hai-khoang-4ha-post868409.html", "checked": "2026-12-09"}]
faq: [{"q_vi": "FireTrace có phải danh sách cháy rừng đã xác nhận không?", "q_en": "Is FireTrace a list of confirmed forest fires?", "a_vi": "Bản đồ hiển thị các quan sát đã qua bộ lọc. Hãy mở từng điểm để xem nhãn và nguồn đối chiếu, nếu có.", "a_en": "The map displays filtered observations. Open a point to see its label and any supporting report."}, {"q_vi": "VNDMS có phát hiện cháy rừng không?", "q_en": "Does VNDMS detect forest fires?", "a_vi": "VNDMS cung cấp thông tin giám sát thiên tai. Các điểm nhiệt trên FireTrace lấy từ NASA FIRMS.", "a_en": "VNDMS provides disaster-monitoring information. FireTrace gets its satellite hotspots from NASA FIRMS."}, {"q_vi": "Bài báo Sơn La năm 2017 dùng được cho cả nước không?", "q_en": "Does the 2017 Sơn La paper cover the whole country?", "a_vi": "Nghiên cứu dùng dữ liệu địa phương để lập bản đồ nguy cơ cho Sơn La. Kết quả cần được đọc trong phạm vi tỉnh và thời kỳ nghiên cứu.", "a_en": "The researchers used local data to map risk in Sơn La. Read the findings in the context of that province and study period."}]
---

**Điểm nhiệt không phải đám cháy đã xác nhận.**

## Muốn biết vệ tinh đã thấy gì

Mở thẻ điểm và xem tên cảm biến cùng giờ quan sát. NASA FIRMS phân phối các điểm nhiệt từ MODIS và VIIRS. Tọa độ là tâm ô ảnh. Tín hiệu này giúp khoanh vùng tìm hiểu, nhưng riêng nó chưa cho biết bao nhiêu rừng đã cháy. [firms-faq]

![Ảnh Terra/MODIS bao quát miền Nam Việt Nam, có dải khói xám bên bờ biển phía tây nam.](/article-media/terra-20020402.webp)
Thử đối chiếu nguồn gốc một bức ảnh. NASA ghi ngày chụp là 02/04/2002, tên vệ tinh là Terra và cảm biến là MODIS. Ngày NASA đăng bài là 10/04/2002, muộn hơn tám ngày. Khi trích dẫn một quan sát, hãy ghi ngày vệ tinh chụp. [Jacques Descloitres, MODIS Land Rapid Response Team, NASA GSFC](https://science.nasa.gov/earth/earth-observatory/biomass-burning-in-southeast-asia-9395/).

## Muốn tìm hiểu một vụ việc

Nếu có bài báo đi kèm, hãy mở bài gốc và kiểm tra địa điểm, ngày xảy ra cháy và người cung cấp số liệu. Ngày đăng bài có thể khác ngày xảy ra vụ việc. Một số liệu thiệt hại được báo cáo cho cả vụ cũng không thể chia đều cho các điểm vệ tinh. [firetrace]

## Muốn hiểu nguy cơ

FWI là chỉ số mô hình về thời tiết cháy. Nghiên cứu Sơn La năm 2017 cho thấy cách lập bản đồ nguy cơ ở một địa phương. Còn VNDMS là hệ thống giám sát thiên tai. Mỗi nguồn trả lời một câu hỏi riêng, và không thể cộng chúng lại thành tổng số vụ cháy rừng. [firetrace] [son-la-2017] [vndms]

## Ví dụ ở Sơn La: đọc một hồ sơ có bài báo

Trong hồ sơ ngày 28/03/2025, quan sát vệ tinh có tên cảm biến và thời điểm bay qua. Tin báo chí về vụ cháy ở Sơn La lại kể diễn biến tại hiện trường. Nếu trích diện tích mà báo nêu, hãy ghi tên báo và nói rõ đó là ước tính cho vụ việc. Đừng gán số héc-ta ấy cho từng chấm vệ tinh quanh khu vực, vì như vậy cùng một phần rừng có thể bị tính nhiều lần. [son-la-report]

![Kính lúp đặt trên ảnh một con đường trong rừng, cạnh ảnh nhìn từ trên cao.](/article-media/doi-chieu-anh.webp)
Khi đối chiếu tin với ảnh vệ tinh, hãy kiểm tra cả địa điểm lẫn thời gian của từng nguồn. Tranh minh họa do Workers AI tạo.

## Có thể cộng số chấm để tính tổng thiệt hại không?

Hãy bắt đầu từ đơn vị đo. FRP là công suất bức xạ nhiệt, còn diện tích rừng thường được tính bằng héc-ta. Số điểm quan sát, số vụ được báo và số héc-ta thiệt hại là ba đại lượng khác nhau. Khi một thẻ điểm chưa có số đo diện tích, cách ghi phù hợp là “chưa có số liệu diện tích cho điểm này”. Điền số 0 sẽ biến một điều chưa biết thành một kết luận. [firms-faq]

## Trích dẫn sao cho người khác kiểm tra lại được?

Kèm đường dẫn gốc, địa danh, thời điểm quan sát hoặc ngày xảy ra vụ việc. Nếu một bản tin được cập nhật sau đó, ghi rõ con số bạn dùng đến từ bản tin nào. Với dữ liệu mô hình, hãy gọi đó là ước tính và giữ nguyên đơn vị. Người đọc khi ấy có thể quay lại đúng nguồn để hiểu con số trong bối cảnh ban đầu.

## Nguồn

- Nhân Dân, vụ cháy tại Sơn La: https://nhandan.vn/son-la-chay-rung-trong-dem-thiet-hai-khoang-4ha-post868409.html [son-la-report]

- Hỏi đáp NASA FIRMS: https://www.earthdata.nasa.gov/data/tools/firms/faq [firms-faq]
- VNDMS: https://vndms.gov.vn/ [vndms]
- Nghiên cứu Sơn La (2017): https://doi.org/10.25073/2588-1094/vnuees.4088 [son-la-2017]
- Chữ trên bản đồ FireTrace: https://chayrung.vn [firetrace]

---en---

**A hotspot is not a confirmed fire.**

## To see what the satellite observed

Open the point and look for the sensor and observation time. NASA FIRMS distributes hotspots detected by MODIS and VIIRS. Its coordinates mark the pixel centre. The signal helps narrow down an area of interest, but cannot by itself tell you how much forest burned. [firms-faq]

![Terra MODIS view of southern Vietnam with a grey smoke plume near the southwestern coast.](/article-media/terra-20020402.webp)
Try checking this image against its original record. NASA lists 2 April 2002 as the acquisition date, Terra as the satellite and MODIS as the sensor. The article was published eight days later, on 10 April. Cite the acquisition date when describing the observation. [Jacques Descloitres, MODIS Land Rapid Response Team, NASA GSFC](https://science.nasa.gov/earth/earth-observatory/biomass-burning-in-southeast-asia-9395/).

## To understand an incident

When a report is linked, open the original and check the place, the incident date and who supplied the figures. Publication may come later. An estimate for the whole incident cannot be divided evenly among satellite detections. [firetrace]

## To understand risk

The Fire Weather Index (FWI) is a model index. A 2017 Sơn La study illustrates how researchers mapped risk in one province. VNDMS, in turn, monitors natural disasters. The three sources address different questions and cannot be added together to count forest fires. [firetrace] [son-la-2017] [vndms]

## A Sơn La example: reading a record alongside a news report

In the record dated 28 March 2025, the satellite observation identifies a sensor and a pass time. Reporting from Sơn La describes what happened on the ground. If you quote a newspaper’s area estimate, credit the report and state that it refers to the incident. Assigning the same hectares to every nearby satellite point could count the same patch of forest several times. [son-la-report]

![A magnifier over a forest path photograph next to an aerial view.](/article-media/doi-chieu-anh.webp)
Check the location and time of each source when comparing reports with satellite observations. Illustration generated with Workers AI.

## Can I add up the dots to estimate total damage?

Start with the units. FRP measures radiant power, while forest area is commonly measured in hectares. A count of observations, a count of reported incidents and a figure for hectares damaged answer different questions. When a point has no area measurement, report that the area is unknown. Entering zero would turn an unknown into a finding. [firms-faq]

## How do I cite a figure so someone else can check it?

Give the original link, the locality and the pass time or incident date. If a later bulletin revises an estimate, identify which bulletin your number came from. For model output, call it an estimate and preserve the units. A reader can then follow the figure back to the context in which it was produced.

## Sources

- Nhân Dân report on the Sơn La fire: https://nhandan.vn/son-la-chay-rung-trong-dem-thiet-hai-khoang-4ha-post868409.html [son-la-report]

- NASA FIRMS FAQ: https://www.earthdata.nasa.gov/data/tools/firms/faq [firms-faq]
- VNDMS: https://vndms.gov.vn/ [vndms]
- Sơn La study (2017): https://doi.org/10.25073/2588-1094/vnuees.4088 [son-la-2017]
- Labels on the FireTrace map: https://chayrung.vn [firetrace]
