# Rà soát chuỗi commit G1–G5C

Ngày rà soát: 17/11/2026. Nhánh `main`; điểm gốc `b478dc8`, điểm cuối `86056ccc234eb2b8854eebbc04723ed6ce121f53`. Đây là rà soát repository để chuẩn bị triển khai, **chưa phải chấp thuận phát hành**. Checklist theo đợt ở [RELEASE_CHECKLIST_G1_G5C.md](RELEASE_CHECKLIST_G1_G5C.md).

## Kết luận

Chuỗi có 10 commit liên tiếp, đúng quan hệ cha–con, thay đổi tổng cộng 129 đường dẫn riêng biệt. Có thể dùng các mốc commit làm điểm đóng gói kỹ thuật. Chưa đủ bằng chứng để đưa thẳng lên production: chưa xác minh phiên bản/schema/dữ liệu môi trường đích, chưa nghiệm thu image đúng pipeline, nội dung chưa được đóng gói/phê duyệt và thiết bị thật chưa được nghiệm thu.

Các commit không chứa gói workbook-derived G3A/G3B/G4C, thư mục ảnh curriculum local, Excel, outputs, script áp DB local hoặc file `.env` mới trong phạm vi chuỗi. Fixture tổng hợp nằm trong tests/e2e, không phải gói học liệu được phép nhập. Kết luận này nói về thay đổi `b478dc8..86056cc`; không phải tuyên bố toàn bộ lịch sử repository không có seed, cấu hình phát triển hoặc dữ liệu cũ.

Working tree đang chứa bản local đầy đủ và nhiều khác biệt so với commit đã kiểm thử, kể cả những đoạn cũ có thể hoàn nguyên sửa lỗi trong chuỗi. **Không dùng thư mục đang làm việc làm nguồn build production hoặc chạy `git add .`.** Đóng gói từ checkout sạch tại commit đã chọn, cài dependencies theo lockfile và ghi nhận digest image thực tế.

## Ma trận commit và phụ thuộc

| Thứ tự | Commit | Phase / phạm vi | File đổi | Điều kiện chính |
|---|---|---|---:|---|
| 1 | `4c41386` | G1/M1: schema phiên bản/lượt làm bài | 3 | Hai migration curriculum/AI queue cũ đã được đối chiếu; M1 áp riêng sau diff/backup |
| 2 | `39a4bfc` | G1: giữ dấu/định danh ký hiệu khi so khớp AI practice | 4 | Không cần M1 để chạy logic này; có tác động AI practice chung ngoài B1–B10 |
| 3 | `93a189c` | G1: runtime v1, server xác nhận kết quả, clip riêng tư | 33 | M1, cấu hình MinIO, frontend/backend đồng bộ; nội dung published hợp lệ để học sinh mở |
| 4 | `379888c` | G2: compiler/runtime v2, trò chơi theo lượt | 23 | G1/M1, Ajv theo lockfile; không có SQL mới |
| 5 | `3cc1842` | G3A/G3B: công cụ nhập nháp B1–B10 | 8 | G2/M1; gói nguồn bên ngoài được rà soát; không có apply CLI production |
| 6 | `d680f04` | G4A/G4B: quay nháp, bài lớp, nhận xét/nộp lại | 31 | G1–G3, M2 trước mở bài lớp; HTTPS/camera và storage riêng tư |
| 7 | `4db11b6` | G4C: bốn nhóm C/H và phạm vi vai | 26 | G4AB/M2, M3; gói nhóm tách riêng, D07 chưa chốt vẫn nháp |
| 8 | `2d7345e` | G5A: học tiếp, tiến độ, trạng thái danh mục | 22 | Chuỗi trước; đầy đủ M1–M3 cho trải nghiệm lớp/nhóm; không có SQL mới |
| 9 | `f6cdf24` | G5B: editor, validation/diff, nhật ký | 19 | M1–M3 để đọc editor, M4 để lưu; giới hạn HTTP cần đối chiếu theo phát hiện F6 |
| 10 | `86056cc` | G5C: tối ưu tải bài, nghiệm thu, vận hành | 9 | G5B; không migration/import; không thêm quyền publish/AI |

Số file là theo từng commit nên có file được tính ở nhiều đợt. G4A/G4B đã gộp trong một commit. G3A/G3B chỉ là công cụ trong một commit; không có commit nội dung B1–B10 để tự đưa bài lên môi trường đích. Các commit phụ thuộc nên được phát hành như các mốc tích lũy, không chọn riêng commit G5 rồi giả định độc lập.

## Phát hiện cần xử lý hoặc xác minh trước phát hành

### F1 — Cao: push main có thể thay thế image mà môi trường đang tham chiếu

`.github/workflows/ci-cd.yml:4–11,53–85` chạy khi push main chạm backend/frontend/k8s/workflow, build và push cả hai image với `latest`, version từ package và short SHA. Backend/frontend vẫn giữ `1.1.70`/`1.1.86` từ điểm gốc tới G5C. `k8s/backend-deployment.yaml` và `k8s/frontend-deployment.yaml` đang tham chiếu đúng hai tag version đó với `imagePullPolicy: Always`.

