<a href="https://chayrung.vn/"><img src="web/public/og/home.png" width="100%" alt="FireTrace · Theo dõi điểm nhiệt, cùng giữ rừng."></a>

<p align="center">
  <a href="https://github.com/sycu8/wildfire-map/releases/tag/v2026.12.14"><img src="docs/images/badge-version.svg" alt="FireTrace v2026.12.14"></a>
  <a href="https://firms.modaps.eosdis.nasa.gov/"><img src="docs/images/badge-firms.svg" alt="NASA FIRMS"></a>
  <a href="web/package.json"><img src="docs/images/badge-map.svg" alt="MapLibre GL JS"></a>
  <a href="shared/incidents.ts"><img src="docs/images/badge-typescript.svg" alt="TypeScript 5.9"></a>
  <a href="pipeline/wrangler.jsonc"><img src="docs/images/badge-worker.svg" alt="Cloudflare Workers"></a>
</p>

**Tiếng Việt** · [English](README.en.md)　|　[**Mở bản đồ**](https://chayrung.vn/) · [Gửi ghi nhận](https://chayrung.vn/ghi-nhan) · [Tra cứu vụ việc](https://chayrung.vn/vu-viec) · [Theo dõi địa bàn](https://chayrung.vn/theo-doi)

[Đọc bản đồ](#đọc-bản-đồ) · [Từ quan sát đến xác minh](#từ-quan-sát-đến-xác-minh) · [Chạy trên máy](#chạy-trên-máy)

> **Đọc đúng tín hiệu** · Điểm nhiệt vệ tinh chưa đủ để kết luận có cháy. Đối chiếu điểm nhiệt với thời gian quan sát, cảnh báo tại địa phương và thông tin xác minh tại hiện trường.

**FireTrace** giúp người dân và kiểm lâm cùng theo dõi nguy cơ cháy rừng ở Việt Nam. Bạn có thể đối chiếu điểm nhiệt NASA FIRMS với cấp cảnh báo theo xã từ [PCCCR](https://v2.pcccr.vn/), gửi ghi nhận hiện trường và xem căn cứ xác minh từng vụ việc.

[**Bản đồ nguy cơ 72 giờ**](https://chayrung.vn/?forecast=72h) · Mỗi ô hiển thị mức FWI cao nhất trong ba mốc trưa kế tiếp theo giờ Việt Nam. Chỉ hiển thị ô có đủ ba mốc dự báo. Chọn **Tắt dự báo** để quay về bản đồ và bỏ tham số forecast khỏi đường dẫn. Đây là chỉ số thời tiết tham khảo, không phải cảnh báo chính thức hay xác suất xảy ra cháy.

**Cập nhật 19/12/2026** · [FireTrace Intelligence](https://chayrung.vn/intelligence) so sánh hai tuần quan sát ở 34 tỉnh, thành. [Không gian kiểm lâm](https://chayrung.vn/kiem-lam/dia-ban) hỗ trợ mời theo địa bàn, cảnh báo email và ghi nhận GPS, ảnh nội bộ, tiến độ xử lý. Xem [hướng dẫn vận hành](docs/p1-pilot.md).

**[Mới trong v2026.12.14](https://github.com/sycu8/wildfire-map/releases/tag/v2026.12.14)** · Tìm điểm nhiệt trong vòng 5 km, gửi ghi nhận cho từng điểm và xem căn cứ của [hồ sơ cháy rừng công khai](https://chayrung.vn/?view=sources).

[![Bản đồ điểm nhiệt 7 ngày, cấp cảnh báo PCCCR và ô tìm tỉnh thành](docs/images/map-7-days.png)](https://chayrung.vn/)

> [!IMPORTANT]
> **Một chấm đỏ cho biết mức nhiệt cao.** Để biết có cháy rừng hay chưa, hãy xem trạng thái hồ sơ và căn cứ xác minh. Nhiều lượt vệ tinh đi qua có thể cùng ghi nhận một vụ.

## Đọc bản đồ

**Trên điện thoại và máy tính bảng**, bản đồ mở rộng hết chiều ngang. Bấm **Bộ lọc** để chọn nhóm điểm, **Tỉnh thành** để tìm địa phương hoặc **Thời gian** để xem diễn biến. Bấm **Bản đồ** để đóng bảng đang mở. [Xem giao diện máy tính bảng](docs/images/tablet-map.png).

**Cách đọc lớp PCCCR** · Cấp III–V cho biết nguy cơ cháy rừng theo địa bàn. Viền tím cho biết điểm có trong dữ liệu PCCCR. Khi xem **Tất cả điểm nhiệt** trong 24 giờ, 7 ngày hoặc 30 ngày, bạn có thể bật riêng từng lớp PCCCR và FIRMS. Khi bật cả hai, FireTrace đối chiếu các quan sát để tránh đếm trùng. Nếu hai hệ thống cùng ghi nhận một lượt vệ tinh, người duyệt chỉ tính đó là một nguồn căn cứ. [Phạm vi và giới hạn dữ liệu](docs/pcccr.md) · [Cách kiểm lâm đối chiếu tin báo chí](docs/press-review.md)

| Bộ lọc | Ý nghĩa | Khi nào có thể chọn |
| --- | --- | --- |
| 🟠 Tất cả điểm nhiệt | Quan sát vệ tinh qua bộ lọc vị trí và lớp phủ rừng. Màu chấm thể hiện mức nhiệt. | 24 giờ, 7 ngày, 30 ngày |
| ❓ Nghi vấn cháy rừng | Tín hiệu cần kiểm tra, chẳng hạn nhiều lượt quan sát gần nhau hoặc có tin báo liên quan. | Mọi mốc, kể cả 1, 3 và 5 năm |
| ◆ Cháy rừng theo nguồn | Hồ sơ công khai đã được duyệt theo tài liệu. Vị trí tham khảo, chưa xác minh thực địa. | Mọi mốc, kể cả 1, 3 và 5 năm |
| ✓ Cháy rừng đã xác minh thực địa | Người xác minh đã dùng biên bản kiểm tra thực địa làm căn cứ cho kết luận công khai. | Mọi mốc, kể cả 1, 3 và 5 năm |

Khi bật định vị, bấm **Quanh tôi** để xem các điểm nhiệt trong bán kính **5 km** trong **24 giờ** qua. Chạm vào cụm có số trên bản đồ chi tiết để chọn từng lượt quan sát, xếp từ gần đến xa. Trình duyệt tính khoảng cách đường chim bay ngay trên thiết bị. Hai lượt quan sát có thể cùng ghi nhận một vụ cháy.

Bạn có thể bật nhiều lớp hồ sơ cùng lúc. [Tra cứu vụ việc](https://chayrung.vn/vu-viec) còn có các kết luận về đốt ruộng, đốt rác và nguồn nhiệt khác.

## Hồ sơ công khai và ảnh vệ tinh

[**Xem hồ sơ 5 năm trên bản đồ**](https://chayrung.vn/?view=sources) · [Thống kê theo tỉnh, tháng và năm](https://chayrung.vn/vu-viec) · [Dữ liệu tổng hợp ngày 13/12/2026](docs/data/2026-12-13.json)

Ngày 13/12/2026, FireTrace có **14 hồ sơ theo nguồn** và **0 hồ sơ xác minh thực địa**. Trong số 14 hồ sơ, 3 vụ bắt đầu năm 2024, 3 vụ năm 2025 và 8 vụ năm 2026. Mỗi hồ sơ được tính một lần theo ngày bắt đầu tại Việt Nam, dù vệ tinh có thể ghi nhận nhiều lượt. Số liệu chỉ phản ánh hồ sơ công khai của dự án.

Mở [hồ sơ Quy Nhơn Nam, Gia Lai](https://chayrung.vn/vu-viec/history-2026-08-27-52-quy-nhon-nam) để xem ảnh trước và sau, chọn Sentinel-2 hoặc Landsat 8/9 và kiểm tra ảnh gốc. **13/14 hồ sơ** có thể so sánh định lượng, trong đó 12 hồ sơ có cả hai nguồn ảnh. Hồ sơ còn lại chỉ có ảnh tham khảo. Biến động độ xanh và chỉ số cháy (dNBR) có thể chịu ảnh hưởng của mùa vụ. Cần kiểm tra thực địa để kết luận diện tích thiệt hại.

**API công khai** · [JSON toàn quốc](https://chayrung.vn/api/open/v1/incidents) · [GeoJSON Gia Lai 2026](https://chayrung.vn/api/open/v1/incidents?province=52&year=2026&format=geojson) · [Bộ lọc, phân trang và giới hạn](docs/api.md#open-incident-data-v1). Khi sử dụng, ghi nguồn FireTrace và dẫn lại hồ sơ để người đọc kiểm tra các đính chính.

## Từ quan sát đến xác minh

| 1 · Chọn điểm | 2 · Gửi ghi nhận | 3 · Kiểm lâm đối chiếu |
| :---: | :---: | :---: |
| ![Bản đồ di động với thanh điều hướng bên dưới](docs/images/mobile-map.png) | ![Biểu mẫu nhận tọa độ từ điểm đã chọn](docs/images/field-report.png) | ![Biểu mẫu kiểm lâm với căn cứ giả lập](docs/images/ranger-review-demo.png) |

*Hai ảnh đầu chụp từ chayrung.vn. Ảnh kiểm lâm dùng dữ liệu thử nghiệm. Các số liệu trong ảnh chỉ phản ánh thời điểm chụp.*

1. **Người dân** chọn **Xác minh** trên một điểm nhiệt. Biểu mẫu điền sẵn tọa độ. Hãy nhập thời gian bạn thực sự quan sát, chọn loại nguồn nhiệt và mô tả điều đã thấy. Có thể đính kèm ảnh nếu an toàn và không để lộ thông tin riêng tư.
2. **Kiểm lâm** nhận ghi nhận qua chuông tại [không gian kiểm lâm](https://chayrung.vn/kiem-lam) hoặc Web Push nếu đã đăng ký. Hàng chờ ưu tiên các cụm mới có ghi nhận hiện trường. Người duyệt kiểm tra các quan sát, tài liệu gốc và phạm vi địa bàn. Duyệt một ghi nhận và xác minh một vụ cháy là hai quyết định riêng.
3. **Người có quyền xác minh** cần một nguồn chính thức, một biên bản kiểm tra hoặc hai nguồn độc lập phù hợp. Hồ sơ lưu lý do và lịch sử, cho phép thu hồi kết luận. [Xem quy trình thí điểm tại Gia Lai](docs/p2-review.md).

<details>
<summary><strong>8 loại nguồn nhiệt và cách xử lý trường hợp chưa rõ</strong></summary>

| Phân loại | Hiển thị khi có kết luận |
| --- | --- |
| 🌲 Cháy rừng | Theo nguồn hoặc xác minh thực địa, tùy căn cứ |
| 🌾 Đốt ruộng, rơm rạ · 🪵 Đốt nương, thực bì · 🗑️ Đốt rác | Nguồn nhiệt khác |
| 🏠 Cháy nhà, công trình · 🏭 Nhiệt công nghiệp · 🔥 Cháy khác | Nguồn nhiệt khác |
| ❔ Chưa xác định | Chờ xác minh |

Ví dụ, nếu đốt rơm rạ làm lửa lan vào rừng, chọn **Cháy rừng** và ghi nguồn phát sinh trong phần ghi chú khi có căn cứ.

</details>

## Khám phá thêm

| [Lớp bản đồ](https://chayrung.vn/) | [Bài viết cộng đồng](https://chayrung.vn/bai-viet) |
| --- | --- |
| [![Chế độ vệ tinh và bảng chọn lớp](docs/images/satellite.png)](https://chayrung.vn/) | [![Chuyên mục giáo dục và bảo vệ rừng](docs/images/articles.png)](https://chayrung.vn/bai-viet) |
| Chuyển giữa đường phố, ảnh vệ tinh và địa hình 3D. Ảnh nền có thể được chụp khác ngày vệ tinh phát hiện điểm nhiệt. | Tìm hiểu phòng cháy và công nghệ bảo vệ rừng. Xem thêm [Bản tin rừng Việt Nam](https://chayrung.vn/ban-tin) để đọc tin tại nguồn. |

## Chạy trên máy

Dùng **Node.js 22.13 trở lên trong nhánh 22** và npm. Tài khoản GitHub cần có quyền đọc kho mã.

```bash
git clone https://github.com/sycu8/wildfire-map.git
cd wildfire-map
npm ci --prefix web
npm run dev --prefix web
```

Mở [bản chạy thử với dữ liệu mẫu](http://localhost:5173/?demo=1) hoặc dùng địa chỉ Vite in ra. Bản demo giao diện chạy độc lập với D1. Trên trang thật, lỗi tải dữ liệu không tự chuyển sang dữ liệu mẫu.

<details>
<summary><strong>Kiểm thử và đóng gói</strong></summary>

```bash
npm test --prefix web
npm run build --prefix web
npm ci --prefix pipeline
npm run typecheck --prefix pipeline
npm test --prefix pipeline
```

Kết quả đóng gói nằm tại `web/dist`. Sau khi đóng gói, chạy `npm run deploy -- --keep-vars` trong `pipeline/` để lưu các tệp của phiên bản vào R2 và kiểm tra mã SHA-256 trước khi Wrangler phát hành. Tập lệnh `build.sh` ở thư mục gốc cũng triển khai lên Cloudflare. Xem [hướng dẫn triển khai](docs/deploy.md) trước khi sử dụng.

</details>

## Mã nguồn và tài liệu

| Thành phần | Vai trò | Tài liệu |
| --- | --- | --- |
| [`web/`](web/) | Giao diện Việt và Anh, TypeScript, Vite, MapLibre GL JS và Three.js | [Hiển thị bản đồ](docs/map-rendering.md) |
| [`pipeline/`](pipeline/) | Cloudflare Workers nhận dữ liệu, phục vụ API, lưu hồ sơ trong D1 và tệp trong R2 | [Luồng dữ liệu](pipeline/README.md) · [API](docs/api.md) |
| [`shared/`](shared/incidents.ts) | Định nghĩa dùng chung cho phân loại và trạng thái hồ sơ | [Hướng dẫn xác minh](docs/p2-review.md) |
| [`pipeline/migrations/`](pipeline/migrations/) | Thay đổi cấu trúc D1 theo phiên bản | [Toàn vẹn dữ liệu](docs/data-integrity.md) · [Vận hành](docs/runbook.md) |

**Nguồn dữ liệu** gồm điểm nhiệt MODIS và VIIRS từ NASA FIRMS, [PCCCR](https://v2.pcccr.vn/), lớp phủ đất ESA WorldCover, thời tiết ECMWF và ERA5, bản đồ OpenFreeMap, OpenMapTiles và © OpenStreetMap contributors. Xem [ghi công và điều khoản từng nguồn](docs/LICENSES.md) trước khi sử dụng lại. Các điều khoản dữ liệu được quản lý riêng với quyền sử dụng mã nguồn.

[Bản phát hành v2026.12.14](https://github.com/sycu8/wildfire-map/releases/tag/v2026.12.14) · [Lịch sử thay đổi](CHANGELOG.md) · [Cách đọc FireTrace](https://chayrung.vn/bai-viet/cach-doc-firetrace)
