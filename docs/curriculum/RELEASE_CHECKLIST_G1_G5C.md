# Checklist triển khai từng đợt G1–G5C

Ngày lập: 17/11/2026. Chuỗi nguồn `b478dc8..86056cc` trên `main`. Báo cáo và các điểm cần xử lý: [RELEASE_AUDIT_G1_G5C.md](RELEASE_AUDIT_G1_G5C.md).

Đây là kế hoạch thao tác cho lần được giao triển khai sau. **Chưa push, deploy, áp migration, nhập/publish nội dung hay bật AI.** Các ô dưới đây để trống vì trạng thái môi trường đích chưa được xác minh. Không đánh dấu đạt dựa vào DB local. Checklist không phải script chạy liên tiếp 10 commit.

## Cổng chuẩn bị chung — hoàn thành trước mọi đợt

| Thông tin phải ghi | Giá trị hiện tại |
|---|---|
| Môi trường staging, URL và người phụ trách | Chưa xác minh |
| Production đang chạy commit/digest backend + frontend | Chưa xác minh |
| Cơ chế deploy/GitOps/tự động cập nhật image | Chưa xác minh; repo có build-and-push trên main |
| DB host/name/server UUID, phiên bản MySQL, M1–M4/journal | Chưa xác minh |
| Bucket mẫu/bài làm, quyền credentials, backup DB/storage/policy | Chưa xác minh |
| Phạm vi bài đang phục vụ học sinh và gói được duyệt | Chưa xác minh; chuỗi không kèm gói nội dung |
| TLS, proxy/body/video limits, thiết bị nghiệm thu | Chưa xác minh |
| Người duyệt kỹ thuật, nội dung, vận hành; cửa sổ bảo trì | Chưa xác nhận |

- [ ] Chốt các thông tin trên bằng bằng chứng từ môi trường đích. Chưa có quyền truy cập thì ghi thiếu, không đoán.
- [ ] Giải quyết F1: build từng cutoff cần dùng, tag/digest bất biến, bảo toàn digest bản đang chạy; hiểu push main có thể ghi đè tag version hiện hành.
- [ ] Dùng checkout sạch tại đúng cutoff; không build từ working tree local đầy đủ. Đối chiếu file Git/artifact để không mang theo Excel/ảnh nháp/outputs/env/backup.
- [ ] Build và smoke test bằng image thực tế, đúng Node/dependency/runtime command của pipeline; lưu commit, digest, checksum migration và báo cáo test. CI hiện chưa tự chạy toàn bộ tests.
- [ ] Chốt phạm vi mở cho người dùng. Deploy code ≠ nạp nội dung ≠ xuất bản ≠ bật AI. Các thao tác dữ liệu và cấp quyền học cần lệnh/phạm vi riêng.
- [ ] Giữ `CURRICULUM_AI_WORKER_ENABLED=false`; xác minh cấu hình thực thi, không chỉ giá trị trong file.
- [ ] Chốt tiêu chí dừng và rollback tương thích trước cutover; không dựa vào tag mutable làm bản phục hồi.

## Quy tắc lặp lại cho mỗi đợt

- [ ] Ghi current SHA/digest → cutoff dự kiến, diff code/schema/data và phạm vi tài khoản/bài ảnh hưởng. Nếu môi trường đã vượt cutoff hoặc đã có dữ liệu phase sau thì không hạ cấp chỉ để đi theo bảng.
- [ ] Với thay đổi DB/storage policy: đối chiếu target, journal và schema; phối hợp writer; backup + checksum + kiểm restore cách ly; chụp baseline phiên bản, attempts, answers, clip, nhận xét, scope và audit đang có.
- [ ] Kiểm thử staging trên bản sao phù hợp/quyền test. Không chạy suite tạo fixture vào server ứng dụng; các biến test chỉ dùng disposable DB/MinIO.
- [ ] Khi được giao áp dụng: chạy riêng phần còn thiếu đúng diff, lưu kết quả; đối chiếu lại baseline trước mở ghi. DDL MySQL có thể đã commit từng statement khi lỗi.
- [ ] Nghiệm thu UI/API bằng student, teacher đúng/sai lớp và admin; kiểm lỗi, request trùng, history, AI/publication. Backend/frontend phải khớp mốc.
- [ ] Lưu bằng chứng đạt và người xác nhận, quan sát lưu lượng/error/storage theo ngưỡng đã chốt cho môi trường; rồi mới quyết định sang đợt sau. Chưa có ngưỡng chung được duyệt trong tài liệu này.

## Đợt 1 — M1, cutoff `4c41386`

