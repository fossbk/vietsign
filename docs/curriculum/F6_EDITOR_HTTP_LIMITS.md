# F6 — Đồng bộ giới hạn HTTP của editor

Thay đổi sau `a425c9d`, xử lý F6 trong [audit G1–G5C](RELEASE_AUDIT_G1_G5C.md). Chỉ sửa cách nhận JSON và thông báo lỗi; không migration, thay đổi phiên bản/lịch sử, xuất bản nội dung hay bật AI.

## Hành vi

Trước đây production dùng `express.json()` mặc định 100 KiB, còn browser fixture dùng 600 KiB. Cấu hình được validation cho phép tới 512000 đơn vị UTF-16 của `JSON.stringify(config)`, nên request hợp lệ có thể bị HTTP 413 trước khi tới editor.

`backend/src/features/curriculum/editorLimits.js` giữ nguyên ngưỡng cấu hình 512000, không đổi thành giới hạn byte làm giảm khả năng chứa tiếng Việt. Giới hạn toàn request là **1601536 byte** (`512000 × 3 + 65536`): tối đa ba byte UTF-8 cho mỗi đơn vị UTF-16, cộng 64 KiB cho ánh xạ, lý do, thông tin phiên bản và review token. Kích thước HTTP tính cả envelope và khoảng trắng trên wire, sau giải nén; JSON escape/khoảng trắng dư vẫn có thể làm request vượt ngưỡng dù cấu hình đã parse nhỏ hơn. Frontend hiện gửi JSON gọn qua serializer.

Middleware chung chỉ áp dụng ngưỡng lớn cho:

- `POST /curriculum/editor/activities/:activityId/review`
- `POST /curriculum/editor/activities/:activityId/versions`

Middleware được mount trước parser khác trong `src/index.js` và browser fixture G5B/G5C. Xác thực chạy trước khi đọc body lớn; auth tại router và quyền tại editor service vẫn được giữ nguyên, bao gồm kiểm lại quyền khi lưu. Teacher được review, admin/super_admin mới được lưu. Các API khác giữ giới hạn JSON mặc định; parser upload và URL-encoded không thay đổi.

Request vượt giới hạn HTTP trả 413 JSON với `success:false`, `code:EDITOR_REQUEST_TOO_LARGE`, `limitBytes` và thông báo tiếng Việt đề nghị giảm nội dung/ánh xạ. JSON sai cú pháp trả 400 có thông báo, không trả lại payload. Cấu hình vượt ngưỡng validation vẫn trả 413 với thông báo riêng. UI hiện đọc `message` từ API nên không cần đổi frontend.

## Kiểm tra ngày 17/11/2026

Lệnh chạy trên worktree tách từ commit đã chốt, không dùng code nháp local:

```powershell
node --test backend/tests/curriculum-editor-http.test.js backend/tests/curriculum-g5b.test.js
```

Kết quả: **16/16 tests đạt, 0 fail, 0 skip** (bao gồm các subtest).

- Cấu hình ASCII, tiếng Việt và Unicode ngoài BMP tại ngưỡng −1, đúng ngưỡng, ngưỡng +1; giữ nháp, D07/D08 và AI tắt.
- HTTP thật trên localhost: review cấu hình tiếng Việt tối đa lớn hơn 100 KiB, giữ review token; hai endpoint nhận đúng ngưỡng request, từ chối thêm một byte.
- Request chunked và gzip bị giới hạn theo body giải nén; JSON lỗi trả thông báo rõ ràng.
- Thiếu/sai/hết hạn/thu hồi token và tài khoản không hoạt động bị chặn trước parser lớn. Student không review dù JWT khai role admin; teacher review được nhưng không lưu.
- Endpoint lưu nhận body lớn rồi tới chốt quyền/M4 hiện có. Test cố ý giả lập M4 chưa có (503), không kiểm chứng lưu phiên bản thật trong DB.
- Endpoint ngoài phạm vi vẫn từ chối JSON hơn 100 KiB.

DB, trạng thái token và storage được thay bằng stub trong bộ nhớ trước khi nạp router; chỉ cho các truy vấn SELECT giả lập. Không khởi động entrypoint ứng dụng, kết nối DB/MinIO, ghi DB hoặc chạy browser fixture. CI sẽ tự lấy test mới qua `backend/tests/*.test.js`; cần chạy integration/browser đầy đủ trong môi trường test được phép trước phát hành.

## Điều kiện nghiệm thu môi trường đích

Thay đổi không cần migration. Khi được giao triển khai, kiểm giới hạn reverse proxy/gateway trên đường đi tới backend: chúng phải cho phép request tới ít nhất 1601536 byte trên hai endpoint này. Repository chưa chứa cấu hình ingress chứng minh giới hạn tại môi trường đích; commit này không đổi gateway hoặc Kubernetes. Nghiệm thu request tiếng Việt lớn qua đúng URL ứng dụng trước mở editor cho người dùng.

Rollback code không đụng dữ liệu; quay lại parser cũ có thể khiến editor tiếp tục lỗi 413 với bản nháp lớn. Cơ chế phiên bản bất biến, review token, kiểm diff, migration M4 và quyền lưu vẫn theo G5B.
