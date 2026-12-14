# Lịch sử thay đổi

## [v2026.12.14](https://github.com/sycu8/wildfire-map/releases/tag/v2026.12.14) · Điểm nhiệt quanh bạn và hồ sơ cháy rừng công khai

Phát hành ngày 14/12/2026 · [So sánh với v2026.12.13](https://github.com/sycu8/wildfire-map/compare/v2026.12.13...v2026.12.14) · [Nhật ký triển khai](https://github.com/sycu8/wildfire-map/actions/runs/49317454344) · [Mã nguồn `9219fdf`](https://github.com/sycu8/wildfire-map/tree/9219fdff641e610539f3011b72021f43fffb8a9c)

### Bản đồ và ghi nhận cộng đồng

- **Quanh tôi** đưa bản đồ về vị trí GPS và hiển thị các điểm nhiệt trong vòng 5 km trong 24 giờ qua. Khoảng cách hiển thị trong danh sách và từng điểm.
- Khi nhiều điểm chồng lên nhau, chạm vào cụm để chọn từng quan sát, xếp từ gần đến xa khi có GPS. Trên điện thoại, bảng thông tin tỉnh không còn che chi tiết điểm nhiệt.
- Bản đồ, thống kê và lời mời xác minh cùng đối chiếu PCCCR với FIRMS để tránh đếm trùng. Người dùng có thể gửi ghi nhận cho cả điểm PCCCR chưa ghép được mã FIRMS. Hệ thống xét sai số GPS và hạn chế mời lại trên cùng thiết bị.
- Bổ sung ảnh và câu chuyện dự án tại [Giới thiệu](https://chayrung.vn/about).

### Hồ sơ theo nguồn, ảnh trước và sau vụ việc, API mở

- Phân biệt hồ sơ duyệt theo nguồn với hồ sơ có biên bản thực địa trên [bản đồ](https://chayrung.vn/?view=sources), trang tra cứu và thống kê. [Số liệu công khai ngày 13/12](docs/data/2026-12-13.json).
- Hàng chờ của kiểm lâm ưu tiên các cụm có ghi nhận hiện trường theo địa bàn. Quản trị viên xem số lượt sử dụng tổng hợp theo ngày.
- Đối chiếu Sentinel-2 và Landsat 8/9. [Công cụ tạo ảnh](pipeline/scripts/case-imagery.py) chạy theo đợt. Ảnh có độ phủ thấp chỉ dùng để tham khảo.
- Mở [API JSON và GeoJSON](docs/api.md#open-incident-data-v1) cho hồ sơ công khai đã duyệt, giới hạn theo lượt truy cập và làm tròn tọa độ.

### Giao diện, PCCCR và đối chiếu tin báo chí

- Bản đồ mặc định chiếm toàn bộ chiều ngang trên điện thoại và máy tính bảng. Mở bộ lọc, tìm tỉnh thành và tra cứu thời gian khi cần.
- Cập nhật thông điệp **Theo dõi điểm nhiệt, cùng giữ rừng.**, nội dung tìm kiếm song ngữ và [ảnh chia sẻ](web/public/og/home.png).
- Đồng bộ [PCCCR](docs/pcccr.md) mỗi 30 phút. Đối chiếu phiên ảnh vệ tinh và hiển thị cấp cảnh báo III–V theo địa bàn. Những khoảng lịch sử thiếu dữ liệu vẫn được ghi nhận là chưa có dữ liệu.
- Bổ sung [hàng chờ đối chiếu báo chí](docs/press-review.md) cho kiểm lâm. Việc ghép tin và điểm vệ tinh không tự xác minh một vụ cháy.

### Triển khai và nâng cấp

- Giữ bản đồ 2D khi lớp chi tiết tải lỗi. [Quy trình phát hành](docs/deploy.md) lưu tài nguyên theo phiên bản trong R2 để các tab đang mở vẫn tải được tệp cũ. Wrangler chỉ triển khai sau khi kiểm tra kiểu tệp và mã SHA-256. Tệp bị thiếu trả về HTTP 404 với `no-store`.
- Khi nâng cấp từ v2026.12.13, áp dụng lần lượt các migration D1 [0028](pipeline/migrations/0028_press_review.sql), [0029](pipeline/migrations/0029_pcccr.sql), [0030](pipeline/migrations/0030_review_insights.sql), [0031](pipeline/migrations/0031_press_followups.sql) và [0032](pipeline/migrations/0032_pcccr_reports.sql). Kiểm tra giới hạn truy cập `DATA_LIMIT` và quyền ghi R2.
- [111 kiểm thử trình duyệt](https://github.com/sycu8/wildfire-map/actions/runs/49317454167) đã qua trên `main`. Quy trình phát hành đã xác thực 37 tệp.

## [v2026.12.13](https://github.com/sycu8/wildfire-map/releases/tag/v2026.12.13) · FireTrace P2 · Xác minh điểm nhiệt

[Mở bản đồ](https://chayrung.vn/) · [Gửi ghi nhận](https://chayrung.vn/ghi-nhan) · [Tra cứu vụ việc](https://chayrung.vn/vu-viec)

### Cộng đồng

- Chọn **Xác minh** trên một điểm nhiệt để gửi thông tin kèm tọa độ có sẵn. Biểu mẫu hỗ trợ tám lựa chọn phân loại, mô tả hiện trường và ảnh.
- Tra cứu kết luận theo loại nguồn nhiệt. Các quan sát đã gắn với hồ sơ công khai rời danh sách nghi vấn tự động.
- Xem đồng thời nghi vấn và cháy rừng đã xác minh ở các mốc dài 1, 3 và 5 năm.

### Kiểm lâm

- Đối chiếu cụm quan sát với tin liên quan và tài liệu gốc. Lưu riêng gợi ý của hệ thống và kết luận của người duyệt. Có thể thu hồi quyết định.
- Xem ghi nhận cần duyệt qua chuông theo địa bàn và đăng ký Web Push cho từng thiết bị. Quản trị viên xem tổng hợp toàn quốc. Quyền duyệt nội dung phụ thuộc phân công tại tỉnh.

### Đối chiếu triển khai

| Thành phần | Phiên bản |
| --- | --- |
| Mã ứng dụng | [`28aee77`](https://github.com/sycu8/wildfire-map/commit/28aee774028415f863fec42369673fad7b09c384) |
| Cloudflare Worker | `vn-wildfire` · `df3da7a4-483a-47d8-b976-7e813e051e3b` |
| D1 | `0025_observation_review` → `0026_report_observation` → `0027_review_notifications` |
| Kiểm thử tại máy | 455 kiểm thử phía Worker và 128 kiểm thử giao diện, hai phần đều qua kiểm tra kiểu TypeScript |

Khi dựng môi trường riêng, áp dụng các migration theo thứ tự và kiểm tra quyền truy cập trước khi bật tính năng kiểm lâm. [Quy trình xác minh](https://github.com/sycu8/wildfire-map/blob/v2026.12.13/docs/p2-review.md) · [Tài liệu API](https://github.com/sycu8/wildfire-map/blob/v2026.12.13/docs/api.md)
