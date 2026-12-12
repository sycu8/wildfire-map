# FireTrace P1 — Kế hoạch cộng đồng và kiểm lâm

> Thực hiện tuần tự theo từng task bằng quy trình executing-plans; cập nhật checkbox và bằng chứng nghiệm thu sau mỗi đợt. Đây là kế hoạch phạm vi và triển khai, chưa phải thay đổi sản phẩm. Ưu tiên yêu cầu tiết kiệm token: chỉ viết thiết kế mã chi tiết cho task sắp thực hiện.

**Goal:** Người dân hiểu đúng thông tin cháy; kiểm lâm quản lý vụ việc, xác minh có căn cứ và theo dõi xử lý.

**Architecture:** Giữ frontend TypeScript/Vite, bản đồ hiện có, Worker, D1 và R2. Thêm lớp hồ sơ nghiệp vụ tách khỏi cụm vệ tinh có thể được tính lại; dùng chung hồ sơ cho giao diện công khai và không gian kiểm lâm.

**Tech Stack:** TypeScript, Vite, MapLibre/deck.gl, Cloudflare Workers/D1/R2; dự kiến Cloudflare Access cho cán bộ, Turnstile cho gửi ghi nhận. Không thêm framework giao diện, dịch vụ AI hoặc microservice trong P1.

Ngày lập: 12/12/2026, Asia/Saigon. Căn cứ checkout main 1d370fa.

## 1. Tận dụng và khoảng trống

- Đã có detections, fire_events, event_detections; gom cụm trong pipeline/src/cluster/cluster.ts.
- Đã có news_matches, ground_truth_incidents, API chi tiết, trang /fire/:id, trang tỉnh, giải thích ở web/src/fire-evidence.ts.
- Cụm được tính lại và có thể mất/đổi ID khi regroup/backfill: không gắn nhật ký kiểm lâm trực tiếp vào fire_events.
- verified hiện gắn với nguồn báo chí ở một số đường đọc. Không chuyển cờ này thành “kiểm lâm đã xác minh”.
- Chưa thấy luồng người dùng nghiệp vụ, phân quyền địa bàn, xác minh thủ công, duyệt ghi nhận hoặc đăng ký thông báo trong các tuyến API đã rà.
- P0 còn lỗi FIRMS tại exports và các hạng mục chất lượng dữ liệu. Có thể xây P1 bằng dữ liệu kiểm thử, nhưng chỉ mở thí điểm dữ liệu thật sau khi có bằng chứng phục hồi đường đồng bộ liên quan; tiếp tục theo dõi P0 bảy ngày. Không gọi dữ liệu cũ là cảnh báo đang diễn ra.

## 2. Chốt ý nghĩa trước khi làm giao diện

| Khái niệm | Cách thể hiện |
| --- | --- |
| Điểm nhiệt | Một quan sát vệ tinh; độ tin cậy cảm biến không phải xác suất cháy rừng. |
| Nghi vấn | Hồ sơ đang cần xem xét; ghi rõ lý do mở hồ sơ và các nguồn liên quan. |
| Đã xác minh | Người có quyền xác nhận với căn cứ, thời gian và kết luận cụ thể. |
| Không phải cháy / chưa đủ căn cứ | Hai kết quả xem xét riêng; vẫn giữ lịch sử. |
| Thu hồi xác minh | Hành động có người thực hiện và lý do; trở lại trạng thái cần xem xét, giữ nguyên xác nhận cũ trong nhật ký. |

Trạng thái bằng chứng tách khỏi tiến độ công việc: chưa nhận / đang xử lý / đóng.
Kết luận cháy tách khỏi loại: cháy rừng / cháy khác / chưa rõ loại. Chỉ ghi “cháy rừng đã xác minh” khi cả kết luận và loại đều có căn cứ.
Tin báo phù hợp chỉ là nguồn tham khảo; hệ thống không tự nâng trạng thái lên đã xác minh.
Nguồn thiếu, báo lỗi hoặc đang tải không được hiển thị thành không có cháy.

## 3. Bốn đợt giao hàng

