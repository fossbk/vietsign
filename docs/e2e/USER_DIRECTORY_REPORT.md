# Nhóm test 3A.1 — Đọc, tạo, sửa và xóa người dùng

Nhánh `test/user-access`, nền `854dd2f`. Đây là nhóm CRUD đầu tiên của kế hoạch; chưa bao gồm kiểm thử đầy đủ các endpoint đổi vai trò, admin reset mật khẩu, import và thống kê. Các lượt chạy thực hiện trước commit; hash nguồn trong từng báo cáo định danh mã đã kiểm thử.

Kết quả xác nhận cuối: **27/27 ca mới qua; toàn bộ 91/93 ca qua**. Build production và TypeScript qua. Hai ca auth cũ vẫn đỏ và làm lệnh trả exit code 1; không skip hoặc che lỗi.

## Lỗi được tái hiện và sửa

| Vấn đề | Bản sửa và bằng chứng |
| --- | --- |
| Đọc danh sách/chi tiết người dùng khác đơn vị qua các alias | `/users`, `/students`, `/teachers` và các detail dùng cùng điều kiện quyền phía server; kiểm tra bộ lọc giả, tìm kiếm và tổng số. |
| Response dùng `u.*`, trả cả mật khẩu | Chọn danh sách trường được phép trả. Test quét response list/detail/create/update của cả admin; giáo viên chỉ nhận ID, tên, vai trò, khối lớp và avatar của học sinh được giao. |
| Các đường tạo user/student/teacher lưu mật khẩu trực tiếp | Hash bcrypt trước khi ghi; kiểm tra DB và đăng nhập bằng mật khẩu đã nhập ở cả ba đường tạo. Bỏ log payload tạo học sinh chứa mật khẩu. |
| Sửa/xóa tài khoản khác đơn vị hoặc giả mạo đơn vị đích | Kiểm tra người dùng đích và mọi quan hệ đơn vị trước ghi; đối chiếu DB trước/sau request bị từ chối. Alias teacher/student kiểm tra đúng loại tài khoản. |
| Tạo tài khoản qua ID/tên đơn vị hoặc lớp không thống nhất | Chuẩn hóa alias, từ chối ID mâu thuẫn; lớp phải thuộc đơn vị được khai báo; giáo viên chỉ tạo học sinh ở lớp được phân công. |
| Tạo tài khoản hoặc chuyển đơn vị có thể ghi một phần | Transaction cho user, organization_manager và quan hệ lớp. Test chuyển đơn vị kết hợp email trùng trả 409 và giữ nguyên đơn vị cũ. |
| User nhiều đơn vị bị lặp/đếm sai và có thể bị chuyển toàn bộ quan hệ | Đếm theo user, chọn một quan hệ đơn vị trong phạm vi để hiển thị. Không sửa/xóa hồ sơ chung khi người quản trị không quản lý toàn bộ các quan hệ; chuyển tài khoản nhiều đơn vị trả 409 để tránh ghi đè hàng loạt. |
| SCHOOL_ADMIN không tạo được giáo viên hoặc sửa hồ sơ hợp lệ do guard cũ | Guard phạm vi tài khoản thay kiểm tra org cũ tại đường tạo giáo viên; route cập nhật tổng quát nhận SCHOOL_ADMIN và vẫn kiểm tra đối tượng đích. |
| Trang sửa người dùng không báo lỗi lưu | Hiện thông báo lỗi, giữ bản nháp và khóa nút lưu khi đang gửi; test thu hồi quyền trong lúc form đang mở. |

Logic CRUD dùng chung tại `backend/src/services/userDirectory.service.js`; các hàm public trong `user.services.js` giữ vai trò adapter để ba họ endpoint không còn có quy tắc khác nhau. Thao tác xóa vẫn là soft delete. Luồng tự xóa tài khoản vẫn kiểm tra mật khẩu và được test hồi quy riêng.

