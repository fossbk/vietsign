# Đợt 4A — Quyền đề thi, nộp trắc nghiệm và chấm bài

Hoàn tất ngày 2026-12-03 trên nhánh `test/user-access`, nền commit `b5d7495`. Lượt cuối kiểm thử working tree trước commit; hash manifest bên dưới định danh mã nguồn đã chạy. Kết quả cuối **174/174 ca qua trên production build Webpack**, gồm 145 ca cũ và 29 ca mới; không skip hoặc expected-failure.

## Phạm vi đã kiểm chứng

Ứng dụng Next.js/Express thật, MySQL/MinIO/Mailpit tạm, Chromium desktop. Dữ liệu giả tạo riêng cho từng ca. Các API ứng dụng không mock; `config.js` được thay để trỏ đến môi trường tạm. Request XHR/fetch ra ngoài các origin tạm bị chặn và làm test thất bại.

| Nhóm mới | Kiểm tra |
| --- | --- |
| Quyền đọc | Danh sách, lọc lớp/người tạo/loại đề, thống kê; học sinh đã rời lớp; giáo viên được giao, quản trị trường/trung tâm và admin toàn hệ thống; đề riêng tư/công khai không gắn lớp. |
| Ngân hàng câu hỏi | Học sinh không đọc được đáp án qua endpoint khác; giáo viên chỉ CRUD trong phạm vi; bỏ qua creator giả mạo; giữ đúng đáp án khi cập nhật. |
| CRUD đề | Tạo/sửa/xóa đúng lớp; không chuyển hoặc chép câu hỏi ngoài quyền; từ chối không làm mất tên/mapping cũ; bảo vệ đề đã có bài nộp. |
| Nộp trắc nghiệm | Không giả mạo học sinh, điểm hoặc cờ đúng/sai; kiểm tra câu/đáp án thuộc đề, ID sai, câu trùng, một câu chọn quá nhiều đáp án; request đồng thời, retry và làm lại; migration chạy lặp. |
| Kết quả | Học sinh chỉ xem bài của mình; giáo viên đúng lớp được xem; tổng số/phân trang nhất quán; danh sách chỉ lấy điểm lần làm mới nhất, không lặp đề. |
| Chấm thực hành | Chỉ người quản lý đề được chấm; yêu cầu đúng attempt và mapping; không tạo bài làm giả; từ chối lần chấm cũ sau khi có bài nộp mới; dữ liệu sai không đổi điểm. |

29 ca mới gồm **26 API và 3 UI**. Ba hành trình trình duyệt:

1. Đăng nhập học sinh → làm câu một/nhiều đáp án → nộp được 10 điểm → danh sách → tải lại review với lựa chọn đã lưu → làm lại không chọn đáp án được 0 điểm → xem kết quả mới trong cùng phiên.
2. Mở URL đề của lớp khác → API 403, thông báo lỗi và không có câu hỏi/đáp án.
3. Giáo viên mở bài thực hành → chọn quyết định chấm → lưu đúng attempt → tải lại thấy quyết định và điểm được lưu trong DB.

**Fixture bài thực hành được tạo trực tiếp trong DB, không có video.** Ca chấm bài không chứng minh upload, MinIO hoặc AI hoạt động đúng.

## Lỗi và thay đổi

- Danh sách/chi tiết đề và kết quả trước đây không giới hạn đầy đủ theo lớp. Service mới áp dụng phạm vi hiện tại từ phiên đăng nhập cho đọc, ghi, thống kê, review và chấm điểm.
- Chi tiết đề trả cờ đáp án đúng và lời giải trước khi nộp; ngân hàng câu hỏi cũng mở cho học sinh. Dữ liệu đề của học sinh nay bỏ các trường này; review chỉ trả khi có bài làm và đúng quyền. Giáo viên quản lý đề vẫn có đáp án.
- Server vốn đã tính điểm trắc nghiệm; đợt này giữ thang 10, bổ sung validation nghiêm ngặt và bỏ việc giao diện tự tính điểm từ đáp án bị lộ. Lựa chọn dùng một state điều khiển; review giữ lựa chọn dạng mảng cho câu nhiều đáp án.
- Gửi đồng thời trước đây luôn tạo attempt mới. Bảng `exam_submission_request` lưu request ID và hash đáp án; khóa transaction theo đề đảm bảo retry cùng dữ liệu trả cùng attempt, dữ liệu khác cùng ID trả 409. ID mới cho phép làm lại. Tổng hợp điểm không tạo thêm dòng trùng khi hai request cạnh tranh.
- Bảo vệ lịch sử: đề có attempt không được xóa/đổi cấu trúc, lớp hoặc độ riêng tư; vẫn đổi tên được. Câu hỏi đang được đề tham chiếu không được sửa/xóa. Cần tạo câu mới hoặc gỡ tham chiếu của đề chưa có bài nộp trước khi sửa câu hỏi.
- API chấm bài trước đây cho người ngoài quyền ghi điểm và có thể tự tạo attempt nếu chưa nộp. Nay yêu cầu attempt có thật, ID từng dòng chấm và quyết định boolean đầy đủ; server tính điểm từ các quyết định, không tin tổng điểm gửi lên và không thay thời điểm nộp.
- Cache review có thời gian giữ mặc định 5 phút. Giao diện nay tách cache theo lần nộp, tải lại review khi mở và quay về đúng `/take-exam`.
- Khi kiểm tra Webpack, phát hiện URL API được giữ từ lúc nạp module, rơi về `localhost:8080`. Các request đăng nhập bằng tài khoản giả của lượt lỗi nhận 401. Đã dùng biến môi trường truy cập tĩnh để Next thay vào bundle và đọc cấu hình runtime tại thời điểm gửi request; thêm guard chống request API ngoài môi trường test. Lượt cuối không có request vi phạm guard.
- Sửa khai báo kiểu `unknown[]` trong test xác thực cũ để lệnh TypeScript độc lập chạy qua.