Vì vậy push các commit có thể ghi đè tag cũ; pod được tạo lại sau đó có thể lấy image mới dù chưa sửa manifest. Workflow được đọc không có bước deploy Kubernetes, nên chưa kết luận push sẽ tự rollout ngay hoặc biết automation ngoài repository. Push một lần chứa cả chuỗi thường build HEAD của push, **không tạo lần lượt image cho từng commit trung gian**.

Trước push/release: người phụ trách xác minh automation thật, dùng tag/digest bất biến cho từng mốc, giữ digest bản đang chạy và kiểm soát việc ghi đè tag. Rà soát quyền phát hành image như một bước riêng; không coi push chỉ là sao lưu code.

### F2 — Cao: runtime mới có thể làm nội dung đang học chuyển sang “đang biên soạn”

`G1_RUNTIME_ROLLOUT.md` và runtime tại `93a189c` xác nhận: học sinh chỉ mở bản published hợp lệ thuộc bài ready; submit/upload curriculum kiểu cũ trả 410. Code không tạo published versions hay tự công nhận dữ liệu legacy. Runtime dùng chung cho curriculum, không chỉ B1–B10.

Trước cutover: lập danh sách bài hiện đang phục vụ học sinh, published version, config runtime, hash và asset approvals; nghiệm thu cả client cũ đang mở. Nếu chưa có gói được duyệt và quy trình đưa vào học, chỉ staging/thử nháp trong phạm vi được giao hoặc giữ luồng học sinh ở chế độ bảo trì. Không đổi cờ approval/publication để né điều kiện này. Đây là điều kiện nghiệp vụ bắt buộc, không giải quyết bằng commit thêm tài liệu.

### F3 — Cao: migrations/import không tự chạy và không có runner production hoàn chỉnh

M1 thêm sáu bảng và ALTER bảng lịch sử; chạy lại toàn file có thể lỗi trùng cột. M2/M3/M4 dùng CREATE IF NOT EXISTS nhưng không sửa bảng sai schema. Hai migration cũ prerequisite của M1 có UPDATE/DELETE, không được chạy lại như lệnh setup vô hại.

Workflow CI không áp schema. G3 CLI chỉ có validate/snapshot/plan; apply/rollback là service API, chưa có runner production quản lý target/backup/journal. G3A cần sẵn đúng B1–B5/33 hoạt động; G3B cần gói G3A đúng checksum. G4C có importer riêng nhưng không có production apply CLI. Gói nguồn và media không nằm trong chuỗi.

Cần kiểm target/schema/journal, diff, backup có kiểm khả năng restore và kế hoạch nhập được giao riêng. Không chạy `npm run seed:curriculum`, toàn thư mục migration hoặc script `*_local.cjs` để làm các bài tự xuất hiện. Không rerun source imports qua các phiên bản đã biên tập mới.

### F4 — Cao: MinIO và rollback có tác động tới quyền clip thực tế

`backend/src/index.js:116–140` đợi `initMinio()` trước khi listen. `backend/src/utils/minio.js` có thao tác tạo bucket/set policy khi startup: bucket bài làm riêng tư và Deny prefix clip lịch sử trong bucket cũ. Không thể coi khởi động backend là thao tác chỉ đọc.

Trước release cần sao lưu policy, xác minh bucket mẫu/bài làm khác nhau, quyền credentials thực tế, vé xem/range và quyền cùng/khác lớp. Các manifest hiện chưa khai báo readiness/liveness probe; cần xác minh cơ chế điều phối thực tế và chỉ mở lưu lượng sau kiểm tra HTTP/storage thành công. `CURRICULUM_AI_WORKER_ENABLED` phải đặt rõ `false`.

Không rollback mù về trước G1 vì có thể khôi phục submit tin điểm client hoặc quyền clip cũ. Không rollback về G1/v1 khi đã có config/attempt v2; không xóa version/attempt để ép tương thích. Giữ dữ liệu và chặn đường ghi liên quan trong khi sửa tiến khi chưa có bản rollback tương thích.

### F5 — Trung bình: pipeline build chưa tương đương bộ kiểm thử đã ghi nhận

Workflow hiện không chạy test backend, migration, browser hoặc lint trước push image. Backend Dockerfile dùng `npm install`, cài nodemon global và chạy `npm run dev`; không có backend `.dockerignore` được track. Frontend Dockerfile dùng `npm ci`, build mặc định và copy `public`; `.dockerignore` không loại mọi dữ liệu curriculum local hoặc mọi file env. Các file này có từ baseline, không được sửa trong G1–G5C.

