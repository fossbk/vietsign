# Kiểm thử web trước refactor

Bộ test chạy ứng dụng Next.js/Express thật với MySQL, MinIO và Mailpit tạm, dữ liệu giả và Chromium desktop. API không bị mock; chỉ thay `config.js` để trình duyệt trỏ đến môi trường test.

## Chạy lại

Yêu cầu Node.js 22, FFmpeg/FFprobe, Docker Desktop đang chạy và các image `mysql:8.0`, `minio/minio:latest`, `axllent/mailpit:v1.27.4` có sẵn. Dùng `FFMPEG_PATH`/`FFPROBE_PATH` nếu binary không có trên PATH. Trên Windows, runner cũng nhận bản portable ở `.local-backups/tools/ffmpeg/bin/` và kiểm tra phiên bản trước khi chạy.

```powershell
npm ci --prefix backend
npm ci --prefix frontend
cd frontend
npx playwright install chromium
cd ..
npm run test:e2e:web
```

Runner mặc định build production và kiểm tra TypeScript trước khi chạy test. Dùng `npm run test:e2e:web -- --dev` để chạy dev khi chẩn đoán; kết quả dev không thay thế kiểm chứng production. Các tham số Playwright như `--grep ACL-08` được chuyển tiếp.

Dùng `node scripts/e2e/run.cjs --webpack` khi cần production build Webpack. Đợt 4A gặp lỗi xử lý font Google của Turbopack không ổn định; lượt hồi quy cuối dùng Webpack và ghi bundler trong báo cáo. Mặc định dự án không thay đổi. Test chặn và báo lỗi với request XHR/fetch ra ngoài các origin của môi trường tạm.

- Cổng localhost riêng: MySQL `33260`, MinIO `33261`, API `33262`, web `33263`, SMTP `33264`, Mailpit API `33265`, AI giả lập/control `33266`, proxy gây lỗi S3 `33267`. Runner dừng nếu cổng bận.
- Container có tên và nhãn theo từng lượt chạy; chỉ container đúng nhãn được dọn dẹp. Không dùng database ứng dụng hay volume có sẵn.
- Schema nền chứa DDL của 58 bảng; `fixtures/learning.sql` bổ sung cột bài học và bảng liên kết chủ đề phục vụ luồng học. Hash schema và migration bổ sung được ghi trong báo cáo/manifest. Curriculum M1–M4, độ chính xác AI thật, email ngoài hệ thống và Supabase chưa nằm trong phạm vi này; email recovery được kiểm chứng bằng SMTP capture nội bộ.
- AI worker được tắt bằng `CURRICULUM_AI_WORKER_ENABLED=false`; sau khi hợp nhất với main, worker chỉ bật khi biến này là `true`, theo quy tắc khởi động hiện tại của main.
- Worker AI bài thi thực hành chạy thành tiến trình độc lập trong runner để kiểm tra restart. Chỉ gọi HTTP AI giả lập cục bộ; proxy S3 chuyển request thật tới MinIO tạm và có thể gây lỗi theo test. Runner dừng worker trước khi dọn tiến trình cha và ba container.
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

Test lỗi luôn làm lệnh trả exit code 1; không chuyển sang skip hoặc expected-failure để che lỗi. Các báo cáo trước đây ghi nhận kết quả tại từng thời điểm; xem [báo cáo video thực hành mới nhất](PRACTICE_VIDEO_REPORT.md) để biết trạng thái hiện tại.

Đợt học tập bổ sung 29 ca (26 API, 3 UI), nâng bộ test lên 66 ca. Xem [báo cáo quyền truy cập và học tập](LEARNING_ACCESS_REPORT.md) để biết kết quả và giới hạn kiểm chứng.

Nhóm CRUD người dùng bổ sung 27 ca (24 API, 3 UI), nâng bộ test lên 93 ca. Xem [báo cáo người dùng](USER_DIRECTORY_REPORT.md) và [kế hoạch các nhóm tiếp theo](NEXT_TEST_PLAN.md).

Nhóm quản trị tiếp theo bổ sung 23 ca (19 API, 4 UI): đổi vai trò, admin reset mật khẩu, import Excel và lịch sử học. Kết quả tại thời điểm đó 114/116 qua; xem [báo cáo quản trị người dùng](USER_ADMIN_REPORT.md). Migration `database/migrations/20261202_add_lesson_view.sql` bổ sung bảng lịch sử bài học.

Nhóm vòng đời xác thực bổ sung 29 ca (24 API, 5 UI), nâng bộ test lên **145/145 ca qua trên production build**. Inactive và forgot-password đã được sửa; đổi/reset mật khẩu thu hồi mọi access token cũ. Xem [báo cáo xác thực](AUTH_LIFECYCLE_REPORT.md), migration `database/migrations/20261202_add_auth_session_version.sql` và [cấu hình SMTP](../../backend/README.md). Runner kiểm tra cleanup đủ ba container và ghi hash package lock/migration trong manifest nguồn.

Chưa kiểm chứng toàn bộ web, mọi route dùng middleware phân quyền cũ, đa trình duyệt, mobile, email thực hoặc dữ liệu production.

Đợt 4A bổ sung 29 ca (26 API, 3 UI): ngân hàng câu hỏi, quyền đề thi/đáp án, nộp trắc nghiệm/retry, kết quả và quyền chấm thực hành. **174/174 ca qua trên production Webpack**, gồm 144 API và 30 UI. Xem [báo cáo đợt 4A](EXAM_ACCESS_REPORT.md) và migration `database/migrations/20261203_add_exam_submission_request.sql`. Video thực hành, upload và AI là đợt 4B tiếp theo, chưa được xác nhận bởi kết quả này.

Đợt 4B bổ sung 32 ca (29 API, 3 UI), nâng tổng lên **206/206 ca qua trên production Webpack**: 173 API và 33 UI. Kiểm tra upload/rollback/retry, video riêng tư và migration video cũ, giới hạn file/thời lượng, ngắt upload, AI timeout/lỗi/restart và chấm bài trong trình duyệt. Xem [báo cáo 4B](PRACTICE_VIDEO_REPORT.md), [run cuối](runs/700c96ae714abd41.json) và [hướng dẫn triển khai](../../backend/README.md#practice-video-upload-private-playback-and-ai-4b). AI thật và migration dữ liệu production chưa được thực hiện.
