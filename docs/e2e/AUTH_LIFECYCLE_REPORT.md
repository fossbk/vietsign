# Nhóm test 3B — Vòng đời xác thực và khôi phục mật khẩu

Thực hiện ngày 2026-12-02 trên `test/user-access`, nền `28ce10a`. Nhóm trước đạt 114/116 ca; hai lỗi mở là inactive và forgot-password. Nhóm này bổ sung 29 ca: 24 API và 5 giao diện trên Next.js/Express/MySQL thật, Chromium desktop, SMTP Mailpit nội bộ.

## Quy tắc áp dụng

- Tài khoản `status=inactive` không đăng nhập mới hoặc dùng access token đã cấp; `approval_status` và trạng thái thành viên lớp không bị đổi nghĩa.
- Tự đổi mật khẩu, admin reset và email recovery đều thu hồi mọi access token cũ, yêu cầu đăng nhập lại. Đây là mặc định đã thông báo trong đợt này; không giữ phiên đang tự đổi mật khẩu.
- Mật khẩu mới phải là chuỗi, ít nhất 6 ký tự sau khi kiểm tra khoảng trắng và tối đa 72 byte UTF-8; lưu đúng chuỗi đã nhập dưới dạng bcrypt. Không tự chuyển số/mảng thành mật khẩu.
- Email reset dùng backend MySQL, token ngẫu nhiên 32 byte, chỉ lưu SHA-256, hết hạn sau 15 phút, dùng một lần. Mỗi lần cấp link thành công vô hiệu hóa link cũ; mỗi lần đổi mật khẩu cũng vô hiệu hóa các link đang chờ.

## Lỗi tái hiện và bản sửa

| Vấn đề | Bản sửa và bằng chứng |
| --- | --- |
| Inactive vẫn đăng nhập và dùng phiên hiện tại | Kiểm tra status ở login và xác thực API; test chuyển active → inactive sau khi đã đăng nhập. |
| Hai lần login trong cùng giây nhận cùng JWT; logout một phiên ảnh hưởng phiên kia | Thêm `jti` ngẫu nhiên cho mỗi lần login; test hai login đồng thời rồi logout một phiên. |
| Đổi/reset mật khẩu không thu hồi token cũ | Bảng `auth_user_session` chứa phiên bản thông tin xác thực; JWT mang phiên bản, middleware đối chiếu DB. Mật khẩu, phiên bản và reset link cập nhật trong cùng transaction. |
| Hai request đổi mật khẩu cùng xác nhận mật khẩu cũ thành công | Khóa hàng user trước kiểm tra mật khẩu và ghi; chỉ một request thành công. Reset bằng cùng link đồng thời cũng chỉ một request thành công. |
| Mật khẩu sai kiểu/giới hạn được chấp nhận | Validation chung cho ba luồng; test số, mảng, null, chuỗi dài và UTF-8 vượt giới hạn, giữ mật khẩu cũ khi từ chối. |
| Forgot-password 404, trang reset gọi Supabase | Thêm hai endpoint recovery, SMTP gửi mail thật vào Mailpit, trang reset dùng token qua API MySQL. Test đầy đủ yêu cầu → nhận mail → mở link → đổi → đăng nhập. |
| Link cũ, hết hạn hoặc sau đổi email có thể không được xử lý thống nhất | Kiểm tra hash, thời hạn, used, tài khoản còn active và email hiện tại; link gửi tới email cũ bị từ chối. |
| Phiên media ticket có thể bị đưa vào header xác thực API | Middleware từ chối JWT có purpose khác access; vẫn hỗ trợ access token legacy chưa có version tới lần đổi mật khẩu đầu tiên. |
| Sau tự đổi mật khẩu, hai điều hướng đưa người dùng về trang chủ | Chuyển hẳn sang login sau xóa phiên để tránh điều hướng cạnh tranh từ dashboard. |
| Lỗi mật khẩu hiện tại nằm ngoài hộp thoại | Hiện lỗi trong form, giữ bản nháp và khóa nút gửi khi chờ. |

Email response không tiết lộ tài khoản tồn tại/không tồn tại/inactive/deleted. Tra cứu và SMTP chạy sau khi trả phản hồi để không phân biệt thời gian trả lời theo tài khoản. Giới hạn 5 yêu cầu/email và 100 yêu cầu recovery/IP trong 15 phút; header forwarding giả không mở giới hạn. Link luôn lấy origin từ `APP_WEB_URL`, không lấy Host/Origin của request. Trang reset có referrer policy `no-referrer` và không lập chỉ mục.

