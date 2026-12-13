# Đối chiếu tin cháy rừng

Mở **Kiểm lâm → Tin cháy rừng chờ đối chiếu**. Quản trị có thể xem các tin từ báo công khai trên toàn quốc. Cán bộ chọn tỉnh được phân công để xử lý. Mỗi hàng là một đầu mối theo địa danh, có thể gồm nhiều tin cập nhật. Không dùng số hàng làm số vụ cháy.

1. Đọc nguồn gốc, ngày xảy ra và địa giới lúc xảy ra cháy. Kiểm tra các bản tin đăng lại, địa danh trùng tên và đám cháy lan qua ranh giới tỉnh.
2. So sánh thời gian và vị trí gợi ý. Điểm gần khu xây dựng bị giảm ưu tiên khi ghép, vẫn xem được trong hàng chờ. Bộ lọc điểm vệ tinh công khai vẫn áp dụng cho dữ liệu thô. Hồ sơ được công khai riêng sau khi người duyệt xử lý.
3. Nếu chưa ghép được vệ tinh, cần có vị trí và thời gian đã kiểm tra để mở hồ sơ. Không điền tâm xã, tỉnh hay giờ đăng báo thay vị trí hoặc thời gian xảy ra cháy. Nếu nguồn chỉ công bố số liệu tổng hợp, không lập hồ sơ các vụ giả định.
4. Mở hồ sơ nội bộ, kiểm tra tính độc lập của từng nguồn và làm theo [quy trình xác minh](p2-review.md). Tài liệu nhập từ báo được lưu riêng tư. Chỉ người duyệt tại địa bàn có thể loại tin trùng, có lưu lý do.

## Chạy lại đợt lịch sử

Từ thư mục `pipeline` trên Windows với Node 22.13 trở lên, chạy `./scripts/forest-snapshot.ps1` để đọc D1 rồi `node --import tsx scripts/forest-crawl.mjs` để tải danh mục và bài theo giới hạn từng nguồn. Thư mục `web/output/forest-audit` là vùng làm việc riêng, không đưa vào Git. Xem các lỗi, năm bị thiếu và các nguồn ngoài phạm vi danh mục trước khi nhập.

Chạy `node --import tsx scripts/forest-reconcile.mjs`. Kiểm tra tổng theo giờ Việt Nam, so sánh `review.json` với nguồn gốc và kiểm tra các trường hợp giáp ranh. Tệp `data/ground-truth/press-reviewed.json` chứa liên kết và địa danh đọc thủ công. Đây là đầu mối chờ duyệt. Chạy lại sau khi hiệu chỉnh. Chương trình thử nhập hai lần trên SQLite, kiểm tra khóa ngoại và số lượng từng năm. Chỉ sau khi rà soát mới nhập `press.sql` qua Wrangler. Các lệnh chỉ bổ sung đầu mối và liên kết còn thiếu. Không ghi đè quyết định đã có.

Thống kê công bố ngày 17/04/2025 của [Cục Lâm nghiệp và Kiểm lâm](https://vnforest.gov.vn/2025/04/17/phong-chay-rung-can-su-canh-giac-cua-tung-nguoi-dan/) là mốc tham chiếu cố định. API `/api/incidents/statistics` tính hồ sơ đã xác minh theo ngày bắt đầu, loại hồ sơ bị thu hồi, hồ sơ đã gộp và hồ sơ riêng tư. Trang /vu-viec hiển thị riêng hai loại số liệu.
