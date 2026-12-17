# Kiểm thử quyền truy cập và luồng học tập

Nhánh làm việc: `test/learning-access`, xuất phát từ `bef77f4` (FE 1.1.88, BE 1.1.72). Các lượt kiểm thử được chạy trước khi commit; dùng hash source manifest trong từng báo cáo để xác định chính xác mã nguồn được chạy.

Kết quả xác nhận cuối: **64/66 ca qua**, gồm **29/29 ca mới qua**. Build production và TypeScript qua; hai ca auth cũ vẫn đỏ, không skip.

## Phạm vi và thay đổi

- Danh sách/chi tiết lớp kiểm tra người đăng nhập ở server: giáo viên được phân công qua `class_teacher`, học sinh đang là thành viên ACTIVE của lớp đang hoạt động, người quản lý đúng cây đơn vị hoặc global admin. Tham số lọc client chỉ thu hẹp kết quả; dữ liệu và tổng số dùng cùng điều kiện quyền.
- Chủ đề riêng tư chỉ đọc được bởi tác giả hoặc người có quyền ở lớp được gán. Chủ đề chia sẻ vẫn đọc và gán được; quyền đọc không cấp quyền sửa nội dung của tác giả khác. Các đường tìm kiếm, lọc tác giả, từ vựng, learner API và thống kê cũng kiểm tra quyền.
- Tạo/sửa bài học kiểm tra cả tài nguyên nguồn và đích. Sắp xếp bài xác nhận từng bài thuộc đúng chủ đề trước khi ghi; gán nhiều chủ đề xác nhận toàn bộ danh sách trước transaction, tránh ghi một phần khi có mục bị từ chối.
- Gỡ chủ đề xử lý cả `classroom_topic` và liên kết cũ `topic.class_room_id` trong một transaction. Danh sách learner cũng hỗ trợ cả hai kiểu liên kết. Sau gỡ, nội dung riêng tư và tiến độ liên quan không còn đọc được qua đường truy cập đã bị thu hồi; quyền từ một lớp khác hoặc chia sẻ công khai vẫn có hiệu lực.
- Gán từ vựng vào chủ đề kiểm tra quyền trên từng từ; không thể dùng chủ đề mình sở hữu để chép từ riêng tư của giáo viên ngoài phạm vi. Từ chưa duyệt vẫn bị từ chối theo kiểm tra hiện có.
- Ghi tiến độ, quiz/game kiểm tra quyền chủ đề/từ vựng và lấy danh tính từ phiên đăng nhập. Thống kê học sinh chỉ dành cho người quản lý lớp và chủ đề được gán vào lớp đó.
- Trang bài học hiển thị `lesson.content` đã lưu và liên kết đến chủ đề thật. Bỏ các bước/tiến độ được sinh từ dữ liệu mẫu theo ID, cùng thời lượng mặc định không có nguồn dữ liệu. Trang chủ đề xóa trạng thái cũ khi tải chủ đề khác.
- Test sửa lớp bị từ chối được cập nhật thành tình huống admin đổi giáo viên khi form đang mở: giữ bản nháp và hiện lỗi khi lưu bị 403.

Quyền xóa bài vẫn theo vai trò của route hiện có: quản trị đơn vị/global admin; đợt này không mở thêm quyền xóa cho giáo viên.

## Bằng chứng

Chạy Next.js/Express thật, MySQL/MinIO tạm và Chromium desktop. Không mock API ứng dụng. Bổ sung 26 ca API và 3 ca UI, tổng cộng 66 ca (51 API, 15 UI).

| Run | Chế độ | Kết quả | Ý nghĩa |
| --- | --- | --- | --- |
| [e4eea882a8227f7b](runs/e4eea882a8227f7b.json) | Dev | 22 lỗi | Các ca API đầu tiên tái hiện lỗi trước khi nối guard mới vào service. |
| [47946044dac7d6c9](runs/47946044dac7d6c9.json) | Dev | 22 qua | Kiểm chứng các guard và transaction ban đầu. |
| [3af2f937176b8309](runs/3af2f937176b8309.json) | Dev | 8 qua | Năm ca UI lớp và ba ca UI học tập. |
| [11f1de90d3ce90a9](runs/11f1de90d3ce90a9.json) | Dev | 1 qua, 3 lỗi | Phát hiện gỡ liên kết cũ trả 404, chép từ riêng tư trả 200; một ca xóa bài kỳ vọng sai quyền giáo viên, đã chỉnh về quản trị đơn vị theo route hiện có. |
| [734439c22abed449](runs/734439c22abed449.json) | Production | 64 qua, 2 lỗi | Cả 29 ca mới qua; build và TypeScript qua. |
| [838b47ef4390ac0a](runs/838b47ef4390ac0a.json) | Production | 63 qua, 3 lỗi | Thêm assertion danh sách learner phát hiện lỗi MySQL prepared statement với LIMIT/OFFSET; chuyển sang query có bind tham số và giới hạn phân trang. |
| [2790f81569be86a9](runs/2790f81569be86a9.json) | Production | **64 qua, 2 lỗi** | Xác nhận cuối, gồm danh sách learner trước/sau gỡ liên kết cũ; build và TypeScript qua. |

Các lượt trên đều được runner xác nhận dọn hai container tạm. Trace, log và fixture có thông tin phiên nằm ở thư mục bị Git bỏ qua; báo cáo `runs/` không chứa token/mật khẩu.

## Giới hạn và việc còn lại

- Hai lỗi auth cũ vẫn chạy và vẫn làm lệnh kiểm thử trả exit code 1: `/auth/forgot-password` chưa có handler (404); tài khoản inactive vẫn dùng profile được, chính sách chặn chưa được người dùng chốt.
- Chưa kiểm chứng hệ thống `learn_item`/`learn_lesson` và các route bước học cũ độc lập, curriculum, đề thi, đa trình duyệt/mobile, email hoặc dữ liệu production. Kết quả này không phải xác nhận toàn bộ web đã an toàn.
- Chưa kiểm tra tải lớn, cạnh tranh giữa thay đổi quyền và ghi dữ liệu, hay khả năng chống gian lận điểm quiz/game do client gửi. Các test kết quả học xác nhận quyền và danh tính, không xác nhận tính đúng của điểm.
- Ưu tiên đợt sau: quản lý người dùng/vai trò, thống nhất luồng đặt lại mật khẩu và chính sách inactive, rồi quyền đề thi và nộp bài.