Các lần nghiệm thu đã ghi nhận dùng Next build `--webpack`; Dockerfile gọi `npm run build` mặc định. Node kiểm tra trên máy rà soát là v22.20.0, còn image dùng Node 20 Alpine. Chưa build/chạy image production trong lượt rà soát này, không suy ra image chắc chắn lỗi hoặc chắc chắn đạt từ khác biệt đó.

Trước release: build checkout sạch đúng SHA bằng pipeline dự kiến, kiểm provenance/digest và nội dung image, kiểm dependency/lockfile, runtime command, startup và smoke test bằng đúng image. Không chuyển thư mục dirty thành Docker build context: `COPY . .` có thể lấy file ngoài Git. Với nguồn đã có bí mật từ baseline, dùng quy trình quản lý bí mật riêng; phạm vi quét đường dẫn mới không chứng minh toàn repo sạch bí mật.

### F6 — Trung bình, ảnh hưởng G5B: giới hạn JSON production và test editor lệch nhau

`backend/src/index.js:22` dùng `express.json()` không chỉ định limit. Body parser đang cài đặt có default `100kb`. `curriculumEditorialValidation.service.js:4` kiểm cấu hình tới 512000 ký tự; `backend/tests/helpers/g5bBrowserServer.cjs` dùng `express.json({limit:'600kb'})`.

Đã thử parser cách ly với cùng JSON body 120022 byte: cấu hình production-default trả **413**, cấu hình fixture trả **200**. Không load entrypoint ứng dụng, không gọi service DB/MinIO, không có ghi DB. Phép thử chứng minh chênh lệch HTTP, không khẳng định mọi cấu hình B1–B10 hiện tại đều vượt giới hạn.

Trước mở editor cho gói lớn: đo kích thước byte của request thực tế (cả envelope), chốt giới hạn thống nhất theo route/reverse proxy/validator và thêm test qua middleware production. Tạm chỉ nghiệm thu gói nằm dưới giới hạn thực tế nếu chưa sửa. Không tăng global limit hoặc sửa code trong phạm vi lượt rà soát này. Khác biệt byte/ký tự UTF-8 cũng cần tính khi chốt giới hạn.

### F7 — Chưa xác minh: trạng thái production, staging và nghiệm thu nội dung/thiết bị

Chưa có bằng chứng trực tiếp về digest/commit đang chạy, M1–M4 đã áp tới đâu, journal, backup/restore, nội dung published, proxy limit, TLS, camera thiết bị thật hay automation ngoài repository. Mọi checkbox môi trường đích phải được đánh dấu theo bằng chứng mới; không lấy DB local hoặc test fixture thay thế.

## Việc đã kiểm tra trong lượt rà soát

- Đọc trực tiếp Git objects của chuỗi, so cha–con, đếm file và rà danh sách đường dẫn thay đổi; không lấy bản working tree cũ làm code phát hành.
- Quét static relative `require()` của backend curriculum runtime và các file backend/src JS/CJS thay đổi tại mỗi mốc: không thấy đích thiếu trong tree. Không bao gồm mọi dynamic import, alias frontend, package resolution hoặc dependency môi trường; không thay thế build/runtime test.
- Đối chiếu dependencies/devDependencies của package.json với khai báo gốc trong package-lock.json cho cả backend/frontend tại đủ 10 cutoff: khớp. Không thực hiện npm install hoặc thay dependencies trong lượt audit.
- Đọc migration, CLI importer, runtime startup/storage, tài liệu rollout, CI, Dockerfiles và Kubernetes manifests. Phát hiện F1/F4/F5 phản ánh code được track, không chứng minh manifest đó đang được dùng trên cluster.
- Đối chiếu bằng chứng kiểm thử đã có của các snapshot: G5C ghi nhận 136 backend/56 browser, G5C backend và G5A browser được kiểm lại sau sửa cuối, build/TypeScript/lint qua. Đây là kết quả lượt trước, **không phải đã chạy lại toàn bộ trong audit này**.
- Chỉ thực hiện thêm probe HTTP parser không DB để xác minh F6. Không chạy suite tạo DB fixture, không khởi động backend chính, không gọi app DB, MinIO hoặc Kubernetes, không fetch/push, không deploy.
- HEAD vẫn là `86056cc`, index rỗng; 1207 file có sẵn trong tập tracked/non-ignored untracked được đối chiếu hash và giữ nguyên. Chỉ thêm hai tài liệu audit/checklist ngoài các file audit trong thư mục ignored `.local-backups`; không sửa học liệu, workbook, cấu hình hoặc source local.

## Quyết định đề xuất

Cho phép tiếp tục **chuẩn bị staging và gói phát hành có kiểm soát**, chưa xác nhận production-ready. Ưu tiên xử lý F1, kiểm trạng thái môi trường F7, lập phương án nội dung/cutover F2, rồi kiểm schema/storage/image F3–F5. F6 cần chốt trước nghiệm thu editor với request lớn. Chỉ sau đó mới xin lệnh cho đúng đợt có target, diff, backup và kết quả nghiệm thu cụ thể.
