# Lịch sử thay đổi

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