| Đợt | Task | Kết quả dùng được | Tỷ trọng ngân sách công việc dự kiến |
| --- | --- | --- | --- |
| A | P1-01, 02 | Ngôn ngữ rõ ràng, hồ sơ ổn định và trang chia sẻ | 25% |
| B | P1-03, 04, 05 | Kiểm lâm nhận việc, xác minh/thu hồi, tách/gộp có lịch sử | 40% |
| C | P1-06 | Gửi ghi nhận có ảnh và duyệt công khai | 20% |
| D | P1-07, 08 | Theo dõi địa bàn, thông báo có đăng ký, thí điểm hoàn chỉnh | 15% |

Đây là phân bổ phạm vi, không phải ước tính credit/token tính phí. Sau mỗi đợt xem chi phí thực tế rồi quyết định phạm vi tiếp; không cam kết đủ 775 credit khi không đọc được số dư.

## 4. Hợp đồng dữ liệu tối thiểu

Tạo migration cộng thêm theo từng đợt, đánh số sau migration hiện có khi bắt đầu task; không sửa migration đã áp dụng.

- incidents: ID ổn định, địa bàn phụ trách, tọa độ đại diện, khoảng thời gian, evidence_state, fire_kind, work_status, assignee_id, version, thời điểm tạo/cập nhật.
- incident_observations: liên kết incident_id và detection_id; một quan sát chỉ thuộc một hồ sơ hiện hành. Giữ dấu vết thay đổi thành viên trong nhật ký.
- incident_evidence: nguồn vệ tinh/tin báo/ghi nhận/biên bản, tham chiếu gốc, người thêm, thời gian quan sát và thời gian nhận riêng biệt.
- incident_actions: append-only ở tầng ứng dụng, actor_id, action, before/after, reason, evidence_refs, request_id, thời gian máy chủ. Không gọi đây là nhật ký chống sửa ở cấp quản trị cơ sở dữ liệu.
- incident_links: quan hệ merged_into, split_from; URL cũ vẫn mở được lịch sử hoặc đích thay thế.
- memberships: người dùng, đơn vị, vai trò, mã địa bàn. Không suy quyền từ dữ liệu trình duyệt.
- reports + report_media: trạng thái duyệt độc lập với kết luận có cháy, ảnh riêng tư mặc định.
- subscriptions + notification_outbox + deliveries: chỉ thêm khi làm D; khóa chống trùng theo người đăng ký, phiên bản sự kiện và kênh.

Không sao chép toàn bộ dữ liệu vệ tinh. Thí điểm tạo hồ sơ theo nhu cầu từ cụm được chọn hoặc ghi nhận đã duyệt; không tạo hàng trăm nghìn hồ sơ từ lịch sử năm năm.
Cụm hiện có chỉ gợi ý quan sát liên quan. Tái gom cụm không được tự ghi đè tách/gộp do kiểm lâm thực hiện.

