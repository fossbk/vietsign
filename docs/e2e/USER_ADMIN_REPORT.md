# Nhóm test 3A.2 — Đổi vai trò, reset mật khẩu, import và lịch sử học

Nhánh `test/user-access`, nền `854dd2f`, thực hiện ngày 2026-12-02. Nhóm này tiếp nối [CRUD người dùng](USER_DIRECTORY_REPORT.md), chạy Next.js/Express thật, MySQL/MinIO tạm và Chromium desktop. Chỉ dùng dữ liệu giả; không gửi email hoặc gọi Supabase thật.

## Phát hiện và bản sửa

| Vấn đề | Bản sửa và kiểm chứng |
| --- | --- |
| CENTER_ADMIN đổi vai trò tài khoản ngoài đơn vị, hoặc cấp vai trò global | Kiểm tra tài khoản đích và toàn bộ quan hệ đơn vị trước khi ghi. Chỉ global admin được cấp vai trò quản trị; CENTER_ADMIN chỉ đổi vai trò thông thường trong phạm vi quản lý. |
| Đổi vai trò user thuộc nhiều đơn vị ghi đè cả quan hệ ngoài quyền | Từ chối khi người thao tác không quản lý mọi đơn vị của tài khoản. Cập nhật `user.code` và các quan hệ trong một transaction. |
| Một người có CENTER_ADMIN ở A và SCHOOL_ADMIN ở B có thể dùng quyền sai phạm vi | Tính phạm vi riêng theo vai trò được phép cho từng thao tác: đổi vai trò dùng CENTER_ADMIN; reset dùng CENTER_ADMIN/SCHOOL_ADMIN. Test gửi thêm `organization_id` giả không mở quyền. |
| Reset mật khẩu không kiểm tra quyền với tài khoản đích | Chặn reset khác đơn vị hoặc tài khoản quản trị cao hơn; mật khẩu cũ không đổi khi bị từ chối. Reset hợp lệ lưu bcrypt, mật khẩu cũ đăng nhập thất bại, mật khẩu mới đăng nhập được. |
| Mật khẩu sai kiểu, ID sai trả lỗi máy chủ | Kiểm tra đầu vào và trả 400; tài khoản đã xóa trả 404. |
| Thống kê và tracking lỗi 500 vì thiếu `lesson_view`, truy vấn nhầm `vocabulary_view.student_id` | Bổ sung migration `20261202_add_lesson_view.sql`, dùng `user_id` đúng schema. Migration chạy lặp không mất lịch sử. |
| Lịch sử học không kiểm tra tài khoản đích và nội dung được phép xem | Áp dụng quyền đọc user và quyền bài học/từ vựng. Tracking chỉ dùng ID người đăng nhập; giả mạo ID người học không ghi cho người khác. Khi rời lớp, nội dung mất quyền được loại khỏi lịch sử trả về. |
| Lượt xem đồng thời có thể mất lần tăng hoặc tạo dòng trùng | Khóa hàng user trong transaction của tracking. Test gửi đồng thời 5 request cho mỗi loại, đối chiếu kết quả đúng 5 lượt. |
| Form reset không báo lỗi khi mất quyền trong lúc đang mở | Hiển thị thông báo lỗi, giữ nội dung đã nhập, khóa nút gửi trong lúc xử lý. Test chuyển user sang B sau khi mở form ở A rồi kiểm tra API 403 và thông báo trên UI. |

Import tiếp tục dùng hàm tạo học sinh đã bảo vệ ở nhóm CRUD. Test lô trộn dòng hợp lệ, email trùng, thiếu trường, ngoài đơn vị và giả mạo ADMIN; kết quả theo từng dòng khớp DB. Test trình duyệt tải file XLSX thật, kiểm tra tổng 1 thành công/1 lỗi, reload danh sách và đăng nhập bằng học sinh vừa tạo.

## Kết quả chạy

