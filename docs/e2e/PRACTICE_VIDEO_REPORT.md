# Đợt 4B — Upload, bảo vệ video thực hành và lỗi AI

Ngày: 2026-12-03. Nhánh: `test/user-access`, nền commit `5d3cef4`. Phạm vi gồm bài thi thực hành; không thay đổi cách tính điểm hoặc quyền của chương trình curriculum.

## Bằng chứng và trạng thái kiểm tra

- Trước sửa: run [`993ac3d1e8cd4de5`](runs/993ac3d1e8cd4de5.json), 5 ca thất bại và 1 ca qua. Tái hiện nhận mapping thiếu/sai, lưu file giả video, đọc video không đăng nhập, retry tạo nhiều attempt và nộp mới làm mất mapping cũ.
- Lượt production cuối: [`700c96ae714abd41`](runs/700c96ae714abd41.json), **206/206 ca qua trên Webpack**, gồm 173 API và 33 UI; không skip/retry. Hồi quy đủ 174 ca trước đó và 32 ca mới.
- Manifest 521 file khớp hoàn toàn mã nguồn cuối; SHA-256 manifest: `1094ee986005e3051c252d0684c59fcfc0217f63f3af7d8eac168db544d22185`. Ba container đã được dọn, không còn file upload tạm hoặc tiến trình worker/fault server của runner.
- Bộ test mới gồm 29 ca API và 3 hành trình Chromium. Express, MySQL, MinIO và SMTP capture chạy thật trong môi trường tạm; HTTP AI được thay bằng dịch vụ giả lập cục bộ. Có FFmpeg chuyển WebM sang MP4 thật.
- TypeScript và 11 kiểm tra HTTP curriculum hiện có đã qua. Không chạy bộ backend test chung có thể trỏ tới cơ sở dữ liệu ngoài fixture.

## Lỗi đã sửa

| Nhóm | Hành vi trước sửa | Hành vi sau sửa và bằng chứng |
| --- | --- | --- |
| Liên kết upload | Có thể đoán ID từ tên file hoặc lưu file không có mapping hợp lệ | Bắt buộc ID từ vựng tường minh, thuộc đề, không trùng, khớp số file; VIDEO-01/06/20 |
| Nội dung và giới hạn | Tin MIME/đuôi tên file, không kiểm tra video thực | Kiểm tra magic bytes và FFprobe: có packet video, kích thước, thời lượng; giới hạn từng file/số file/tổng byte; VIDEO-02/13/20/25/26/27 |
| Retry và lịch sử | Retry tạo thêm attempt; nộp mới sửa mapping cũ | Request ID + hash nội dung, khóa giao dịch và mapping riêng theo attempt; lô 12 request đồng thời vượt kích thước pool vẫn kết thúc; VIDEO-04/05/12/24 |
| Lưu dở dang | File và DB có thể lệch khi một phần lô lỗi | Intent bền vững, rollback toàn lô, dọn file sau lỗi và phục hồi cleanup sau lỗi xóa; VIDEO-14/15/21 |
| Video riêng tư | URL MinIO công khai được trả thẳng cho frontend | Bucket riêng, vé theo mapping và phiên, kiểm tra lại quyền ở mỗi lần đọc, Range/no-store/nosniff; VIDEO-03/07–11 |
| Video cũ | URL đã phát hành vẫn công khai dù thêm auth cho API | Migration có dry run, copy kiểm tra hash, chuyển mapping, chặn rồi xóa object cũ; alias API cũng bị chặn; VIDEO-19/23 |
| AI lỗi/restart | Queue trong bộ nhớ; timeout không hủy tác vụ; lỗi một model và kết quả muộn khó kiểm soát | Job riêng từng model trong DB, lease và token chống ghi muộn, abort request/chuyển đổi, tối đa ba lần thử, lỗi chung dễ hiểu; VIDEO-16–18/22 |
| Giao diện | Không có ID retry ổn định; xem URL trực tiếp; kết quả AI không tự cập nhật | Giữ video trên trang khi lỗi, retry cùng ID, vé mới khi mở video, polling không xóa lựa chọn giáo viên, yêu cầu tải lại nếu có attempt mới; VIDEO-UI-01–03 |

SDK MinIO trước đây tự retry HTTP 503 đến mười lần với thời gian chờ tăng dần trong khi giữ giao dịch SQL. Transport mới hủy request quá hạn và trả lỗi tạm thời sớm để rollback; retry thuộc yêu cầu người dùng hoặc worker bền vững. Intent được tạo trước khi giữ connection giao dịch, tránh chờ lồng nhau làm hết pool khi nhiều upload cùng lúc.

