# Kiểm thử web trước refactor

Bộ test chạy ứng dụng Next.js/Express thật với MySQL và MinIO tạm, dữ liệu giả và Chromium desktop. API không bị mock; chỉ thay `config.js` để trình duyệt trỏ đến môi trường test.

## Chạy lại

Yêu cầu Node.js, Docker Desktop đang chạy và các image `mysql:8.0`, `minio/minio:latest` có sẵn.

```powershell
npm ci --prefix backend
npm ci --prefix frontend
cd frontend
npx playwright install chromium
cd ..
npm run test:e2e:web
```

Runner mặc định build production và kiểm tra TypeScript trước khi chạy test. Dùng `npm run test:e2e:web -- --dev` để chạy dev khi chẩn đoán; kết quả dev không thay thế kiểm chứng production. Các tham số Playwright như `--grep ACL-08` được chuyển tiếp.

- Cổng localhost riêng: MySQL `33260`, MinIO `33261`, API `33262`, web `33263`. Runner dừng nếu cổng bận.
- Container có tên và nhãn theo từng lượt chạy; chỉ container đúng nhãn được dọn dẹp. Không dùng database ứng dụng hay volume có sẵn.
- Schema nền chứa DDL của 58 bảng; `fixtures/learning.sql` bổ sung cột bài học và bảng liên kết chủ đề phục vụ luồng học. Hash của từng phần schema được ghi trong báo cáo. Curriculum M1–M4, AI, email và Supabase chưa nằm trong phạm vi này.
- AI worker được tắt bằng `CURRICULUM_AI_WORKER_ENABLED=false`; sau khi hợp nhất với main, worker chỉ bật khi biến này là `true`, theo quy tắc khởi động hiện tại của main.
- Mỗi lượt chạy tạo mật khẩu/token ngẫu nhiên. Fixture và log riêng nằm trong `.local-backups/web-e2e/<runId>/`; trace/report thô nằm trong `frontend/test-results/web/<runId>/`. Các thư mục này bị Git bỏ qua vì có thể chứa thông tin phiên test.

Lưu báo cáo đã loại thông tin xác thực:

```powershell
node scripts/e2e/summarize.cjs <runId>
```

Kết quả JSON được lưu vào `docs/e2e/runs/`. Mỗi báo cáo có hash mã nguồn/schema và trạng thái dọn container. Mã commit không đủ để định danh bản chạy vì thay đổi hiện chưa commit.

## Phạm vi

- UI: đăng nhập ba vai trò, sai mật khẩu, đăng xuất và thu hồi token, đăng ký, quên mật khẩu, danh sách lớp theo vai trò, tạo lớp, sửa lớp và thông báo lỗi khi bị từ chối.
- API bổ trợ: không đăng nhập, tài khoản bị xóa/inactive, chống nâng quyền qua đăng ký/hồ sơ, quyền lớp theo phân công và cây đơn vị, giả mạo mã đơn vị, đổi người phụ trách, dữ liệu danh sách học sinh.
- Test dữ liệu lớp đối chiếu DB để phát hiện nhầm `class_teacher_id` với `user_id`.
- UI học tập: giáo viên tạo bài, học sinh đọc nội dung sau reload, học chủ đề và lưu tiến độ; chặn URL ngoài quyền; gỡ chủ đề rồi kiểm tra quyền sau reload.
- API học tập: quyền đọc lớp/chủ đề/bài học và tổng số kết quả, thành viên đã rời lớp, nội dung riêng tư/chia sẻ, chuyển bài sang lớp khác, gán chủ đề và sắp xếp bài không ghi dở dang, gỡ liên kết lớp kiểu cũ, quyền từ vựng, tiến độ và kết quả quiz/game theo người đăng nhập.

Các test đang đỏ vẫn chạy và làm lệnh trả exit code 1; không chuyển sang skip hoặc expected-failure để che lỗi. Xem [báo cáo sửa lỗi](SECURITY_REGRESSION_REPORT.md) để phân biệt lỗi còn mở với lỗi môi trường.

Đợt học tập bổ sung 29 ca (26 API, 3 UI), nâng bộ test lên 66 ca. Xem [báo cáo quyền truy cập và học tập](LEARNING_ACCESS_REPORT.md) để biết kết quả và giới hạn kiểm chứng.

Nhóm CRUD người dùng bổ sung 27 ca (24 API, 3 UI), nâng bộ test lên 93 ca. Xem [báo cáo người dùng](USER_DIRECTORY_REPORT.md) và [kế hoạch các nhóm tiếp theo](NEXT_TEST_PLAN.md).

Nhóm quản trị tiếp theo bổ sung 23 ca (19 API, 4 UI): đổi vai trò, admin reset mật khẩu, import Excel và lịch sử học. Kết quả production mới nhất: **114/116 qua; 23/23 ca mới qua**, còn hai lỗi auth cũ. Xem [báo cáo quản trị người dùng](USER_ADMIN_REPORT.md). Migration `database/migrations/20261202_add_lesson_view.sql` bổ sung bảng lịch sử bài học; runner ghi hash migration trong manifest nguồn. Quy định thu hồi phiên sau reset chưa thay đổi.

Chưa kiểm chứng toàn bộ web, mọi route dùng middleware phân quyền cũ, đa trình duyệt, mobile, email thực hoặc dữ liệu production.