Test lỗi SMTP dừng đúng container Mailpit của lượt test sau khi kiểm tra nhãn sở hữu, gửi yêu cầu, đợi log lỗi đã loại dữ liệu nhạy cảm, khởi động lại trong `finally`. Transaction rollback giữ nguyên mật khẩu và link hợp lệ cũ; không lưu token mới dùng được khi SMTP từ chối.

## Kết quả

Kết quả cuối: **145/145 ca E2E qua trên production build, gồm 29/29 ca mới**. Build và TypeScript qua. Hai test cũ `AUTH-02` inactive và `AUTH-06` forgot-password chuyển sang xanh mà không sửa assertion hoặc skip. Runner trả exit code 0.

| Run | Chế độ | Kết quả | Ý nghĩa |
| --- | --- | --- | --- |
| [f3dd213dc669511d](runs/f3dd213dc669511d.json) | Dev | 8 lỗi | Tái hiện nhóm lỗi API trước sửa. |
| [8b5cf953600116a4](runs/8b5cf953600116a4.json) | Dev | 8 qua | Nhóm API đầu tiên qua sau sửa. |
| [08f165eb7fc400ff](runs/08f165eb7fc400ff.json) | Dev | 27 qua, 2 lỗi | Toàn bộ 24 API qua; UI tự đổi mật khẩu lỗi điều hướng và thông báo trong modal. |
| [7c88f3261167e72d](runs/7c88f3261167e72d.json) | Dev | 5 qua | Toàn bộ 5 UI qua sau sửa. |
| [ca84b0602c214392](runs/ca84b0602c214392.json) | Production | **145 qua** | Toàn bộ nhóm auth, quản trị, lớp học và học tập hiện có qua. |

Đã đối chiếu manifest với mã nguồn sau lượt cuối, bao gồm migration và package lock mới; không có file nguồn khác bản đã kiểm thử. Cleanup xác nhận cả ba container được xóa. Đây là phạm vi các ca đã liệt kê, không phải xác nhận toàn bộ website không còn lỗi.

Chạy thêm `node --test backend/tests/curriculum-editor-http.test.js`: **11/11 qua**. Test này dùng DB stub, kiểm tra tích hợp middleware với giới hạn HTTP/editor; không thay thế E2E MySQL. Stub được cập nhật theo service xác thực mới, giữ các assertion cũ.

## Triển khai và giới hạn

- Chạy migration [`20261202_add_auth_session_version.sql`](../../database/migrations/20261202_add_auth_session_version.sql). Đã kiểm tra chạy lặp không phục hồi phiên đã thu hồi. Service có khởi tạo bảng nếu thiếu theo cơ chế hiện hữu.
- Cần cấu hình SMTP và `APP_WEB_URL` để gửi email ngoài môi trường test; xem [backend README](../../backend/README.md). Chưa cấu hình trả 503. Không dùng tài khoản/email production trong các lượt này.
- SMTP được chấp nhận không đảm bảo mail tới inbox. Gửi mail hiện là best effort trong process API, chưa có hàng đợi bền vững/retry worker; restart có thể cần người dùng yêu cầu link mới. Giới hạn request là theo process, chưa phải giới hạn dùng chung cho nhiều replica.
- Access token legacy được coi version 0; sau lần đổi mật khẩu đầu tiên phải đăng nhập lại. Media ticket giữ thời hạn/cơ chế quyền cũ, không tuyên bố đã thu hồi mọi loại vé media khi đổi mật khẩu. Inactive vẫn bị chặn ở các handler đang dùng `isUserActive`.
- Khôi phục status active có thể cho access token chưa hết hạn hoạt động lại nếu chưa có lần đổi mật khẩu. Phạm vi này chặn khi inactive, không thêm quy tắc thu hồi vĩnh viễn lúc đổi status.
- Chưa kiểm thử toàn bộ curriculum, thi/chấm bài, DB phụ, mọi luồng OAuth/Supabase, đa trình duyệt/mobile hoặc dữ liệu production. Không di trú mật khẩu plaintext legacy trong đợt này.
- Runner dùng ba container tạm và đối chiếu danh sách cleanup thực tế; thông tin đăng nhập, token reset, email và trace thô nằm trong thư mục Git bỏ qua. Báo cáo JSON chỉ chứa metadata đã loại thông tin xác thực.

Tham chiếu triển khai: [Nodemailer SMTP](https://nodemailer.com/smtp), [Mailpit Docker](https://mailpit.axllent.org/docs/install/docker/). Mailpit được ghim `v1.27.4`, Nodemailer `10.6.3`; backend Docker dùng Node 22.

Phần kế tiếp theo kế hoạch: nhóm 4 — quyền đề thi/đáp án, nộp bài, kết quả và chấm bài.