Đã bỏ queue AI và các hàm ghi video cũ không còn được gọi. Đồng thời sửa initializer bảng retry trắc nghiệm của 4A để DDL nằm trong `src`: image Docker backend không chứa đường dẫn `database/migrations` ở root repository.

## Ma trận kiểm tra

- Quyền: chủ bài, giáo viên được giao, quản trị đúng phạm vi; từ chối học sinh khác, giáo viên không được giao, người khác lớp, người đã rời lớp và khách.
- Vé xem: sai chữ ký, sai purpose, sai mapping, hết hạn, logout, credential version đổi, tài khoản inactive và enrollment bị thu hồi. Không dùng vé video như access token.
- Upload: WebM và MP4 thật, MIME generic hợp lệ, giả HTML/truncated bytes, từ vựng thiếu/sai/trùng, lô có file thứ hai hỏng, file >10 MB, >50 file, tổng >50 MB, video >60 giây, ngắt kết nối giữa chừng, retry khác nội dung và retry đồng thời.
- Lưu trữ: lỗi sau object đầu, lỗi xóa khi rollback, khôi phục cleanup, private URL, range/suffix range/range sai, video cũ và public sample độc lập.
- AI: cả hai model thành công, HTTP 503, JSON 200 sai hợp đồng, kết nối treo, số lần thử hữu hạn, worker bị dừng/khởi động lại, lease cuối hết hạn, kết quả muộn không ghi đè lease mới hoặc attempt mới, điểm giáo viên giữ nguyên.
- Browser: camera giả của Chromium tạo MediaRecorder thật; preview → upload lỗi → retry → giáo viên phát video thật → AI cập nhật → lưu điểm → reload. Có hành trình AI thất bại vẫn chấm được và attempt mới chặn lưu nhầm bài cũ.

Test restart dùng tiến trình worker độc lập và dữ liệu job thật. Deadline lease được đưa về quá khứ trong DB fixture để kiểm tra phục hồi mà không phải đợi thời gian lease production. Test chống kết quả muộn gọi lại thao tác hoàn tất với lease cũ sau khi worker mới đã hoàn tất.

## Triển khai và giới hạn

Xem [hướng dẫn backend](../../backend/README.md#practice-video-upload-private-playback-and-ai-4b) và [migration](../../database/migrations/20261203_add_exam_practice_media.sql). Frontend/backend phải triển khai cùng hợp đồng vé xem mới. FFmpeg/FFprobe cần sẵn trên máy chạy backend; Dockerfile hiện có đã cài FFmpeg.

**Video cũ trên production chỉ được thu hồi URL công khai sau khi chạy migration thành công.** Trong lượt làm việc này chỉ chạy migration trên MinIO/MySQL tạm. Công cụ không tải URL ở origin ngoài cấu hình; object thiếu, đường dẫn không nhận diện hoặc cleanup lỗi được báo bằng exit code 1. Cần xử lý hết `blocked`/`cleanupPending` trong cửa sổ bảo trì trước khi mở lại traffic. Không chạy hai migration đồng thời.

Máy Windows dùng bản portable FFmpeg/FFprobe 9.1 tại thư mục bị Git bỏ qua. Nguồn tải được dẫn từ [FFmpeg Downloads](https://www.ffmpeg.org/download.html) tới [Gyan builds](https://www.gyan.dev/ffmpeg/builds/); SHA-256 archive đã đối chiếu: `b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd`. Runner ghi phiên bản binary và dừng nếu không chạy được công cụ.

Không đánh giá độ chính xác của AI thật, camera vật lý, Safari/mobile, tải lớn hoặc dữ liệu production. Bản quay được giữ khi retry trong trang hiện tại; chưa có lưu nháp qua reload/đóng trình duyệt. Client cũ không gửi `requestId` vẫn tạo attempt mới mỗi request. Các route curriculum giữ cơ chế media riêng và chưa được coi là có toàn bộ bảo vệ phiên mới của bài thi thực hành.

## Chạy lại

```powershell
node scripts/e2e/run.cjs --webpack
node scripts/e2e/run.cjs --dev --webpack practice-video
node scripts/e2e/summarize.cjs <runId>
node frontend/node_modules/typescript/bin/tsc --noEmit --project frontend/tsconfig.json
node --test backend/tests/curriculum-editor-http.test.js
```

Log/trace có thể chứa token fixture và chỉ nằm ở thư mục bị Git bỏ qua. Báo cáo JSON trong `docs/e2e/runs` chỉ chứa tên test, kết quả, hash nguồn và trạng thái cleanup.