Kết quả cuối: **23/23 ca mới qua (19 API, 4 UI); toàn bộ 114/116 ca qua** trên production build. Build và TypeScript qua; hai lỗi auth cũ vẫn làm lệnh trả exit code 1. Không có lỗi hồi quy mới trong bộ test đã chạy.

File test: `frontend/e2e/web/user-admin.api.spec.ts` và `frontend/e2e/web/user-admin.spec.ts`. Bốn hành trình UI gồm reset thành công rồi đăng nhập, reset bị từ chối có thông báo, đổi vai trò rồi reload và import Excel có dòng lỗi. API kiểm tra thêm từ chối học sinh/giáo viên tự dùng chức năng quản trị và SCHOOL_ADMIN đổi vai trò.

| Run | Chế độ | Kết quả | Diễn giải |
| --- | --- | --- | --- |
| [1196b3c220231a24](runs/1196b3c220231a24.json) | Dev | 4 qua, 11 lỗi | Tái hiện lỗi API trước sửa. |
| [74f529e408d88204](runs/74f529e408d88204.json) | Dev | 20 qua, 2 timeout | 18 API và UI đổi vai trò/import qua. Hai test reset dùng sai tên nút; sửa selector theo nút “Reset Password”. |
| [0e4ef65744f41f14](runs/0e4ef65744f41f14.json) | Dev | 3 qua, 1 lỗi | Reset hợp lệ qua; tái hiện thiếu thông báo khi reset bị API từ chối. |
| [fb380870e2433d6d](runs/fb380870e2433d6d.json) | Production | **114 qua, 2 lỗi** | Toàn bộ 23 ca mới và 27 ca CRUD trước đó qua; chỉ còn AUTH-02 inactive và AUTH-06 forgot-password. |

Runner xác nhận dọn cả hai container sau mỗi lượt có kết quả. Hash nguồn lưu trong báo cáo JSON; đã đối chiếu từng file nguồn với working tree sau lượt cuối, bao gồm migration mới. Fixture, token và trace thô chỉ nằm trong thư mục Git bỏ qua; các báo cáo `runs/` đã loại thông tin xác thực.

Lượt `1b816fdf5e8a9c57` dừng trước khi chạy test do lỗi khởi động `next/font/google`; không có `results.json` nên không tính vào kết quả. `cleanup.json` xác nhận đã dọn cả hai container. Lượt kế tiếp khởi động frontend thành công.

## Vận hành và giới hạn

Cập nhật sau nhóm này: hai lỗi xác thực cũ và cơ chế thu hồi phiên đã được xử lý ở [nhóm 3B](AUTH_LIFECYCLE_REPORT.md), với 145/145 ca qua. Các giới hạn dưới đây ghi nhận trạng thái khi kết thúc nhóm 3A.2.

- Migration tạo bảng lịch sử bài học có khóa duy nhất `(user_id, lesson_id)` và FK cascade. Service có bước tạo bảng nếu thiếu tương tự các service schema hiện tại; nên chạy migration khi triển khai bằng tài khoản DB có quyền DDL. Không sửa hoặc xóa lịch sử từ vựng legacy.
- Hai lỗi auth cũ vẫn thuộc nhóm 3B: `AUTH-02` tài khoản inactive vẫn dùng profile; `AUTH-06` forgot-password trả 404. Không skip hoặc đổi kỳ vọng để làm xanh bộ test.
- Chưa thay đổi quy định thu hồi phiên sau admin reset. Test token cũ trong nhóm này kiểm chứng quyền sau **đổi vai trò**, không kết luận token bị thu hồi sau **đổi mật khẩu**.
- Chưa kiểm chứng cạnh tranh giữa chuyển đơn vị/thu hồi quyền và request ghi đang chạy, DB phụ `DB_B_*`, mọi biến thể vai trò, mọi màn hình thống kê, mobile/đa trình duyệt, dữ liệu production hoặc toàn bộ thi/chấm bài.
- Các lượt test được thực hiện trước commit; bản sửa CRUD và quản trị được đóng gói cùng bộ test, migration và báo cáo trên nhánh `test/user-access`.