## Bằng chứng chạy

| Run | Chế độ | Kết quả và chẩn đoán |
| --- | --- | --- |
| [cb769091afbd643e](runs/cb769091afbd643e.json) | Dev/Turbopack | 1 qua, 12 lỗi; tái hiện quyền đọc/ghi, lộ đáp án, retry và chấm bài trước sửa. |
| [a0ece88b07c29825](runs/a0ece88b07c29825.json) | Dev/Turbopack | 13 API ban đầu qua sau sửa. |
| [730d834bae3dedf6](runs/730d834bae3dedf6.json) | Production/Turbopack | 24 qua, 2 timeout; điều kiện chờ trong test bỏ sót query string của API. |
| [2446ea5bdd0b847b](runs/2446ea5bdd0b847b.json) | Production/Turbopack | 27 qua, 2 lỗi; kiểm tra checkbox quá sớm và assertion sai nội dung thông báo từ chối. |
| [fd5a0cce7d76951f](runs/fd5a0cce7d76951f.json) | Production/Turbopack | 2 UI qua, 1 lỗi; trace cho thấy checkbox đã được chọn sau bước kiểm tra tức thời. Test chuyển sang click rồi chờ `toBeChecked`, giữ assertion trạng thái và persistence. |
| [a389cb94b3270a12](runs/a389cb94b3270a12.json) | Production/Webpack | 3 UI lỗi đăng nhập; tìm được lỗi cấu hình URL API mô tả ở trên. |
| [aada28e3ab3d5f14](runs/aada28e3ab3d5f14.json) | Production/Webpack | 3/3 UI qua, gồm làm lại và review trong cùng phiên. |
| [68c28be9a169fc94](runs/68c28be9a169fc94.json) | Production/Webpack | **174/174 qua: 144 API + 30 UI**, bao gồm toàn bộ 29 ca mới. |

Hai lượt `149bf73e634929ed` và `abcc2c0b6b413bd4` không chạy đến test vì lỗi xử lý URL font Google của Turbopack (`next/font/google queries have exactly one entry`). Cleanup đều đủ ba container. Runner bổ sung `--webpack` để kiểm chứng production bằng bundler khác; không đổi bundler mặc định của dự án và không tuyên bố lỗi Turbopack đã được sửa.

Lượt cuối exit code 0, production build và TypeScript qua. Lệnh độc lập `node frontend/node_modules/typescript/bin/tsc --noEmit --project frontend/tsconfig.json` qua. `node --test backend/tests/curriculum-editor-http.test.js` **11/11 qua**; đây là test middleware/editor dùng DB stub, không thay thế E2E MySQL.

Đối chiếu **507/507 file nguồn trong manifest khớp**, không có sửa nguồn sau lượt cuối. Hash manifest: `829dc358509c2b593abf3098f2890077d0fcf24bba70f6cf097486a066cfecc1`. Cleanup của lượt cuối xác nhận cả MySQL, MinIO và Mailpit đã xóa. Trace, fixture và log thô nằm trong thư mục Git bỏ qua; JSON trong `runs/` chỉ lưu metadata đã loại thông tin xác thực.

## Chạy lại và triển khai

```powershell
node scripts/e2e/run.cjs --webpack
node scripts/e2e/run.cjs --webpack exam-access.api.spec.ts exams.spec.ts
```

Áp dụng [migration request nộp bài](../../database/migrations/20261203_add_exam_submission_request.sql); service có khởi tạo bảng nếu thiếu. Test chạy migration hai lần và xác nhận không mất bản ghi retry. Xem [hợp đồng API trong backend README](../../backend/README.md#exam-submissions-and-grading).

Web gửi UUID mới cho mỗi lần làm; giữ ID khi retry. Client cũ không gửi `requestId` vẫn tạo attempt mới mỗi request để tương thích, nên **chưa có bảo đảm chống nộp trùng cho client đó**. Luồng chấm thực hành yêu cầu frontend/backend cập nhật cùng nhau vì bổ sung `attemptId` và ID dòng chấm.

## Đợt 4B và giới hạn còn lại

- **Ưu tiên tiếp theo: video thực hành.** Đọc mã còn thấy upload dùng bucket công khai, retry có thể ghi đè mapping của lần trước, validation/cleanup chưa nguyên tử và hàng đợi AI trong process. Cần test thực tế quyền đọc URL, hết quyền, giới hạn định dạng/kích thước/số file, nộp lại, lỗi MinIO và lỗi/timeout AI trước khi sửa trọn luồng.
- Đợt 4A chỉ thêm kiểm tra quyền trước tạo attempt thực hành và bảo vệ API đọc/chấm; **không biến URL video cũ thành riêng tư** và không chứng nhận upload/AI.
- `duration_minutes`, `total_points`, `passing_score` và mô tả vẫn chưa được lưu đầy đủ trong schema đề hiện tại; chưa kiểm chứng thời gian thi hoặc lịch mở/đóng đề. Review hiện lấy lần nộp mới nhất, chưa thêm màn hình chọn mọi lần làm.
- Chưa sửa điểm quiz/game do client gửi, các route học legacy, DB phụ curriculum, dữ liệu trùng có sẵn hoặc mọi đường ghi trực tiếp ngoài service đề thi.
- Chưa kiểm thử tải đồng thời ở quy mô lớn, mọi trình duyệt/mobile hoặc dữ liệu production. Kết quả này chỉ xác nhận các ca đã liệt kê.