Quy tắc trong nhóm này: global admin giữ phạm vi toàn hệ thống; quản trị đơn vị quản lý các tài khoản thông thường TEACHER/STUDENT/PARENT/USER trong phạm vi của mình; tạo vai trò quản trị qua các đường này dành cho global admin. PUT hồ sơ không đổi `code`/`role` sang vai trò khác. Endpoint đổi vai trò riêng cần kiểm thử ở nhóm kế tiếp, chưa được coi là đã bảo vệ bởi bản sửa CRUD này.

## Bộ test và các lượt chạy

Bổ sung **24 ca API + 3 ca UI**, nâng bộ web E2E lên **93 ca**. Dùng Express/Next.js thật, DB và MinIO tạm, Chromium desktop; không mock API ứng dụng.

Ba hành trình UI: tạo học sinh → đăng nhập → sửa → reload → xóa; mở URL khác đơn vị; quyền bị thu hồi trong lúc sửa. API bổ sung kiểm tra phạm vi cây đơn vị, nhiều đơn vị, giao dịch bị lỗi, session sau xóa và yêu cầu mật khẩu khi tự xóa.

| Run | Chế độ | Kết quả | Diễn giải |
| --- | --- | --- | --- |
| [0444f3dc31f69d95](runs/0444f3dc31f69d95.json) | Dev | 1 qua, 18 lỗi | Tái hiện lỗi trên nhóm API đầu tiên trước khi nối service mới vào các endpoint. |
| [8be4ed0d8f9559c8](runs/8be4ed0d8f9559c8.json) | Dev | 19 qua | Nhóm API ban đầu qua sau sửa. |
| [502ece706b44cd1d](runs/502ece706b44cd1d.json) | Dev | 26 qua, 1 lỗi | Các ca mở rộng qua, UI thiếu thông báo lỗi khi mất quyền; đã sửa. |
| [bfc7778c38341e5f](runs/bfc7778c38341e5f.json) | Production | 90 qua, 3 lỗi | 27 ca mới qua. Ngoài hai lỗi auth cũ, test tạo lớp reload trước khi accept hộp thoại hoàn tất; đã sửa đồng bộ test để chờ hộp thoại và đóng form. |
| [45f0734870bb2516](runs/45f0734870bb2516.json) | Production | **91 qua, 2 lỗi** | Xác nhận cuối: mọi ca CRUD mới và test tạo lớp đều qua; build và TypeScript qua. |

Các lượt được runner kiểm tra cleanup; mật khẩu/token và trace thô nằm trong thư mục Git bỏ qua. Báo cáo trong `runs/` chỉ chứa metadata kiểm chứng.

## Phạm vi còn lại

Cập nhật sau nhóm này: đổi vai trò, admin reset, import và lịch sử học đã được kiểm thử ở [nhóm 3A.2](USER_ADMIN_REPORT.md). Danh sách dưới đây ghi nhận giới hạn tại thời điểm hoàn thành nhóm CRUD.

- Chưa đóng hai lỗi cũ: forgot-password trả 404; tài khoản inactive vẫn truy cập profile được. Chính sách inactive chưa được thay đổi.
- Chưa kết luận an toàn cho endpoint đổi vai trò, admin reset mật khẩu, thống kê và import. Import hiện gọi lại hàm tạo học sinh đã được bảo vệ, nhưng chưa có test lô đầy đủ. Đây là nhóm triển khai tiếp theo.
- Chưa kiểm chứng hệ thống DB phụ `DB_B_*`, cạnh tranh giữa thay đổi quyền và ghi dữ liệu, mọi vai trò quản trị, multi-browser/mobile hoặc dữ liệu production. Adapter DB phụ giữ hành vi ghi best-effort và dùng cùng hash; cần kiểm chứng riêng khả năng tương thích phía hệ thống đọc DB phụ.
- Không di trú mật khẩu dạng văn bản đã tồn tại, không thay đổi mật khẩu mặc định của luồng tạo cũ hay quy định thu hồi phiên khi đổi mật khẩu. Hash tài khoản mới không đồng nghĩa dữ liệu legacy đã được chuyển đổi.
