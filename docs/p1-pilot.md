# FireTrace P1 — Thí điểm Gia Lai

Phạm vi ngày 12/12/2026: tỉnh Gia Lai mới, mã `52` trong danh mục của dự án (gồm địa bàn Gia Lai và Bình Định trước sắp xếp). Tên đơn vị thử là **Thí điểm FireTrace — Gia Lai**, không đại diện cho một cơ quan nhà nước đã tham gia.

## Sử dụng

- `/vu-viec?province=52`: tra cứu hồ sơ công khai, lọc trạng thái/thời gian, mở và chia sẻ từng hồ sơ.
- `/kiem-lam`: đăng nhập Cloudflare Access, xem địa bàn được cấp quyền, quản lý hồ sơ và thành viên.
- `/ghi-nhan`: gửi tọa độ, thời gian, mô tả và tối đa 3 ảnh; nội dung chờ duyệt mặc định riêng tư.
- `/theo-doi` cho phép chọn tỉnh hoặc xã, phường. Sau khi đăng ký, người dùng có thể bật hoặc tắt Web Push trên trình duyệt.
- `/kiem-lam/duyet` dành cho người có quyền duyệt trong tỉnh. Lọc hàng đợi, xem vị trí, giờ, ảnh, ghi nhận gần đó, kiểm tra riêng tư, nhập lý do và gắn với hồ sơ hiện có hoặc tạo hồ sơ nội bộ.

Điểm nhiệt vệ tinh dùng hình tròn. Hồ sơ có dấu `?` (nghi vấn), `✓` (đã xác minh), `×` (không phải cháy), `…` (chưa đủ căn cứ). Chỉ hiện “cháy rừng đã xác minh” khi người duyệt chọn kết luận cháy và loại rừng, kèm căn cứ đã lưu. Tin báo liên quan không tự tạo kết luận xác minh.

## Quyền và mở thử

Quản trị thí điểm Gia Lai (52) đã được cấp thêm quyền duyệt qua một thao tác có ghi nhật ký. Các quản trị khác cần được cấp riêng quyền này. Người duyệt có thể chuyển việc cho cán bộ hoặc người duyệt đang hoạt động cùng tỉnh. Cán bộ không thể tự lấy việc của người khác.

| Vai trò | Quyền |
| --- | --- |
| Cán bộ | Tạo hồ sơ trong địa bàn, nhận việc, ghi chú, bổ sung căn cứ, đóng công việc |
| Người duyệt | Các quyền cán bộ, kết luận/thu hồi, công khai, tách/gộp, duyệt ghi nhận |
| Quản trị | Xem hồ sơ và quản lý thành viên trong địa bàn; muốn thực hiện nghiệp vụ cần vai trò tương ứng |

Thêm người mới cần cả **chính sách đăng nhập Access** lẫn **thành viên địa bàn trong ứng dụng**. Chính sách Access hiện dùng lại một chính sách email của chủ dự án; không mở rộng chính sách dùng chung nếu chưa rà ảnh hưởng tới các ứng dụng khác. Nên tạo chính sách riêng cho nhóm thí điểm khi bổ sung người. Thu hồi membership có hiệu lực ở yêu cầu tiếp theo dù phiên đăng nhập còn hạn.

API kiểm tra chữ ký JWT, issuer, audience, hạn dùng và quyền D1; không tin header email do trình duyệt tự gửi. Ghi dữ liệu kiểm tra cùng nguồn. Dữ liệu nghiệp vụ, ảnh và API P1 dùng `no-store`.

## Hồ sơ và căn cứ

Hồ sơ có ID riêng, không phụ thuộc ID cụm vệ tinh được tính lại. Tạo theo nhu cầu từ quan sát/cụm được chọn hoặc vị trí nhập tay; không tự tạo hồ sơ cho toàn bộ lịch sử. Một quan sát chỉ thuộc một hồ sơ hiện hành. Tách/gộp giữ liên kết, nhật ký và ID cũ, đồng thời đưa các hồ sơ bị thay đổi phạm vi về nghi vấn.

Mỗi thay đổi kiểm tra phiên bản và mã yêu cầu, ghi nhật ký cùng thay đổi trong một D1 batch. Xung đột trả `409`; gửi lại cùng nội dung và mã yêu cầu không tạo hành động trùng. Nhật ký lưu người thực hiện, đơn vị, lý do và căn cứ; API công khai chỉ trả phần được phép công khai. Đây là nhật ký ở tầng ứng dụng, không phải cơ chế chống sửa bởi quản trị cơ sở dữ liệu.

## Ảnh và ghi nhận

R2 `vn-wildfire-reports` riêng tư, r2.dev tắt. Chỉ nhận JPEG/PNG/WebP, tối đa 5 MB/ảnh, 32 triệu pixel và 16.000 pixel mỗi chiều. Images binding mã hóa lại tối đa 1.600 × 1.600; máy chủ loại bỏ APP/COM trong JPEG, bao gồm EXIF. Người duyệt vẫn phải kiểm tra mặt người, biển số và thông tin riêng tư trong nội dung ảnh.