Ghi thay đổi trạng thái, nhật ký và outbox trong cùng giao dịch D1 batch. Dùng version dự kiến và request_id duy nhất; xung đột trả 409, gửi lại cùng request không sinh hành động mới. Kiểm thử buộc rollback toàn bộ khi kiểm tra version thất bại; không chỉ kiểm tra trước rồi ghi không có điều kiện.
D1 hỗ trợ batch có tính nguyên tử; không dùng BEGIN/COMMIT thủ công trong batch. [Tài liệu D1](https://developers.cloudflare.com/d1/worker-api/d1-database/)

## 5. Task và tiêu chí nghiệm thu

### P1-01 — Nhãn và hiển thị bằng chứng

**Sửa:** web/src/fire-evidence.ts, web/src/parse.ts, web/src/i18n.ts; các nơi render ký hiệu trong web/src/map/ và web/src/app.ts sau khi tìm đúng call site.
**Thêm:** web/src/incidents/status.ts, web/src/incidents/status.test.ts.

- [x] Chốt một bộ nhãn và kiểu dữ liệu dùng chung giữa popup, danh sách, chú giải và trang hồ sơ.
- [x] Điểm nhiệt dùng hình tròn; nghi vấn thêm dấu hỏi; đã xác minh có dấu tích và chữ. Màu/cỡ thể hiện FRP nếu có phải có chú giải riêng.
- [x] Nhãn nguồn báo chí cũ trở thành “Có tin báo liên quan”; không suy ra xác minh thủ công.
- [x] Kiểm thử: confidence cao + tin báo không tạo nhãn cháy rừng đã xác minh; lỗi tải không tạo kết luận phủ định.
- [ ] Kiểm tra một màn hình desktop/mobile và chốt giao diện; commit phạm vi này.

**Đạt khi:** không cần phân biệt màu người xem vẫn hiểu trạng thái; mọi điểm giữ giải thích, đánh giá, lưu ý, tọa độ.

### P1-02 — Hồ sơ ổn định và cộng đồng tra cứu/chia sẻ

**Thêm:** pipeline/src/incidents/model.ts, store.ts, public-api.ts; pipeline/test/incidents.test.ts; web/src/incidents/page.ts.
**Sửa:** pipeline/src/worker.ts, web/src/main.ts, web/src/province-page.ts; thêm migration nhóm incidents.
Các tên file mới là cấu trúc dự kiến; chỉ đổi khi phát hiện module tương đương trong lúc triển khai.

- [ ] Tạo bảng và fixture nhỏ: một hồ sơ nhiều quan sát, một hồ sơ có tin báo, một ghi nhận chưa có vệ tinh.
- [x] GET /api/incidents với lọc địa bàn/trạng thái/thời gian và cursor, mặc định 50, tối đa 100; GET /api/incidents/:id.
- [x] Trang /vu-viec/:id có tóm tắt, nguồn, thời gian, tọa độ và lịch sử công khai; popup trên bản đồ chỉ hiện tóm tắt + “Xem hồ sơ”.
- [x] Tận dụng tìm địa phương/trang tỉnh và nút sao chép liên kết hoặc chia sẻ của thiết bị. Đếm riêng quan sát và vụ việc.
- [x] Kiểm thử API không trả ghi chú nội bộ/danh tính người gửi; đổi cụm vệ tinh không làm hỏng ID hồ sơ.
- [x] Đánh chỉ mục địa bàn/thời gian/trạng thái; tải danh sách trước, chi tiết sau. Commit.

**Đạt khi:** mở được URL hồ sơ trên điện thoại, chia sẻ cùng URL, không tải cả lịch sử khi chỉ xem một vụ.

### P1-03 — Không gian kiểm lâm và quyền địa bàn

**Thêm:** pipeline/src/ops/auth.ts, permissions.ts, api.ts; pipeline/test/ops-permissions.test.ts; web/src/ops/page.ts.
**Sửa:** pipeline/src/worker.ts, web/src/main.ts; thêm migration memberships và cấu hình Access khi mở thí điểm.

- [x] Dùng /kiem-lam và /api/ops/*; kiểm tra xác thực và quyền ở Worker cho mọi đường đọc/ghi/xuất.
- [x] Ba vai trò: cán bộ (nhận việc, ghi chú), người duyệt (xác minh/thu hồi/tách/gộp/duyệt ghi nhận), quản trị (quản lý thành viên và địa bàn; không mặc nhiên có quyền xác minh).
- [x] Danh sách công việc theo địa bàn, giao/nhận việc và ghi chú có phạm vi nội bộ.
- [x] CSV UTF-8 giới hạn theo bộ lọc/quyền, tối đa 10.000 dòng mỗi lần, chặn nội dung công thức; quá giới hạn yêu cầu thu hẹp thời gian.
- [x] Kiểm thử: giả header danh tính, sai issuer/audience, hết hạn, tài khoản bị thu hồi, cán bộ ngoài địa bàn đều không truy cập được dữ liệu nghiệp vụ.
- [x] Nội dung nghiệp vụ no-store, không vào service-worker cache; chống CSRF cho các thao tác ghi dùng cookie. Commit.

**Đạt khi:** hai người thuộc hai địa bàn không đọc/ghi/xuất chéo; một người chỉ nhận được việc đúng quyền.
Đăng nhập dự kiến dùng Cloudflare Access để giảm mã quản lý mật khẩu. Worker phải xác thực chữ ký JWT, issuer, audience và thời hạn; không chỉ tin header email. Cần kiểm tra cấu hình/gói hiện có lúc triển khai. [Tài liệu Access](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/)

### P1-04 — Xác minh và thu hồi có trách nhiệm

**Thêm:** pipeline/src/incidents/actions.ts; pipeline/test/incident-actions.test.ts; web/src/ops/verification.ts.
**Sửa:** các API nghiệp vụ và trang hồ sơ ở P1-02/03.

- [x] POST /api/ops/incidents/:id/actions nhận loại thao tác, version, request_id, kết luận, lý do và evidence_refs; actor lấy từ phiên xác thực.
- [x] Xác minh yêu cầu căn cứ đã lưu, người duyệt và loại cháy. Thu hồi yêu cầu lý do, không xóa xác nhận cũ.
- [x] API công khai trả lịch sử kết luận đã lược thông tin nhạy cảm, đơn vị chịu trách nhiệm và ngày xác minh; tên đầy đủ cán bộ mặc định chỉ nội bộ.
- [x] Kiểm thử đồng thời hai người cập nhật: một thành công, một 409; gửi lại không trùng nhật ký; thiếu căn cứ bị từ chối; thu hồi đổi đúng nhãn.
- [x] Không cho tự đổi thời gian máy chủ hoặc giả người xác nhận. Commit.

**Đạt khi:** trả lời được ai làm, khi nào, dựa vào đâu và vì sao thay đổi; không có xác nhận mồ côi thiếu nhật ký.

### P1-05 — Tách/gộp có lịch sử

**Thêm:** pipeline/src/incidents/restructure.ts, pipeline/test/incident-restructure.test.ts; web/src/ops/restructure.ts.

- [x] Gộp chọn hồ sơ đích; tách chọn quan sát chuyển sang hồ sơ mới; luôn xem trước số lượng và yêu cầu lý do.
- [x] Chỉ người duyệt có quyền trên tất cả địa bàn liên quan mới thực hiện; thí điểm thao tác tối đa 500 quan sát, quá giới hạn không được ghi một phần.
- [x] Cập nhật thành viên, quan hệ hồ sơ và nhật ký nguyên tử; URL cũ được bảo tồn.
- [x] Hồ sơ hình thành/thay đổi phạm vi sau tách/gộp trở lại cần xem xét; giữ bằng chứng cũ, không tự kế thừa kết luận xác minh.
- [ ] Kiểm thử: không mất/nhân đôi quan sát, không tạo vòng gộp, cron regroup không đảo ngược quyết định người dùng. Commit.

**Đạt khi:** truy được nguồn gốc hồ sơ sau nhiều lần tách/gộp và không biến quan sát chưa xem xét thành đã xác minh.

### P1-06 — Ghi nhận cộng đồng và duyệt ảnh

**Thêm:** pipeline/src/reports/api.ts, media.ts, moderation.ts; pipeline/test/reports.test.ts; web/src/reports/form.ts; migration reports.
**Sửa:** pipeline/src/ops/api.ts, web/src/ops/page.ts, pipeline/src/worker.ts.

- [x] Form chọn vị trí thủ công hoặc định vị, thời gian quan sát, mô tả, tối đa 3 ảnh; cho sửa vị trí trước khi gửi.
- [x] JPEG/PNG/WebP tối đa 5 MB/ảnh, giới hạn kích thước giải mã; kiểm tra nội dung, không tin đuôi file; mã hóa lại ảnh và bỏ EXIF tại máy chủ trước công khai.
- [x] Lưu ảnh gốc vào vùng R2 riêng tư; chỉ phát hành bản đã xử lý sau duyệt. Giữ tên/liên hệ người gửi riêng, không xuất trong API công khai.
- [x] Turnstile xác minh phía server, giới hạn tốc độ/dung lượng, request_id chống gửi trùng; báo trùng gần vị trí/thời gian để người duyệt quyết định.
- [x] Duyệt hoặc từ chối có lý do; có thể gắn vào hồ sơ cũ hoặc tạo hồ sơ mới. Duyệt nội dung không đồng nghĩa xác minh có cháy.
- [ ] Kiểm thử ảnh giả/ảnh quá lớn, người khác đọc ảnh chờ duyệt, gửi lặp, duyệt/thu hồi công khai; commit.

**Đạt khi:** ảnh chưa duyệt không thể truy cập công khai; ảnh được duyệt không lộ EXIF; người gửi biết ghi nhận đang chờ xử lý.
Chọn thư viện/dịch vụ xử lý ảnh khi bắt đầu task, kiểm tra hỗ trợ Workers và chi phí trước khi tích hợp; nếu chưa xử lý ảnh an toàn, giữ upload sau cờ tính năng.
Turnstile cần Siteverify tại server, widget đơn thuần không đủ. [Tài liệu Turnstile](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/)

### P1-07 — Theo dõi địa bàn và thông báo

**Thêm:** pipeline/src/notifications/subscriptions.ts, outbox.ts, dispatch.ts; pipeline/test/notifications.test.ts; web/src/notifications/panel.ts; migration thông báo.
**Sửa:** điểm ghi hành động hồ sơ và trang địa phương.

- [ ] Bản đầu: chọn tỉnh/xã từ danh mục có sẵn; trung tâm thông báo trong ứng dụng, đăng ký trên thiết bị bằng định danh ngẫu nhiên trong cookie an toàn. Không bắt người dân tạo tài khoản để đọc bản đồ.
- [x] Chỉ phát thông báo cho đăng ký còn hiệu lực; mặc định vụ mới đã xác minh, thu hồi xác minh và thay đổi quan trọng. Người dùng chủ động bật nhóm nghi vấn.
- [x] Outbox ghi cùng thay đổi hồ sơ; khóa chống trùng subscription + incident + revision + channel; không thông báo từng quan sát vệ tinh.
- [x] Tôn trọng hủy đăng ký ngay lúc gửi; thử lại có giới hạn và lưu kết quả. Gộp cập nhật thông thường trong 15 phút; thu hồi không bị giấu trong bản tổng hợp.
- [ ] Sau khi chọn một kênh ngoài ứng dụng và nguồn gửi, bổ sung đúng một adapter; xác nhận quyền sở hữu địa chỉ/thiết bị và opt-in trước lần gửi đầu. Mặc định chưa gửi email/Telegram/push.
- [ ] Kiểm thử retry, gửi đồng thời, hủy đăng ký, sự kiện cũ khi backfill, tách/gộp và thu hồi; commit.

**Đạt khi:** một thay đổi không tạo nhiều mục thông báo trong ứng dụng; không gửi lịch sử cũ như cảnh báo mới.
Với kênh bên ngoài, dùng khóa idempotency của nhà cung cấp nếu có; không hứa “exactly once” nếu nhà cung cấp không hỗ trợ. Quyền nhận thông báo nghiệp vụ phải kiểm tra lại theo địa bàn.

### P1-08 — Thí điểm và phát hành

**Sửa:** docs/runbook.md; thêm docs/p1-pilot.md và web/tests/p1.spec.ts (theo cấu hình Playwright hiện hành khi thực hiện).
**Tận dụng:** pipeline/scripts/deploy-direct.ps1, quy trình backup/restore P0.

- [ ] Thí điểm một đơn vị/địa bàn, 2–5 tài khoản thật; dữ liệu minh họa nằm riêng và có nhãn.
- [ ] Kiểm thử xuyên suốt: gửi ghi nhận → duyệt → nhận việc → xác minh → chia sẻ → thu hồi → thông báo.
- [x] Kiểm thử lỗi quyền, rollback giao dịch và upload trên môi trường thử; browser smoke desktop + mobile.
- [x] Tách bundle kiểm lâm/form gửi ảnh khỏi tải bản đồ ban đầu; kiểm tra truy vấn không quét toàn bộ dữ liệu lịch sử.
- [ ] Sao lưu, chạy migration cộng thêm, triển khai bằng Wrangler theo commit; ghi lại phiên bản trước/sau và smoke check.
- [x] Khi lỗi, tắt chức năng ghi mới/rollback Worker tương thích; không xóa bảng hoặc nhật ký để rollback.
- [ ] Chốt đơn vị chịu trách nhiệm duyệt, người quản trị và một kênh thông báo ngoài ứng dụng trước khi bật các chức năng tương ứng.

**Đạt khi:** cán bộ hoàn thành luồng nghiệp vụ thực tế; người dân phân biệt đúng điểm nhiệt và xác minh; P0 không còn chặn dữ liệu của khu vực thí điểm.

## 6. Quy tắc tiết kiệm token và phạm vi

1. Một kế hoạch này là nguồn theo dõi duy nhất. Hết mỗi đợt ghi ngắn: task xong, commit, kiểm thử, việc kế tiếp; không kể lại toàn bộ lịch sử.
2. Làm tuần tự, không mở nhiều agent. Chỉ đọc file liên quan task; không quét lại repo/log dài mỗi lượt.
3. Một bộ mẫu dữ liệu dùng chung cho test trạng thái, quyền, tách/gộp và duyệt; tái sử dụng cấu trúc giao diện đang có.
4. Kiểm thử có mục tiêu sau mỗi task; build và smoke test một lần mỗi đợt. Lặp lại chỉ khi có thay đổi hoặc lỗi mới.
5. Tối đa một lần chốt bố cục mỗi đợt; dùng thành phần hiện có, không đổi toàn bộ thiết kế.
6. Không làm trong P1: AI tự kết luận cháy, nhận dạng ảnh, ảnh vệ tinh trước/sau tự động, ứng dụng native, đồng bộ offline nhiều thiết bị, chat, trình vẽ địa bàn tùy ý, đa kênh đồng thời hoặc tái xử lý toàn bộ lịch sử.
7. Nếu ngân sách hạn chế: hoàn thành A+B trước. C và D là hai đợt độc lập có thể để sau; không cắt quyền truy cập, căn cứ xác minh, nhật ký hoặc tính nguyên tử để tiết kiệm.
8. Không mở rộng P0 trong ngân sách P1 một cách im lặng: lỗi nền tảng phát hiện mới được ghi thành task riêng.

## 7. Lệnh kiểm tra lúc thực hiện

Tại pipeline, Node 22:
- npm run typecheck
- npx vitest run test/incidents.test.ts test/ops-permissions.test.ts test/incident-actions.test.ts test/incident-restructure.test.ts
- Khi đến C/D mới thêm test/reports.test.ts và test/notifications.test.ts.

Tại web, Node 22:
- node --experimental-strip-types --test src/incidents/status.test.ts
- npm run build
- npx playwright test tests/p1.spec.ts sau khi thêm test và đối chiếu cấu hình.

Các file kiểm thử ở trên được tạo tại task tương ứng; không chạy file chưa có. Kết quả mong đợi: kiểm thử liên quan pass, typecheck/build không lỗi, luồng nghiệp vụ không có lỗi console/HTTP bất ngờ.

## 8. Tự rà độ phủ

- Hồ sơ, gom quan sát, tách/gộp, lịch sử: P1-02/05.
- Phân biệt tín hiệu và xác minh có căn cứ: P1-01/04.
- Địa bàn, quyền, nhận việc, ghi chú, xuất dữ liệu: P1-03.
- Xác nhận và thu hồi có trách nhiệm: P1-04.
- Cộng đồng, địa phương, chia sẻ: P1-02.
- Ghi nhận ảnh/vị trí/thời gian, duyệt trước công khai: P1-06.
- Theo dõi, opt-in, chống trùng: P1-07.
- Tương thích hệ thống cũ, thí điểm, vận hành: P1-08.

Ưu tiên khởi động: P1-01 → P1-02 → P1-03 → P1-04 → P1-05. Chưa sửa mã sản phẩm, cấu hình hoặc deploy trong lượt lập kế hoạch này.


## 9. Tiến độ triển khai 12/12/2026

Đã viết mã cho A–D, kiểm tra 35 backend + 34 web, build/typecheck và browser desktop/mobile. Các ô được đánh dấu là hoàn thành ở mã/kiểm thử cục bộ, không phải nghiệm thu vận hành production. Chi tiết bằng chứng, các giới hạn và hướng dẫn: [P1 pilot](../../p1-pilot.md).

Khác biệt có chủ đích: tự nhận việc (chưa giao người khác); theo dõi tỉnh (chưa xã); thông báo trong ứng dụng (chưa kênh ngoài); form/kiểm lâm tách bundle; browser kiểm tra bằng CLI và tài khoản mô phỏng, chưa có chuỗi E2E bằng 2–5 tài khoản thật. Kiểm thử media dùng binding giả; cần nghiệm thu ảnh thực qua Turnstile/Images. Một số tiêu chí kết hợp còn mở dù phần mã chính đã có.

Tài nguyên mở thử đã chuẩn bị: Access giới hạn tài khoản chủ dự án, R2 ảnh riêng tư, Turnstile. Địa bàn 52 (Gia Lai mới), quản trị ban đầu không tự có quyền người duyệt. Không đưa fixture lên production.

P0 độ mới/độ phủ dữ liệu và nghiệm thu cảnh báo thời gian thực còn mở. Phát hành phần mềm P1 để thử nghiệp vụ thủ công không đóng các điều kiện nghiệm thu này. Chưa chốt cơ quan thực tế phụ trách duyệt, nhóm 2–5 người và kênh gửi ngoài ứng dụng.