- [ ] Kiểm hai prerequisite `20260918_add_curriculum_activities_and_games.sql` và `20261011_add_curriculum_video_ai_queue.sql` đã áp đúng. Nếu thiếu/sai, lập diff riêng; các file cũ có UPDATE/DELETE, không chạy lại mặc định.
- [ ] Diff M1 chỉ thêm sáu bảng và bốn cột cùng ràng buộc vào `curriculum_game_progress`; đối chiếu FK type/collation/index.
- [ ] Áp `20261109_curriculum_m1.sql` đúng một lần sau backup/journal. Nếu đã đúng thì bỏ qua; nếu một phần thì xử lý theo schema thực tế, không chạy nguyên file với chế độ bỏ qua lỗi.
- [ ] Cột cũ/lịch sử/điểm/ID giữ nguyên; legacy có nhãn `legacy_unverified`, link mới null; bảng mới rỗng trước khi runtime bắt đầu ghi. Không có nội dung tự published.
- [ ] Nghiệm thu ứng dụng cũ vẫn đọc/ghi tương thích. Lưu bằng chứng schema và lịch sử.

Rollback: giữ schema M1; không DROP hoặc đổi nhãn để làm ứng dụng chạy. Theo [M1_SCHEMA_ROLLOUT.md](M1_SCHEMA_ROLLOUT.md). Commit này không đòi đổi runtime, nhưng push có backend test trong diff vẫn có thể kích hoạt pipeline image hiện tại.

## Đợt 2 — Sửa định danh ký hiệu, cutoff `39a4bfc`

- [ ] Đưa helper/service backend cùng nhau; không cần migration mới. Ghi rõ đây là thay đổi AI practice chung, không chỉ curriculum.
- [ ] Nghiệm thu ca/cà/cá, o/ô/ơ, d/đ, NFC, nhãn số và ID chưa tra được; `is_match` upstream không ghi đè phép so tên.
- [ ] Kiểm API và bản ghi mới thống nhất, lịch sử cũ không bị tính lại; xác minh mapping tên model/vocabulary của target.

Rollback riêng được nhưng khôi phục phép so bỏ dấu cũ; dừng chức năng bị ảnh hưởng nếu cần, giữ lịch sử. Không bật worker hoặc công nhận chấm AI. Xem [AI_SIGN_MATCHING.md](AI_SIGN_MATCHING.md).

## Đợt 3 — Runtime G1, cutoff `93a189c`

- [ ] M1 đúng; lập ma trận bài currently-used → published version/config v1/asset đã duyệt. Chưa có nội dung hợp lệ thì chưa thay luồng học sinh production.
- [ ] Chốt cách chuyển client cũ: submit/upload curriculum cũ sẽ 410. Triển khai frontend/backend cùng đợt, quản lý cửa sổ phiên cũ.
- [ ] Backup policy và kiểm bucket mẫu/bài làm riêng biệt; credential đủ quyền startup policy và streaming private; storage lỗi thì backend chưa nhận traffic.
- [ ] Kiểm tạo attempt, đáp án do server xác nhận, retry cùng ID, nộp/lịch sử; teacher xem nháp, student bị chặn nháp; vé clip/range, khác owner/lớp bị từ chối.
- [ ] Kết quả xem thẻ không thành điểm kỹ năng; recording chờ nhận xét; AI job mới không được tạo.

Khuyến nghị chuẩn bị **G1 + G2 cùng một đợt runtime tại cutoff `379888c`** nếu gói mục tiêu là v2. Chỉ dừng ở G1 khi dữ liệu thực tế v1 và đã nghiệm thu. Không đưa G1 lên DB đã dùng v2. Rollback trước G1 có rủi ro quyền clip/submit cũ; ưu tiên bảo trì và sửa tiến. Xem [G1_RUNTIME_ROLLOUT.md](G1_RUNTIME_ROLLOUT.md).

## Đợt 4 — Trò chơi G2, cutoff `379888c`

- [ ] Giữ toàn bộ kiểm tra G1; cài Ajv/dependencies theo lockfile; không chạy SQL mới hoặc lặp M1.
- [ ] Nghiệm thu cả attempt v1 đã lưu và game v2: thẻ, ghép, quiz, đếm, xếp thứ tự, phân loại, memory, recording; mở lượt, đáp án, retry/reload và media thiếu.
- [ ] Khóa session G1/pending event vẫn khôi phục; điểm/sao/completion đúng phân loại; AI giữ tắt.
- [ ] Không đưa thư mục fixture preview hoặc ảnh nháp local vào `public` khi build.

