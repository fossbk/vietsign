# Kế hoạch kiểm thử tiếp theo: người dùng, vai trò và vòng đời tài khoản

Lập ngày 2026-12-02, dựa trên mã nguồn local đã merge tại `854dd2f`. Baseline gần nhất: 64/66 ca qua, 29/29 ca học tập mới qua; hai ca còn đỏ là quên mật khẩu và tài khoản inactive. Đây là kế hoạch, chưa chạy thêm test hoặc sửa hành vi ứng dụng.

Cập nhật triển khai: nhóm CRUD đầu tiên và nhóm quản trị tiếp theo đã được thực hiện trên `test/user-access`; xem [báo cáo CRUD](USER_DIRECTORY_REPORT.md) và [báo cáo quản trị](USER_ADMIN_REPORT.md). Kết quả mới nhất 114/116 ca qua, toàn bộ 23 ca bổ sung mới qua. Nội dung bên dưới giữ kế hoạch gốc; nhóm 3B vòng đời xác thực là công việc tiếp theo, cần chốt chính sách inactive và thu hồi phiên trước khi đổi hành vi.

Cập nhật nhóm 3B: đã hoàn tất trên nền `28ce10a`, **145/145 ca qua**, bao gồm 29 ca mới. Áp dụng chặn inactive và yêu cầu đăng nhập lại cho mọi phiên sau đổi/reset mật khẩu; xem [báo cáo xác thực](AUTH_LIFECYCLE_REPORT.md) để biết quy tắc và giới hạn triển khai. Phần tiếp theo là nhóm 4 — đề thi, nộp bài và chấm bài. Các mục bên dưới giữ kế hoạch và căn cứ tại thời điểm lập.

## Thứ tự thực hiện