Ảnh công khai phải đồng thời thuộc ghi nhận được duyệt và hồ sơ công khai. Thu hồi ghi nhận chặn truy cập ảnh; nếu hồ sơ liên quan đã xác minh thì đưa về nghi vấn để đánh giá lại. Duyệt nội dung không xác minh có cháy.

Turnstile kiểm tra tại máy chủ, đúng hostname/action. Giới hạn thử: 5 lần gửi/IP/giờ, 100 ghi nhận/ngày, 150/tháng, tối đa 3 ảnh/ghi nhận; lần thử lỗi có thể tiêu thụ hạn mức. Không tự mở gói trả phí. Mã tra cứu trạng thái lưu trên trình duyệt của người gửi; mục “Ghi nhận của tôi” dùng mã này để xem trạng thái sau khi mở lại trang.

Mỗi giờ kiểm tra tối đa 45 đối tượng trong kho ghi nhận theo con trỏ. Chỉ xóa tệp đúng mẫu đường dẫn, đã quá 48 giờ và không còn liên kết trong report_media. Giữ cả ảnh gốc lẫn ảnh đã xử lý của các ghi nhận còn liên kết. Dọn mã chống phát lại quá 24 giờ, hạn mức đã hết hạn và tối đa 100 phiên theo dõi đã hết hạn mỗi lượt.

## Giới hạn bản đầu

- Mỗi trình duyệt theo dõi một phạm vi mỗi tỉnh trong 90 ngày. Chọn lại sẽ thay phạm vi cũ. Danh sách được tạo bằng `node --import tsx scripts/build-follow-areas.mjs` từ đa giác OSM. Gần biên và hải đảo có thể thiếu đơn vị. Điểm không khớp xã chỉ hiển thị ở cấp tỉnh.
- Danh sách mặc định 50/tối đa 100 hồ sơ mỗi trang; bản đồ tối đa 100 hồ sơ theo bộ lọc. Chi tiết hiện 100 quan sát mới nhất và báo khi còn thêm; tách/gộp tối đa 500 quan sát. Xuất CSV tối đa 10.000 hồ sơ/lần.
- Chưa có giao việc cho người khác; cán bộ tự nhận việc. Danh sách gợi ý giới hạn 50 quan sát và 20 cụm gần nhất.
- Gộp cập nhật thường 15 phút, thu hồi được xếp ngay. Web Push dùng cặp khóa VAPID và chỉ gửi sau khi có đồng ý riêng. Mỗi 5 phút lấy tối đa 20 lượt gửi trong 24 giờ gần nhất, tối đa ba lần thử. Xóa đăng ký thiết bị nếu dịch vụ trả 404 hoặc 410. Chống trùng theo đăng ký và phiên bản sự kiện, trình duyệt nhóm thông báo theo vụ việc. Mất kết nối sau khi nhà cung cấp nhận tin có thể dẫn đến gửi lại.
- P0 về độ mới FIRMS, thời tiết và độ phủ lịch sử vẫn cần nghiệm thu riêng. Các trang P1 hiển thị tình trạng nguồn. Triển khai phần mềm phục vụ thử nghiệp vụ thủ công; **chưa nghiệm thu hệ thống cảnh báo cháy thời gian thực**.

## Kiểm tra đã thực hiện

- 35 kiểm thử backend: quyền/JWT thật bằng khóa thử, phiên bản/xung đột và rollback SQL, idempotency, tách/gộp, riêng tư/duyệt ảnh, thu hồi, đăng ký và chống trùng; kiểm tra hồi quy API/job liên quan.
- 34 kiểm thử web liên quan: nhãn trạng thái, giải thích điểm nhiệt, đọc dữ liệu và trang nguồn tin.
- TypeScript/build, ba migration `0016`–`0018` trên D1 cục bộ tách biệt.
- Trình duyệt desktop và 390 × 844: tra cứu/mở hồ sơ, màn hình thao tác thu hồi với API danh tính mô phỏng; không tràn ngang hoặc lỗi JavaScript. Dữ liệu mẫu có nhãn **DỮ LIỆU THỬ**, chỉ ở máy cục bộ.

Chưa nghiệm thu: đăng nhập bằng người dùng thật, ảnh thực đi qua Turnstile/Images trên production, toàn bộ chuỗi gửi → duyệt → nhận việc → xác minh → chia sẻ → thu hồi → thông báo với 2–5 cán bộ. Không dùng kết quả browser mô phỏng thay cho các bước này. Không tạo hồ sơ cháy giả trên production để kiểm tra.

## Phát hành và quay lại bản trước

Sao lưu D1 trước migration. Chỉ áp dụng `0016`–`0018` sau khi mã lên `main`; khởi tạo tài khoản quản trị và nhật ký cấp quyền, không nạp fixture. Triển khai bằng `pipeline/scripts/deploy-direct.ps1 -ExpectedCommit <SHA> -UseOAuth`. Script kiểm tra mã đã commit, types, build và đóng gói trước khi deploy.

Phiên bản Worker trước phát hành P1 (đã có secret Turnstile): `f790e0c7-c272-4096-a5a7-02f8a339ae5d`. Backup D1 được giữ ngoài repository. Ghi phiên bản mới và kết quả kiểm tra live vào biên bản phát hành.