Rollback: không về G1 khi v2 đã được sử dụng; giữ DB/snapshot/clip, bảo trì đường ghi bị lỗi và dùng bản tương thích. Xem [G2_GAME_RUNTIME_ROLLOUT.md](G2_GAME_RUNTIME_ROLLOUT.md).

## Đợt 5 — Công cụ G3A/G3B, cutoff `3cc1842`

- [ ] Xác nhận mục tiêu chỉ phát hành công cụ; không có migration hoặc content import tự động.
- [ ] Khi được giao chuẩn bị nội dung riêng: đối chiếu workbook/media/approval, checksum gói và loại ảnh sai; không dùng fixture tổng hợp làm dữ liệu học.
- [ ] Kiểm B1–B5/33 hoạt động có sẵn với ID đúng; G3B cần đúng gói G3A và trạng thái DB tương ứng. Nếu thiếu B1–B5, cần kế hoạch bootstrap riêng, không chạy seed tùy ý.
- [ ] Dùng validate/plan offline; snapshot chỉ đọc target khi được giao. Chuẩn bị runner áp có target UUID, backup, reviewed diff, dedicated connection, journal/report nếu cần nhập sau này.
- [ ] Nếu DB đã lên phase sau, runner phải tính thêm writer/history M2–M4; không dùng báo cáo/script local cũ để áp vào target mới.

Rollback công cụ không xóa nội dung. Rollback một lần import chỉ qua report đã hash và còn khớp state; archive/deactivate theo hợp đồng, giữ attempts/history. Không có publish CLI trong đợt này. Xem [G3_IMPORT_TOOLING.md](G3_IMPORT_TOOLING.md).

## Đợt 6 — G4A/G4B, cutoff `d680f04`

- [ ] Diff/backup rồi áp M2 nếu thiếu: `curriculum_class_practice`, `curriculum_attempt_class`, `curriculum_item_review`, `curriculum_resubmission`. Kiểm FK user/class/version và thành viên lớp.
- [ ] Có gói recording đủ cấu trúc để giao nháp theo phạm vi được giao; thiếu nội dung thì chỉ test synthetic trên staging cách ly.
- [ ] Giáo viên giao → học sinh quay/gửi/thay clip/nộp → giáo viên xem/nhận xét → học sinh làm lại đúng mục. Kiểm idempotency, xung đột nhận xét, quyền clip sau thu hồi quyền lớp.
- [ ] Video nháp IndexedDB giữ đúng attempt, pending/finalize không mất; dữ liệu browser không bị xóa khi cập nhật ứng dụng.
- [ ] D08 tự học vẫn chờ chốt; nhận xét nháp không tạo điểm/sao/hoàn thành chính thức. Nghiệm thu HTTPS/camera thiết bị thật theo nhóm đại diện.

Rollback: dừng assignment/review mới, giữ M2/clip/lượt và dùng bản có thể phục vụ lịch sử cần giữ; không coi quay về UI trước G4 là bảo đảm mọi bài lớp vẫn dùng được. Xem [G4AB_CLASS_PRACTICE_ROLLOUT.md](G4AB_CLASS_PRACTICE_ROLLOUT.md).

## Đợt 7 — G4C, cutoff `4db11b6`

- [ ] M1/M2 đúng; diff/backup rồi áp M3 nếu thiếu: `curriculum_learning_group`, `curriculum_group_activity`, `curriculum_group_practice_scope`.
- [ ] Triển khai code không tự tạo nhóm. Gói bốn nhóm/16 phương án phải được xử lý riêng; D07 giữ nháp, không tự chọn phương án chuẩn.
- [ ] Giao toàn bộ/đúng vai, thiếu hoặc sửa scope bị chặn; mục thiếu vai không đủ điều kiện giao thử.
- [ ] Quay/nhận xét/nộp lại một vai vẫn thấy đầy đủ ngữ cảnh; snapshot, task IDs và vai cũ không đổi; counts của bài từ không bị cộng các phương án C/H.
- [ ] Chưa có mẫu câu/hội thoại được xác minh thì giữ thiếu; importer ban đầu không nhận playable media/asset mới cho nhóm.

Rollback: dừng giao nhóm mới, giữ M3/scope/history; bản trước G4C có thể không hiển thị đủ ngữ cảnh nên không hạ cấp khi còn cần phục vụ bài nhóm. Xem [G4C_GROUP_RUNTIME_ROLLOUT.md](G4C_GROUP_RUNTIME_ROLLOUT.md).

## Đợt 8 — G5A, cutoff `2d7345e`

