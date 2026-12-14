# Lịch sử thay đổi

## 14/12/2026 · Điểm nhiệt quanh bạn và cập nhật bản đồ

- **Quanh tôi** đưa bản đồ về vị trí GPS và hiển thị các điểm nhiệt trong vòng 5 km trong 24 giờ qua. Khoảng cách hiển thị trong danh sách và từng điểm.
- Chọn từng lượt quan sát khi nhiều điểm chồng lên nhau. Đối chiếu FIRMS với PCCCR trước khi đếm, kể cả khi gửi ghi nhận cho điểm PCCCR chưa có mã FIRMS. Bổ sung [D1 0032](pipeline/migrations/0032_pcccr_reports.sql).
- Bổ sung ảnh và câu chuyện dự án tại [Giới thiệu](https://chayrung.vn/about).
- Giữ bản đồ 2D khi lớp chi tiết tải lỗi. [Quy trình phát hành](docs/deploy.md) lưu tệp theo phiên bản trong R2, kiểm tra nội dung trước khi triển khai và tiếp tục phục vụ các tab đang mở.

## 13/12/2026 · Hồ sơ theo nguồn, ảnh trước và sau vụ việc, API mở

- Phân biệt hồ sơ duyệt theo nguồn với hồ sơ có biên bản thực địa trên [bản đồ](https://chayrung.vn/?view=sources), trang tra cứu và thống kê. [Số liệu công khai ngày 13/12](docs/data/2026-12-13.json).
- Gom các điểm nhiệt khi thu nhỏ bản đồ, tính khoảng cách quanh người dùng trên thiết bị và ưu tiên các cụm cần kiểm tra theo địa bàn. Quản trị viên xem số lượt sử dụng tổng hợp theo ngày.
- Đối chiếu Sentinel-2 và Landsat 8/9. [Công cụ tạo ảnh](pipeline/scripts/case-imagery.py) chạy theo đợt. Ảnh có độ phủ thấp chỉ dùng để tham khảo.
- Mở [API JSON và GeoJSON](docs/api.md#open-incident-data-v1) cho hồ sơ công khai đã duyệt, giới hạn theo lượt truy cập và làm tròn tọa độ.
- Bổ sung D1 [0030](pipeline/migrations/0030_review_insights.sql) và [0031](pipeline/migrations/0031_press_followups.sql) cùng cấu hình giới hạn truy cập `DATA_LIMIT`.

## 13/12/2026 · Bản đồ trên điện thoại, PCCCR và đối chiếu tin báo chí

- Bản đồ mặc định chiếm toàn bộ chiều ngang trên điện thoại và máy tính bảng. Mở bộ lọc, tìm tỉnh thành và tra cứu thời gian khi cần.
- Cập nhật thông điệp **Theo dõi điểm nhiệt, cùng giữ rừng.**, nội dung tìm kiếm song ngữ và [ảnh chia sẻ](web/public/og/home.png).
- Đồng bộ [PCCCR](docs/pcccr.md) mỗi 30 phút. Đối chiếu phiên ảnh vệ tinh và hiển thị cấp cảnh báo III–V theo địa bàn. Những khoảng lịch sử thiếu dữ liệu vẫn được ghi nhận là chưa có dữ liệu.
- Bổ sung [hàng chờ đối chiếu báo chí](docs/press-review.md) cho kiểm lâm. Việc ghép tin và điểm vệ tinh không tự xác minh một vụ cháy.
- Bổ sung hai thay đổi cấu trúc D1 [0028](pipeline/migrations/0028_press_review.sql) và [0029](pipeline/migrations/0029_pcccr.sql).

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
