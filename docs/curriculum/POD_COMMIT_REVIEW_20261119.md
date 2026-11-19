# Phân loại thay đổi và gói commit ngày 19/11/2026

Mốc rà soát: `main` tại `eef3a3c69074009a2d12c16243371440f1453651`. Phạm vi là tách commit phục vụ quy trình phát hành; chưa push, build/publish container image, deploy pod, sửa DB ứng dụng hoặc xuất bản học liệu.

## Các commit được chọn

| Thứ tự | Commit | Nội dung | Ảnh hưởng dữ liệu |
| --- | --- | --- | --- |
| 1 | `6554203` | Chặn endpoint nhận xét cũ ghi đè bài quay đã gắn attempt/version; kiểm tra quyền trước khi đọc metadata, trả 410 để dùng luồng nhận xét theo từng mục. | Không migration/import; bài legacy chưa có attempt vẫn hoạt động. |
| 2 | `76a66d7` | Giáo viên xem nháp cá nhân G3A/G3B/G4C có thể chuyển lượt để kiểm tra học liệu và đọc thông báo cần duyệt. Server cấp quyền vào snapshot mới; bài trong lớp và bài xuất bản vẫn giữ khóa lượt. | Giữ nguyên version và attempt cũ; snapshot mới chỉ được tạo khi người dùng bắt đầu lượt mới. |
| 3 | Commit tài liệu này | Danh sách phân loại từng file và checklist phát hành. | Không có tác động runtime/DB. |

Hai commit code dựa trên chuỗi G1–G5C và các bản sửa F1/F5/F6 đã có ở mốc trên. Không cherry-pick vào phiên bản nền cũ chưa có các phụ thuộc này. Các commit không mang theo dữ liệu B1–B10 hoặc bộ ảnh/video local.

## Phân loại 406 file tại thời điểm bắt đầu

Có 59 file tracked bị sửa và 347 file untracked. [CSV phân loại từng file](POD_FILE_CLASSIFICATION_20261119.csv) ghi đường dẫn, trạng thái ban đầu, quyết định và lý do.

| Nhóm | Số file | Cách xử lý |
| --- | ---: | --- |
| A — Tách phần cần thiết | 6 | Chọn từng thay đổi trên nền HEAD sạch, thêm hai file kiểm thử mới. Không commit nguyên bản file local. |
| B — Giữ code đã commit | 23 | Giữ bảo vệ đã có ở HEAD; chưa nhận các diff trộn fixture, thay đổi cũ hoặc chỉ đổi thứ tự export. |
| C — Học liệu và hồ sơ duyệt | 246 | Giữ local; ảnh, package, manifest và quyết định nội dung cần quy trình phát hành riêng. |
| D — Kiểm thử và vận hành local | 106 | Giữ local; dùng test tổng hợp độc lập đã commit để kiểm chứng bản phát hành. |
| E — Công cụ/phạm vi riêng | 25 | Tách sang đợt rà soát riêng: parser Excel, E2E toàn web, recovery encoding, kế hoạch. |

CSV chỉ phân loại các đường dẫn Git đang báo thay đổi. Các nguồn Excel, thư mục ảnh gốc, `outputs/`, backup và file môi trường đã bị ignore không nằm trong 406 file và không được thêm vào commit.

## Vì sao không commit toàn bộ file đang sửa

Một số bản local có trước các sửa lỗi trong lịch sử Git. Đưa nguyên file lên sẽ bỏ bảo vệ mới:

- `backend/src/index.js`: mất giới hạn HTTP/startup của F6 và thay đổi trạng thái mặc định của AI worker.
- Content/Rounds/Learning services: có diff làm lộ nhãn đáp án hoặc khôi phục cách tính điểm/sao cho thao tác xem thẻ.
- Editor/Import services: có diff bỏ khóa, giới hạn hoặc kiểm tra bảo toàn lịch sử.
- Player và hook lưu lượt: bản local trộn luồng thử nghiệm với thành phần dùng chung và cơ chế lưu trạng thái đã được sửa.
- Nhiều test/config local yêu cầu package học liệu chưa được phát hành. Giữ test sạch tại HEAD để CI không phụ thuộc DB và tệp trên máy cá nhân.