- [ ] Không SQL mới; đủ prerequisites trước đó. Kiểm học tiếp ưu tiên bài lớp/yêu cầu làm lại.
- [ ] Personal attempt cũ và assignment ghim version vẫn mở đúng snapshot khi có draft mới; chỉ đổi lượt khi người học chủ động và không còn pending/clip chưa gửi.
- [ ] Tiến độ tính theo scope thực tế, không đếm trùng lần giao/lần nộp; không lộ đáp án qua nhãn mục kế tiếp.
- [ ] Khôi phục clip nháp cùng browser/device, không thấy dữ liệu người khác; bộ lọc/bài mở/scroll theo tài khoản; lỗi tải có thử lại.

Rollback code cùng backend/frontend; giữ browser storage, M1–M3 và mọi lịch sử. Xem [G5A_LEARNING_PROGRESS_ROLLOUT.md](G5A_LEARNING_PROGRESS_ROLLOUT.md).

## Đợt 9 — G5B, cutoff `f6cdf24`

- [ ] M3 có trước khi dùng editor kể cả chỉ đọc; M4 sau diff/backup thêm riêng `curriculum_editor_change`. M4 thiếu thì save 503; M3 thiếu không phải chế độ editor read-only được hỗ trợ.
- [ ] Chốt F6: request JSON thực tế nằm trong giới hạn route/proxy, hoặc sửa có test production middleware trước khi mở cho bản nháp lớn.
- [ ] Admin lưu, teacher chỉ xem/đối chiếu, student bị từ chối; thu hồi role có hiệu lực ở server.
- [ ] Reason → review diff → save tạo một version + một audit; mất phản hồi/retry không nhân đôi; sửa sau review/token hết hạn/stale head/media drift phải kiểm tra lại.
- [ ] Khôi phục tạo version mới; audit failure rollback cả version; bài lớp/lượt/vai/clip/nhận xét cũ không đổi; D07/D08/AI/publication giữ nguyên.
- [ ] Preview không tạo attempt/assignment/result; mapping media đúng item/nghĩa/vai, thiếu giữ thiếu. Nghiệm thu qua entrypoint và reverse proxy thật của staging, không chỉ helper test 600 KB.

Rollback: dừng ghi editor, giữ M4/version/audit và quay về app tương thích; không xóa ledger hoặc rerun import để ép về bản nguồn. Xem [G5B_DRAFT_EDITOR_ROLLOUT.md](G5B_DRAFT_EDITOR_ROLLOUT.md).

## Đợt 10 — G5C, cutoff `86056cc`

- [ ] Không migration/import. Dùng đúng runtime và tests tích lũy, giữ sửa các phase trước.
- [ ] Đối chiếu chi tiết bài/counts/quyền trước–sau với dữ liệu staging; đo latency/error/query trên workload tương đương. Số đo fixture 5→3 query không phải SLA production.
- [ ] Đóng/mở request chậm vẫn một request, bài khác tải độc lập, lỗi có retry; không tràn ngang trên viewport đại diện và test thiết bị thật riêng.
- [ ] Nghiệm thu nối toàn luồng giao → nộp → nhận xét → biên tập draft mới → nộp lại → học tiếp, giữ version/vai gốc.
- [ ] Bàn giao [G5C_OPERATIONS.md](G5C_OPERATIONS.md), hồ sơ artifact/backup/rollback, người trực và các quyết định còn chờ.

Rollback matching code về G5B được sau kiểm tra tương thích; không có schema G5C để đảo ngược. Xem [G5C_PERFORMANCE_ROLLOUT.md](G5C_PERFORMANCE_ROLLOUT.md).

## Điều kiện dừng và công việc tiếp theo

Dừng đợt đang làm nếu target/hash/schema không khớp, baseline lịch sử thay đổi không giải thích được, mất quyền clip, student vào nháp ngoài assignment, submit tin điểm client, phát sinh publication/AI chính thức ngoài phạm vi, hoặc chưa có bản rollback tương thích. Giữ bằng chứng và backup; không chạy SQL/xóa lịch sử để ép hệ thống khớp kế hoạch.

Sau G5C, công việc tiếp theo là chốt nội dung/học liệu/chính sách với khách hàng, quy trình nhập/xuất bản được giao riêng, nghiệm thu thiết bị thật và kế hoạch phát hành cụ thể. Không cần tạo thêm phase kỹ thuật chỉ vì chuỗi commit đã hết. Trước mắt cần giải quyết F1 và xác minh môi trường đích; các sửa CI/image/F6 nếu được giao sẽ là commit riêng, không sửa lại lịch sử G1–G5C.
