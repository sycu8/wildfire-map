# Xác minh điểm nhiệt

1. Mở /kiem-lam và chọn địa bàn. Chọn một cụm ưu tiên hoặc theo liên kết kiểm lâm ở cuối chi tiết điểm trên bản đồ. Khi điểm đã có hồ sơ, liên kết mở hồ sơ đó.
2. Kiểm tra thời gian, tọa độ từng quan sát và bỏ chọn điểm không liên quan. Mở hồ sơ nội bộ. Các bài báo khớp được lưu riêng tư, chưa có kết luận.
3. Trong “Thêm căn cứ”, nhập đường dẫn HTTPS đến tài liệu cụ thể. Chỉ chọn “Biên bản kiểm tra thực địa” cho biên bản kiểm tra của cán bộ. Thông báo cơ quan chức năng dùng tên miền .gov.vn. Ghi nhận của người dân đi qua /kiem-lam/duyet.
4. Người duyệt có quyền tại tỉnh đọc bản gốc, đối chiếu địa điểm, thời gian và loại cháy. Một thông báo chính thức hoặc một biên bản là đủ. Với nguồn khác cần hai nguồn độc lập. Hai bài đăng lại một thông cáo là một nguồn ngay cả khi khác tên miền. Phần mềm kiểm tra liên kết và loại trùng cơ bản. Người duyệt chịu trách nhiệm về nội dung và nguồn gốc.
5. Chọn loại, đánh dấu căn cứ, ghi lý do và xác minh. Nếu lửa lan từ ruộng sang rừng thì chọn cháy rừng và ghi nguồn phát sinh khi có căn cứ. Nếu còn thiếu thông tin thì chọn “Chưa đủ căn cứ”.
6. Kiểm tra thông tin riêng tư trước khi công khai hồ sơ qua “Cập nhật và công khai hồ sơ”. Thay đổi kết luận của hồ sơ đang công khai có hiệu lực ngay. Muốn sửa kết luận đã xác minh, thu hồi trước rồi xem xét lại.

## Chuông kiểm lâm

<img src="images/notifications-demo.png" width="295" alt="Ví dụ chuông có một ghi nhận tại Gia Lai trên tài khoản thử nghiệm">

*Ảnh minh họa dùng tài khoản và dữ liệu thử nghiệm.*

Sau khi đăng nhập tại /kiem-lam, chọn biểu tượng chuông và “Bật thông báo trình duyệt” trên từng thiết bị muốn nhận Web Push. Có thể tắt riêng kênh này mà vẫn giữ đăng ký công khai ở /theo-doi.

Chuông đếm các ghi nhận gửi từ điểm nhiệt còn chờ duyệt. Quản trị viên thấy số lượng theo tỉnh trên toàn quốc. Cán bộ và người duyệt thấy số lượng tại tỉnh mình phụ trách. Quyền mở nội dung, xem ảnh và duyệt vẫn yêu cầu vai trò người duyệt tại tỉnh đó. Không đưa tọa độ, nội dung hoặc ảnh lên màn hình khóa.

Mở chuông để vào hàng chờ theo tỉnh. Người có quyền duyệt bấm thông báo trình duyệt sẽ đến ghi nhận cụ thể. Chuông cập nhật khi mở, khi xử lý, khi nhận Push và mỗi 30 giây trong khi trang hiển thị. Nếu không cho phép Web Push, chuông vẫn hoạt động.

## Hàng chờ

Danh sách lấy tin đã liên kết với sự kiện cùng tỉnh và có điểm khớp từ 0,75. Thời gian đăng được giới hạn từ một ngày trước đến ba ngày sau sự kiện. Tin chỉ là gợi ý. Danh sách cũng lấy 30 cụm gần nhất và tối đa 10 cụm lịch sử từ 100 tín hiệu nghi vấn đã hơn một năm. Danh sách tạo theo yêu cầu. Việc mở trang không tạo hồ sơ hoặc phát thông báo.

## Rà soát sau khi nhập dữ liệu lịch sử

Sau khi cập nhật lớp phủ đất, chạy từ pipeline với Node 22.13 trở lên. Dùng tsx scripts/recheck-history.ts --query YYYY để xuất câu truy vấn đọc cho mỗi năm. Dùng Wrangler D1 execute với --json để lưu kết quả UTF-8 thành audit-YYYY.json trong thư mục riêng, đủ các năm liên tiếp để xử lý cụm qua giao thừa. Chạy `tsx scripts/recheck-history.ts <thư-mục>` để tạo repair.sql và restore.sql trên máy. Script tự kiểm tra áp dụng hai lần và hoàn tác bằng SQLite trong bộ nhớ.

Chỉ bổ sung nhãn cho điểm đại diện heat còn công khai vượt qua bước phân loại lại. Bỏ qua điểm liên kết hồ sơ. So sánh tổng theo năm, kiểm tra mã điểm trước và sau khi áp dụng bằng Wrangler. Giữ lại bản sao đầu vào và tệp khôi phục đúng đợt. Không dùng tệp khôi phục cũ sau khi đã phân loại lại các điểm cùng mã.
