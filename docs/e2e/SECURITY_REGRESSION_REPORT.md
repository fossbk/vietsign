# Kiểm thử và sửa lỗi đăng nhập / phân quyền lớp

Ngày: 2026-11-30. Nhánh `test/e2e-baseline`, gốc `b478dc8`. Các lượt kiểm thử bên dưới chạy trên thay đổi trước commit.

Version của commit nhánh test `28de373`: frontend `1.1.87`, backend `1.1.71`; đã đồng bộ package-lock và tag image Kubernetes.

## Kiểm chứng hợp nhất vào main

Hợp nhất `28de373` với main `b157606` (23 commit mới hơn gốc nhánh test). Giữ nguyên khởi động backend của main: khởi tạo dịch vụ trước khi lắng nghe HTTP, AI worker chỉ bật khi cấu hình là `true`. Giữ Playwright `1.65.0` theo lockfile của main và các scripts kiểm thử curriculum.

Vì main đã dùng frontend `1.1.87` / backend `1.1.71`, bản hợp nhất tăng tiếp lên **frontend `1.1.88` / backend `1.1.72`**, đồng bộ lockfile và tag Kubernetes.

Run `0fb632e7783be343` trên bản hợp nhất: **35/37 ca qua**, hai ca đỏ vẫn là quên mật khẩu và inactive; build production và TypeScript qua. Test kiểm soát phát hành `node --test scripts/release/*.test.cjs`: **23/23 qua**. Hai container test đã được dọn sạch. Quy trình CI/publication của main được giữ nguyên; các kết quả cũ dưới đây là lịch sử trước hợp nhất.

**Kết quả cuối: 35/37 ca qua** trên bản production; 11/12 ca UI và 24/25 ca API bổ trợ. Build và TypeScript qua. Hai ca đỏ là quên mật khẩu (404) và kỳ vọng chặn tài khoản inactive đang chờ chốt chính sách. Lệnh test vẫn trả exit code 1.

Workspace mới ban đầu sạch và chưa có bộ E2E của workspace cũ. Đã khôi phục có chọn lọc runner, schema DDL và các test; không sao chép dữ liệu riêng hay các thay đổi curriculum cũ.

## Các bản sửa

| Vấn đề | Hành vi sau sửa | Kiểm chứng |
| --- | --- | --- |
| Đăng ký công khai nhận `code` do client gửi | Luôn tạo `STUDENT` | Thử ADMIN, SUPER_ADMIN, TEACHER, CENTER_ADMIN và SCHOOL_ADMIN; đăng nhập lại và đọc profile |
| Sửa hồ sơ tự đổi vai trò | Chỉ sửa các trường hồ sơ cho phép; không ghi/echo `code` | Thử năm vai trò; tên vẫn cập nhật được và vai trò vẫn STUDENT |
| Giáo viên vượt phạm vi lớp/đơn vị | Kiểm tra `class_teacher` và đơn vị thực của lớp | Cùng trường khác lớp, khác trường, giả mạo organizationId, quyền người quản lý đơn vị cha/con |
| Nhầm ID quan hệ với ID người dùng | `class_room.teacher_id` lưu `user_id` | Đẩy bộ đếm class_teacher lên 1000; tạo/đổi giáo viên và đối chiếu DB |
| Cập nhật lớp dùng cột không tồn tại | Ghi `modified_date`, `modified_by` theo schema | Giáo viên phụ trách và admin cập nhật được, thay đổi được đọc lại |
| Danh sách học sinh trả `u.*`, có mật khẩu | Chỉ trả trường cần cho danh sách lớp | API không có trường password; vẫn có tên, email, enrollment_id |
| Giao diện đóng form trước khi biết API có lưu thành công | Chỉ cập nhật màn hình sau khi lưu thành công; giữ bản nháp và báo lỗi khi bị từ chối | Test trình duyệt cập nhật thành công và lỗi 403 thật |