Cập nhật sau đợt 4B: **206/206 ca qua trên production Webpack**, gồm 32 ca mới cho upload, bảo vệ video và lỗi AI. Xem [báo cáo 4B](PRACTICE_VIDEO_REPORT.md). Kế hoạch 4B bên dưới đã được thực hiện. Migration video cũ mới được kiểm chứng trên fixture; khi triển khai production cần làm theo [hướng dẫn backend](../../backend/README.md#practice-video-upload-private-playback-and-ai-4b).

Phần kiểm thử kế tiếp đề xuất:

1. Điểm và tiến độ quiz/game: tái hiện sửa điểm từ client, giả mạo người học, retry đồng thời và đối chiếu điểm/tổng tiến độ từ dữ liệu server. Chốt quy tắc điểm hiện tại trước khi sửa cách tính.
2. Metadata và lịch đề thi: thời gian bắt đầu/kết thúc, múi giờ, thời lượng, trạng thái mở/đóng và hành vi khi hết giờ đang làm bài.
3. Các route học legacy `learn_item`/`learn_lesson`: quyền truy cập và tính nhất quán tiến độ với luồng học mới. Sau đó mở rộng Safari/mobile và camera thiết bị thật.

Cập nhật 2026-12-03: **đợt 4A hoàn tất, 174/174 ca qua**, gồm 29 ca đề thi mới; xem [báo cáo 4A](EXAM_ACCESS_REPORT.md). Phần kế tiếp là **4B — video thực hành, upload và AI**, theo thứ tự:

1. Tái hiện quyền đọc URL video: chưa đăng nhập, học sinh khác, giáo viên khác lớp, thành viên đã rời lớp và người có quyền; kiểm tra URL cũ lẫn URL mới.
2. Kiểm tra multipart: ID đề/từ vựng ngoài quyền, thiếu/trùng mapping, MIME/nội dung file, kích thước/số lượng và lô có một file lỗi; đối chiếu DB và MinIO trước/sau.
3. Nộp lại và retry đồng thời: giữ video của từng attempt, không ghi đè lịch sử, không tạo bản ghi/file mồ côi; đồng bộ hợp đồng `attemptId` với chấm bài.
4. Giả lập MinIO/AI lỗi, timeout, restart và kết quả về muộn; kiểm tra cleanup file tạm, trạng thái hiển thị, không ghi vào nhầm attempt hoặc ghi đè quyết định giáo viên.
5. Chạy hành trình trình duyệt với video fixture thật, hồi quy 174 ca hiện có, kiểm tra migration/bảo vệ video cũ nếu cần và báo cáo riêng. Không gọi AI production; tách rõ kiểm thử hợp đồng AI bằng dịch vụ giả lập với độ chính xác mô hình chưa được kiểm chứng.

Điểm quiz/game do client gửi, metadata/lịch thi và các route học legacy vẫn nằm trong backlog riêng.

1. **Đợt 3A — Người dùng và quyền quản trị:** đọc dữ liệu, tạo/sửa/xóa, đổi vai trò, admin reset mật khẩu, import học sinh. Làm trước vì ảnh hưởng trực tiếp đến tài khoản và dữ liệu của nhiều đơn vị.
2. **Đợt 3B — Vòng đời xác thực:** tự đổi mật khẩu, xóa tài khoản, chính sách inactive, quên/đặt lại mật khẩu thống nhất với tài khoản MySQL.
3. **Đợt 4 — Đề thi và nộp bài:** quyền đọc đề/đáp án, nộp bài, kết quả cá nhân, chấm bài và video thực hành.

Mỗi đợt có test tái hiện trước sửa, bản sửa giới hạn theo lỗi, test hồi quy và báo cáo riêng. Nhánh dự kiến cho 3A: `test/user-access`, tạo từ `origin/main` mới nhất khi bắt đầu triển khai.

## Căn cứ ưu tiên từ mã nguồn

- `backend/src/routes/user.routes.js`: nhiều GET danh sách, chi tiết và thống kê chỉ khai báo `authRequired`; cần kiểm tra quyền ở controller/service và bằng request thật.
- `backend/src/services/user.services.js`: `getUsers`/`getUserById` dùng `SELECT u.*`; một số đường tạo tài khoản đưa mật khẩu trực tiếp vào câu INSERT; `changeUserRole` cập nhật `organization_manager` theo `user_id` ở mọi đơn vị.
- `resetUserPassword` trong `backend/src/controllers/user.controller.js` kiểm tra tài khoản tồn tại rồi đổi mật khẩu; cần kiểm chứng quyền đối với đơn vị của tài khoản đích và phiên đăng nhập cũ.
- `isUserActive` hiện chỉ kiểm tra `is_deleted`; `/auth` hiện chưa khai báo forgot/reset handler, trong khi giao diện reset còn dùng Supabase.

Các điểm trên là bằng chứng đọc mã và đầu vào cho test; chưa coi là kết quả E2E mới.

## Ma trận dữ liệu và quyền

Tái sử dụng MySQL/MinIO tạm và fixture hiện có. Bổ sung CENTER_ADMIN, quản trị trường B, người dùng thuộc nhiều đơn vị A/B, người dùng không có đơn vị, tài khoản riêng cho từng ca đổi mật khẩu/xóa và tài khoản bị hạ quyền khi đang đăng nhập.

Đơn vị gồm A, con của A và B độc lập. Mỗi nhóm quyền có ca thành công đúng phạm vi và ca từ chối khác phạm vi; thử thay ID, giả mạo `organization_id`/`school_id`, bỏ bộ lọc, tìm kiếm và phân trang.

Quyền đọc hồ sơ cá nhân phải tách khỏi quyền quản trị danh sách. Trước khi viết assertion, đối chiếu các màn hình đang gọi API: giáo viên có thể cần dữ liệu tối thiểu của học sinh trong lớp mình, nhưng không mặc nhiên được đọc hồ sơ quản trị hoặc tài khoản toàn hệ thống. Hợp đồng quyền chưa rõ được ghi riêng, không mặc định mở rộng quyền.

## Các nhóm test đợt 3A

| ID | Đường kiểm tra | Kỳ vọng cần kiểm chứng |
| --- | --- | --- |
| USER-01 | `/users`, `/users/:id`, `/users/teachers`, `/users/students` và detail tương ứng | Không đọc ngoài phạm vi; mọi biến thể endpoint áp dụng cùng quy tắc; tổng số không tiết lộ dữ liệu bị ẩn. |
| USER-02 | Response danh sách, chi tiết, tạo và cập nhật | Không trả mật khẩu/hash, token hoặc trường xác thực; người thuộc nhiều đơn vị không bị đếm/lặp sai. |
| USER-03 | Tạo user/teacher/student đúng quyền | Reload thấy dữ liệu, người mới đăng nhập được, đúng vai trò/đơn vị, mật khẩu lưu dưới dạng hash. Dữ liệu legacy được kiểm tra tương thích riêng. |
| USER-04 | Tạo/sửa với role, code, organizationId, schoolId giả mạo | Không tự nâng quyền hoặc thao tác sang B; chuyển đơn vị cần quyền ở cả nguồn và đích; request bị từ chối không ghi dở dang. |
| USER-05 | `/:id/change-role`, cả user nhiều đơn vị | Quản trị đơn vị không cấp quyền global, không tác động vai trò ở đơn vị ngoài quyền; quyền API thay đổi đúng sau hạ quyền dù dùng token cũ. |
| USER-06 | `/:id/reset-password` | Admin đúng phạm vi reset được; sai phạm vi không đổi mật khẩu. Mật khẩu mới đăng nhập được, mật khẩu cũ bị từ chối; kiểm tra quy định thu hồi phiên riêng. |
| USER-07 | Xóa user/teacher/student qua các alias | Chỉ đúng người/quyền; không xóa ngoài đơn vị; tài khoản bị xóa không đăng nhập hoặc tiếp tục gọi API bằng phiên cũ; quan hệ lớp không bị hỏng. |
| USER-08 | `/students/bulk` | Lô trộn dòng hợp lệ, trùng email, thiếu trường, giả mạo role/đơn vị; từng dòng phải được kiểm tra quyền và báo đúng kết quả. Giữ hợp đồng hiện tại là kết quả theo dòng, không tự yêu cầu rollback toàn lô. |
| USER-09 | `/statistics/:userId`, các recent-view alias và tracking | Học sinh chỉ ghi/xem dữ liệu của mình; giáo viên xem đúng học sinh được giao; ID giả không đổi tiến độ của người khác. |
| USER-10 | Các thao tác ghi | ID sai/không tồn tại, email trùng, dữ liệu rỗng và request lặp có lỗi nghiệp vụ phù hợp; đối chiếu DB trước/sau request bị từ chối. |

Các hành trình trình duyệt chính:

1. Quản trị đơn vị tạo học sinh → danh sách/chi tiết sau reload → học sinh đăng nhập bằng tài khoản mới.
2. Quản trị đúng phạm vi reset mật khẩu → mật khẩu cũ thất bại → mật khẩu mới đăng nhập thành công.
3. Mở URL người dùng ngoài quyền → không hiện dữ liệu; thao tác bị từ chối phải có thông báo rõ và không hiển thị thành công giả.
4. Hạ quyền/thu hồi quyền khi form đang mở → lưu bị từ chối, giữ bản nháp phù hợp → reload phản ánh quyền hiện tại.
5. Import học sinh có dòng lỗi → tổng thành công/thất bại khớp dữ liệu thực, không tạo tài khoản trái quyền.

File dự kiến: `frontend/e2e/web/user-access.api.spec.ts`, `frontend/e2e/web/users.spec.ts`. Số ca cuối cùng tính sau khi triển khai ma trận vai trò, không gộp mọi trường hợp thành một ca khó chẩn đoán.

## Đợt 3B và các quyết định cần chốt

- **Inactive:** đề xuất chặn đăng nhập mới và API của phiên đang có, áp dụng thống nhất login/middleware. Cần xác nhận ý nghĩa nghiệp vụ của `status` trước khi đổi hành vi; không tự đồng nhất với `approval_status` hoặc trạng thái thành viên lớp.
- **Đổi/reset mật khẩu:** kiểm tra mật khẩu hiện tại, xác nhận mật khẩu mới, hash và đăng nhập lại. Đề xuất thu hồi toàn bộ phiên cũ sau admin reset/forgot reset; quy tắc giữ phiên hiện tại khi tự đổi mật khẩu cần được xác định rõ.
- **Quên mật khẩu:** đề xuất một luồng backend MySQL thống nhất. Test trình duyệt yêu cầu email → nhận email ở SMTP capture nội bộ → mở link → đặt mật khẩu → đăng nhập lại. Token sai/hết hạn/đã dùng, hai request dùng cùng token, lỗi gửi mail và chống dò email phải có ca riêng. Không gọi dịch vụ mail thật hoặc dùng tài khoản production.
- Nếu thêm SMTP capture, cập nhật runner và kiểm chứng cleanup theo danh sách container thực tế; báo cáo hiện tại đang kỳ vọng hai container. Token reset và nội dung email chỉ nằm trong artifact riêng bị Git bỏ qua.

Các ca auth cũ tiếp tục chạy. Nếu chưa chốt chính sách, ghi rõ phần phụ thuộc và vẫn hoàn thành 3A; không skip test để tạo kết quả xanh.

## Tiêu chí hoàn thành

- Mọi nhóm test mới trong phạm vi đã thống nhất có ca thành công và bị từ chối, đều qua trên production build; không chỉ kiểm tra nút bị ẩn trên UI.
- Chạy lại 66 ca hiện có cùng các ca mới. 3A không được phát sinh lỗi mới; hai lỗi auth chỉ đóng khi có bằng chứng cho luồng đầy đủ ở 3B.
- Build/TypeScript qua; API không mock; ca ghi quan trọng có kiểm tra persistence và không thay đổi dữ liệu khi bị từ chối.
- Lưu báo cáo có mã lỗi, nguyên nhân, bản sửa, run ID/hash nguồn và cleanup; tách kết quả browser với API, lỗi ứng dụng với lỗi môi trường/test.
- Chỉ sau khi có kết quả mới quyết định phạm vi commit/merge tiếp theo. Kế hoạch này chưa tạo nhánh, chưa thay đổi chính sách tài khoản và chưa chạy test mới.

## Phạm vi đợt 4 sau đó

Kiểm tra tạo/sửa/xóa đề đúng lớp; học sinh không xem đáp án trước thời điểm được phép; không giả mạo studentId, điểm hoặc số lần nộp; nộp trùng/đồng thời không ghi đúp; kết quả/review chỉ đúng người có quyền; giáo viên chấm đúng lớp; quyền đọc video thực hành, giới hạn upload và dọn file lỗi. Đồng thời đánh giá riêng điểm quiz/game đang do client gửi. Các route học legacy `learn_item`/`learn_lesson` được ghi vào backlog riêng, không coi bộ test học tập vừa qua đã bao phủ chúng.