Các file local được giữ nguyên byte. Vì vậy GitHub Desktop vẫn có thể báo nhiều file thay đổi sau khi tạo commit. Không dùng `git add .`, `git commit -a`, `git reset --hard` hoặc build image từ thư mục làm việc còn trộn các bản local này.

## Kiểm thử bản code đã tách

Kiểm thử trên worktree sạch từ mốc HEAD; chỉ nối thư mục dependency hiện có, không chép `.env` ứng dụng:

- Backend: **156/156 pass, 0 fail, 0 skipped**; gồm kiểm tra phân quyền, giữ khóa lượt trong lớp, giữ phiên bản/lịch sử và nhận xét bài quay legacy.
- Release guards: **13/13 pass, 0 skipped**; báo cáo TAP được kiểm tra bằng `scripts/release/check-test-report.cjs`.
- Playwright G1/G2/G4AB/G4C/G5A/G5B/G5C: **57/57 pass** trên bản Next production build, gồm ca chuyển lượt xem nháp mới, phục hồi phiên, phản hồi bài quay và editor.
- Next build webpack, TypeScript `--noEmit`, ESLint phạm vi curriculum/E2E/config và `git diff --check`: đạt.

MySQL/MinIO dùng cho test được tạo riêng, cổng 33129/33130 và dữ liệu tạm trong container; không kết nối DB ứng dụng local. Test không xác nhận tính đúng đắn chuyên môn của học liệu hay cấu hình production. CI vẫn cần chạy lại với dependency từ lockfile trên môi trường phát hành sạch.

## Checklist cho đợt phát hành sau khi được yêu cầu

1. Chọn commit cuối của chuỗi này trong checkout sạch; xác nhận `git status --porcelain` trống và chứa đầy đủ chuỗi G1–G5C/F1/F5/F6. Không sao chép thư mục local vào build context.
2. Chạy CI từ lockfile và quy trình image an toàn trong [release audit](RELEASE_AUDIT_G1_G5C.md); giữ tag/digest bất biến và digest phiên bản trước để rollback. Commit local chưa phát hành image và chưa cập nhật pod.
3. Trước rollout, kiểm tra read-only schema/migration nền M1–M4, cấu hình môi trường và quyền truy cập kho media của môi trường đích. Hai bản vá này không bổ sung migration; thiếu migration nền phải được xử lý theo checklist riêng có diff/backup trước thay đổi DB.
4. Tách gói học liệu B1–B10 khỏi gói code. Chỉ phát hành nội dung/media đã được duyệt; giữ nháp các quyết định đang chờ và giữ AI chấm chính thức tắt. Code mới không tự đưa dữ liệu local lên pod.
5. Trên môi trường kiểm thử được phép triển khai: giáo viên mở lượt xem nháp mới và chuyển lượt; học sinh trong lớp vẫn phải đạt điều kiện mở khóa; endpoint nhận xét cũ trả 410 với bài quay có phiên bản; luồng nhận xét từng mục và bài legacy vẫn hoạt động. Lượt cũ tiếp tục dùng snapshot cũ.
6. Khi được phép rollout: ghi nhận image digest, kiểm tra health/log và các luồng trên; rollback về digest trước nếu có lỗi. Hai commit mới không yêu cầu rollback dữ liệu.

Tham khảo thêm [hướng dẫn vận hành G5C đã commit](G5C_OPERATIONS.md). Tài liệu và CSV này là ảnh chụp phân loại tại mốc rà soát, không phải xác nhận rằng toàn bộ nội dung đã sẵn sàng xuất bản.