Khi có lỗi gửi ghi nhận, đặt `REPORTS_ENABLED=false` và triển khai để dừng ghi nhận mới; ảnh đã công khai vẫn tuân theo trạng thái duyệt. Khi cần dừng toàn bộ P1, đặt `P1_ENABLED=false` và triển khai. Có thể rollback Worker về phiên bản tương thích đã ghi; kiểm tra hạn chế rollback tài nguyên/binding trước khi thực hiện. **Giữ nguyên bảng, ảnh và nhật ký**, không chạy migration ngược hoặc xóa dữ liệu. Sau rollback kiểm tra trang chủ, `/health`, `/api/meta` và quyền truy cập.

Nghiệm thu tiếp theo: quản trị đăng nhập, chọn người phụ trách và 2–5 tài khoản thật, kiểm tra chuỗi nghiệp vụ bằng một ghi nhận thử có kiểm soát; đồng thời đóng các mục P0 trước vận hành cảnh báo.

### Lời mời và cảnh báo địa bàn

Tại /kiem-lam/dia-ban, quản trị chọn tỉnh đã được phân quyền và tạo liên kết cho email đã được phép đăng nhập qua Access. Người nhận đăng nhập đúng email và bấm nhận trong 72 giờ. Mỗi lời mời cấp một vai trò officer tại một tỉnh. Có thể mời thêm tỉnh khác. Hủy liên kết ở màn hình mời, thu hồi quyền đã nhận ở Quản lý thành viên.

Web Push cho ghi nhận dùng chuông có sẵn, vụ việc công khai dùng /theo-doi. Email và Telegram là tùy chọn theo từng tỉnh. Cấu hình theo hướng dẫn bên dưới. Không đưa các giá trị vào repo. Liên kết Telegram chỉ dùng một lần trong 10 phút, không chia sẻ. Cron 5 phút lấy ghi nhận chờ duyệt và sự kiện công khai trong 24 giờ từ khi bật, thử tối đa 3 lần. Kiểm tra ranger_delivery theo done và attempts. Không ghi thông tin người báo vào thông báo.

Trang /intelligence tổng hợp 14 ngày trọn vẹn theo giờ Việt Nam, làm mới lúc 01 giờ. AI chỉ chọn mã tỉnh tăng đáng chú ý từ số đếm đã lọc. Khi mô hình không phản hồi, bảng số liệu vẫn hoạt động.

### Quản trị toàn quốc và kiểm tra hiện trường (19/12/2026)

Super Admin là tài khoản có quyền admin tại cả 34 tỉnh, thành. Mọi kiểm tra vẫn dựa trên từng tỉnh. Việc cấp quyền này không tự cấp quyền kết luận hoặc đăng ảnh. Kiểm tra danh sách email đăng nhập Access riêng trước khi mời.

Worker ưu tiên RANGER_MAIL của Cloudflare Email Service với người gửi kiemlam@alerts.chayrung.vn. Resend chỉ áp dụng cho môi trường chưa gắn binding này. Với bot Telegram riêng, chỉ cần cấu hình secret RANGER_BOT_TOKEN. Khi thiếu RANGER_BOT_NAME, Worker lấy tên qua getMe. Chỉ bật sau khi kiểm tra đúng bot và tắt webhook của bot đó.

Trong hồ sơ đang mở, cán bộ hoặc người duyệt phụ trách chọn Lấy GPS hiện tại, chọn ảnh JPEG, PNG hoặc WebP tối đa 5 MB, ghi kết quả và chọn Đang xử lý hoặc Đã xử lý. Tọa độ do thiết bị cung cấp phải thuộc tỉnh của hồ sơ và được lấy trong vòng 10 phút. Tọa độ này không chứng minh người gửi có mặt tại điểm cháy. Dữ liệu kiểm tra lưu nội bộ, ảnh đã bỏ metadata nằm trong R2. Không đưa nội dung nhận diện cá nhân vào ảnh. Kết luận cháy và công khai vẫn theo quy trình duyệt riêng.

### Báo cáo tuần theo yêu cầu

Vào /kiem-lam, chọn địa bàn, mở “Xuất PDF theo tuần”, chọn ngày cuối kỳ và nhấn “Tải PDF”. Cần quyền officer hoặc admin đang hoạt động tại đúng tỉnh. Vai trò reviewer riêng lẻ không cấp quyền tải. Worker kiểm tra lại quyền mỗi lần tải và trả PDF trực tiếp, không lập lịch, không lưu tệp hoặc gửi email.

Báo cáo so sánh 7 ngày trọn vẹn kết thúc vào ngày đã chọn với 7 ngày liền trước, theo giờ Việt Nam. Dự báo dùng ba mốc trưa tiếp theo tại thời điểm xuất cho ô gần tâm các lượt ghi nhận tại địa phương có nhiều lượt nhất. Thiếu mốc thì không suy diễn FWI. Bảng địa bàn tiếp tục trên trang phụ khi vượt 9 dòng. Không đưa thông tin người báo, GPS kiểm lâm hoặc ảnh nội bộ vào PDF.