Phân quyền mới chỉ áp dụng cho các route quản lý lớp có guard trước đó (tạo, sửa, xóa, danh sách/thêm/xóa thành viên). Global admin giữ quyền toàn hệ thống. Quản trị đơn vị cần quyền ở cả nguồn và đích khi chuyển lớp. Giáo viên chỉ tạo lớp trong đơn vị có vai trò TEACHER, được tự gán làm người phụ trách, không tự chuyển đơn vị/người phụ trách.

Không sửa tự động dữ liệu `teacher_id` sai đã tồn tại. Guard dùng quan hệ `class_teacher` để tránh cấp quyền do hai ID vô tình trùng nhau; các bản ghi legacy không có quan hệ này cần được rà soát riêng.

## Kết quả các lượt chạy

| Run | Chế độ | Kết quả | Diễn giải |
| --- | --- | --- | --- |
| `e007089fe474e458` | Dev | 3 qua, 14 lỗi | Trước sửa; 10 test UI không chạy được vì thiếu Chromium. Bốn API đỏ gồm inactive, hai đường nâng quyền và sửa lớp ngoài phạm vi. Không coi đây là baseline UI. |
| `15f10c630d5b6717` | Production | 29 qua, 6 lỗi | Các test quyền mới phát hiện thêm SQL cập nhật lớp dùng sai tên cột. |
| `2caf3eae027f6fb2` | Production | 33 qua, 2 lỗi | Build và TypeScript qua. Các sửa backend vượt test; còn quên mật khẩu và quy định inactive. |
| `6b26a1c27bae5601` | Production | 34 qua, 3 lỗi | Thêm hai test UI sửa lớp; một test lỗi selector do trùng vùng `role=alert` của Next.js. Đã sửa selector. |
| `89bc22e35ffed4c3` | Production | **35 qua, 2 lỗi** | Lượt xác nhận cuối: cả lưu lớp thành công và giữ bản nháp khi bị 403 đều qua; build/TypeScript qua. |
| `0fb632e7783be343` | Production, hợp nhất main | **35 qua, 2 lỗi** | Chạy lại trên main mới với Playwright 1.65.0 và version FE 1.1.88 / BE 1.1.72; kết quả không phát sinh ca lỗi mới. |

Các báo cáo máy đọc nằm trong [runs](runs/). Container của các lượt trên đã được runner xác nhận dọn sạch.

## Còn mở

Đây là trạng thái tại đợt auth/lớp. Các mục 3–4 về quyền đọc lớp và mã lỗi chủ đề đã được xử lý trong [đợt học tập tiếp theo](LEARNING_ACCESS_REPORT.md); quyền người dùng và đề thi vẫn cần kiểm thử riêng.

1. **Quên mật khẩu:** form gọi `/auth/forgot-password` nhưng backend chưa có handler, trả 404. Cần triển khai luồng token hết hạn/dùng một lần và gửi email thống nhất với cơ chế tài khoản MySQL; trang reset hiện dùng Supabase. Chưa kiểm chứng gửi mail.
2. **Tài khoản inactive:** vẫn đăng nhập và dùng profile được. Test đang kỳ vọng chặn; đã hỏi người dùng chính sách và chưa có câu trả lời. Không tự thay đổi quy định này.
3. **Phạm vi kế tiếp:** quyền đọc danh sách/chi tiết lớp hiện chỉ yêu cầu đăng nhập; chưa đưa ra kết luận rằng việc lọc trên UI bảo vệ API. Các route người dùng, bài học và đề thi còn dùng middleware phân quyền cũ cần kiểm thử và xử lý riêng.
4. **Quan sát HTTP phụ:** khi giáo viên mở chi tiết lớp không được phân công, `GET /teaching-management/topics/classroom/:id` trả 500 dù service đã báo lỗi quyền 403. Controller chủ đề chưa giữ mã lỗi của service. Đây là lỗi được ghi trong `browser-observations`, chưa là một test assertion riêng; cần xử lý trong phần kiểm thử chủ đề/bài học tiếp theo. Không phát hiện lỗi JavaScript chưa được xử lý trong các luồng UI đã qua.

Phạm vi hiện tại là đăng nhập và quản lý lớp trên Chromium desktop, không phải xác nhận an toàn/toàn vẹn của toàn bộ ứng dụng.
