# Đối chiếu PCCCR

Lớp dữ liệu lấy từ [cảnh báo](https://v2.pcccr.vn/) và [phiên ảnh](https://v2.pcccr.vn/diem-chay) công khai. Cấp III, IV, V mô tả nguy cơ theo địa bàn. Không dùng làm kết luận về đám cháy. Nhiều phiên ảnh dùng cùng nguồn NASA với FireTrace. Hai hệ thống ghi nhận một điểm không tạo thêm một nguồn xác minh độc lập.

## Phạm vi

- Tại lần kiểm tra ngày 13/12/2026, hệ thống truy vấn được các phiên từ ngày 07/12. Đã truy vấn Excel theo 311 khoảng liên tục tính từ 01/01/2021. Chỉ tuần 07–13/12/2026 có tệp, 310 khoảng trả HTTP 204. Đây là giới hạn dữ liệu thu được, không điền số 0 cho ngày thiếu. Chưa có lớp cảnh báo lịch sử tương ứng. Ngày cảnh báo là ngày lấy bảng hiện hành theo giờ Việt Nam.
- Worker kiểm tra vào phút 05 và 35 mỗi giờ theo lịch bảo trì sẵn có. Vào 01:05 giờ Việt Nam, Worker kiểm tra phiên đến muộn của hôm trước. Chỉ tải vùng thay đổi khi danh sách cảnh báo đổi. Chỉ tải lớp điểm và tệp Excel cho khoảng có phiên ảnh mới hoặc tăng số điểm. Nếu tệp bị lỗi, giữ vị trí xấp xỉ từ bản đồ. Đối chiếu số mã vùng với số liệu trong danh sách. Khi thấy thiếu mã hoặc thiếu điểm trên bản đồ, giữ bản đã lưu trước đó. Lưu trong R2 theo ngày tại pcccr/warnings-YYYY-MM-DD.json và pcccr/passes-YYYY-MM-DD.json.
- Đọc qua GET /api/pcccr/warnings/YYYY-MM-DD và GET /api/pcccr/passes/YYYY-MM-DD. Tọa độ vùng nén thành dãy chênh lệch 1/100000 độ. Dùng unpack trong shared/pcccr.ts. Hình vùng lấy từ lớp bản đồ khái quát hóa ở mức thu phóng 6. Chỉ dùng để tham khảo, nhất là sát ranh giới.
- Số điểm toàn quốc lấy từ tổng hai nhóm phiên của PCCCR, đã kiểm tra với bảng tổng hợp ngày 13/12. Chỉ đưa nhóm trong rừng lên lớp đối chiếu. Mỗi điểm cần xác định được phiên ảnh từ khung bao và vị trí, hoặc tìm thấy đúng một quan sát cùng vệ tinh và thời điểm cách dưới 0,00065 độ. Nếu nhiều tỉnh cùng chứa điểm trong khung bao, dùng mã tỉnh để phân giải. Loại ghép nhiều điểm vào cùng một mã quan sát. Không gán phiên khi còn mơ hồ. Không tự tạo hồ sơ, gửi thông báo hay thay bộ lọc của FireTrace.
- Trong chế độ 24 giờ và 7 ngày, phần bổ sung được tính riêng với điểm gốc. So sánh cảnh báo theo cùng ngày quan sát. Dữ liệu có thể chưa đủ 168 giờ vì phía nguồn giới hạn theo ngày lịch. Dấu tím chỉ thể hiện nguồn PCCCR.

## Kiểm toán đợt đầu

Bảng D1 pcccr_observations lưu mã điểm nguồn, tọa độ, cờ wgs84 và mã liên kết với detections nếu có. Ưu tiên tọa độ từ Excel và yêu cầu khớp trong 0,00002 độ khi có tọa độ gốc. Bảng pcccr_sync_state ghi kết quả lần kiểm tra gần nhất. Không tự tạo bản ghi FIRMS.

Từ thư mục pipeline, chạy thủ công node scripts/pcccr-weeks.mjs 2026-12-13 để thu thập tệp. Thư mục tạm pcccr-weeks chứa nhật ký và các tệp Excel. Kiểm tra ngày có dữ liệu và chuẩn bị bản chụp D1 pc-d1-live.json bao phủ các ngày đó, cùng các tệp passes-YYYY-MM-DD.json. Chạy node --import tsx scripts/pcccr-verify.mjs để kiểm tra tọa độ, tính duy nhất, thử nhập SQL hai lần trên SQLite và xuất CSV. Lệnh không ghi production. Không đưa tác vụ lịch sử vào lịch tự động.

Để tái tạo bản kiểm toán đầu tiên chưa đối chiếu Excel, chạy node --import tsx scripts/pcccr-audit.mjs với bản chụp ngày 07–13/12/2026 trong web/output/forest-audit. Dữ liệu tạm nằm ngoài Git. Tệp pcccr-cross.csv có cả các điểm chưa tách được phiên. Tệp pcccr-summary.json chứa tổng đã đối chiếu theo ngày. Dữ liệu đã công khai theo ngày không gồm các điểm còn mơ hồ.
