# Khôi phục tự động phát hành image — 27/11/2026

Push vào `main` tự chạy kiểm thử, build và đẩy image backend/frontend lên Docker Hub. Thay đổi này nối lại đầu ra của workflow trước F1/F5 và giữ bộ kiểm thử đã bổ sung. Nó thay thế yêu cầu chạy publication thủ công cho luồng thông thường.

## Luồng thực thi

1. Job `verify`: cài dependency theo lockfile; chạy release guards, backend/schema tests không skip, lint, build/typecheck và browser tests G1–G5C. Dịch vụ DB/MinIO test được tạo riêng trên GitHub runner.
2. Job `images` chỉ chạy khi `verify` đạt: build image từ checkout sạch của commit, smoke test, lưu tar/checksum thành artifact.
3. Kiểm tra SHA mới nhất của `main` qua GitHub API. Nếu main đã tiến lên commit khác, bỏ qua publication của lần chạy cũ. Lỗi API làm bước thất bại, không đăng nhập/push registry.
4. Đăng nhập bằng secrets Docker Hub hiện có. Kiểm tra lại checksum và image identity của cả hai image, rồi tag/push chính các image đã build và smoke; không build lại khi publication.
5. Kiểm tra image ID/digest trên registry sau từng tag, lưu `automatic-publication.json` và artifact kết quả 90 ngày, rồi đăng xuất.

PR vẫn chạy kiểm thử/build, không đăng nhập hoặc đẩy image. Chạy thủ công `VietSign CI - Build and Push` trên main vẫn build/push như workflow cũ. Nhánh khác không được publication.

## Repository, secrets và tag

- Repo đích đang được main local theo dõi: `origin` → `fossbk/vietsign`. Remote `github-desktop-hphuc207` là repo khác, không mặc định coi là nguồn production.
- Dùng secrets `DOCKERHUB_USERNAME` và `DOCKERHUB_TOKEN` cấp repository/organization có quyền với repository này, giống luồng cũ.
- Namespace mặc định bằng `DOCKERHUB_USERNAME`; có thể đặt repository variable `DOCKERHUB_NAMESPACE` để dùng namespace khác. Biến rỗng sẽ dùng username.
- Backend: `<namespace>/vietsign-be:<7 ký tự SHA>`, `:v<backend/package.json.version>`, `:latest`.
- Frontend: `<namespace>/vietsign-fe:<7 ký tự SHA>`, `:v<frontend/package.json.version>`, `:latest`.
- Phiên bản ứng dụng giữ nguyên; manifests Kubernetes hiện tham chiếu `jin312/vietsign-be:v1.1.70` và `jin312/vietsign-fe:v1.1.86`. Namespace cần khớp registry đang dùng để hệ thống cũ nhận được image mới.

Các tag tương thích được phép ghi đè theo yêu cầu khôi phục luồng cũ. Registry không được khóa immutable toàn bộ các tag này. Luồng tự động không yêu cầu `IMMUTABLE_SHA_TAGS_CONFIRMED` hay environment `image-release`.

`Publish verified images` vẫn tồn tại như lựa chọn riêng để phát hành tag `sha-<40 ký tự>` có bảo vệ bất biến. Nó không phải bước bắt buộc tiếp theo của luồng tự động. Cấu hình và cách dùng ở [runbook F1/F5](IMAGE_RELEASE_RUNBOOK.md).

## Thứ tự và xử lý lỗi

Các lần CI cùng nhánh main dùng chung concurrency group và không hủy lần đang chạy khi có push mới; PR có thể hủy lần cũ. Kiểm tra main trước publication giúp bỏ qua candidate cũ đang chờ. Nếu main đổi ngay sau kiểm tra, lần đang publish được hoàn tất, sau đó candidate mới được xử lý; đây không phải khóa GitHub branch hoặc registry đối với các công cụ bên ngoài.

Backend và frontend không có giao dịch chung trên Docker Hub. Nếu một tag/image push lỗi, workflow thất bại và giữ hồ sơ các tag đã xác nhận với trạng thái `incomplete`. Kiểm tra artifact/log và trạng thái production trước khi thử lại. Chạy lại toàn workflow để bảo đảm kiểm thử/build của candidate đầy đủ; commit cũ đã bị main vượt qua sẽ không được tự publication.

Ghi lại digest đang chạy trước khi phát hành. Tag version/latest được ghi đè nên rollback phải dùng digest đã ghi nhận, không dựa vào cùng tên tag cũ. Rollout/rollback pod thực hiện qua hệ thống quản trị production hiện hữu; workflow này không thêm quyền hay lệnh Kubernetes.

## Phạm vi RC1 và các commit

Tách thay đổi thành các phần: công cụ publication cùng kiểm thử; nối workflow tự động; tài liệu vận hành. Chỉ stage các file thuộc các phần này. Các thay đổi curriculum local, fixture, nguồn Excel, ảnh/video, báo cáo và backup không nằm trong commit pipeline.

Push đầu nhánh cuối cùng sau khi đã có đủ các commit sẽ chạy workflow của đầu nhánh đó. Không push lần lượt các commit trung gian để phát hành từng phần; chúng không đại diện cho bộ cấu hình cuối cùng.

Push code không nạp gói nội dung RC1, không xóa lịch sử, không xuất bản bài học hoặc bật AI chấm chính thức. Bộ ảnh RC1 không nằm trong image frontend mặc định. Dùng [công cụ và hướng dẫn RC1](RC1_DEPLOY_PREPARATION.md) cho phương án ảnh và bước nạp dữ liệu có diff/backup riêng.

## Kiểm chứng trong lần sửa này

Release unit tests dùng Docker/registry giả lập để kiểm tra tag, main/PR, stale SHA, checksum lỗi, partial publication và registry mismatch. Actionlint kiểm tra cả hai workflow. Chưa chạy push registry, CI online, rollout hoặc thao tác DB; kết quả production được xác nhận sau lần phát hành thực tế.

## Kiểm tra lỗi CI và sửa dependency MinIO

Mở GitHub → Actions → `VietSign CI - Build and Push` → lần chạy lỗi → job `verify` → bước màu đỏ. Hoặc dùng CLI (thay RUN_ID bằng ID lần chạy):

```bash
gh run view RUN_ID --repo fossbk/vietsign --log-failed
gh run watch RUN_ID --repo fossbk/vietsign --exit-status
```

Lần chạy `46026968569` của commit `54eb331` dừng ở `Isolated test services`: Docker Hub trả `pull access denied` với `minio/minio:latest`. Chưa tới kiểm thử backend hay build/push image ứng dụng. Rerun nguyên cấu hình cũ không giải quyết dependency bị mất.

MinIO Community hiện [phân phối mã nguồn](https://github.com/minio/minio). CI thay image tải sẵn bằng build riêng từ [release chính thức RELEASE.2025-10-15T17-29-55Z](https://github.com/minio/minio/releases/tag/RELEASE.2025-10-15T17-29-55Z), cố định commit `9e49d5e7a648f00e26f2246f4dc28e6b07f8c84a` và digest image Go trong `scripts/release/minio/Dockerfile`. Go module checksum verification giữ mặc định; không dùng source `latest` hoặc image mirror bên thứ ba.

Image này chỉ dùng cho fixture CI, không push lên registry và không thay thế MinIO local/production. Container chạy user 65532, chỉ mở cổng loopback 33130, dữ liệu và thư mục tạm nằm trên tmpfs. Backend/frontend tiếp tục dùng cơ chế build/publish hiện có.

Nếu các bước sau thất bại, CI lưu log MySQL/MinIO tạm vào artifact `verification-<run-id>-<attempt>` trước khi dừng container. Không sửa secrets Docker Hub hoặc bỏ qua kiểm thử để xử lý lỗi tải image MinIO. Khi có commit sửa, push sẽ tạo lần CI mới; theo dõi lần mới đến khi cả `verify` và `images` hoàn tất.

Ki?m ch?ng b?n s?a MinIO tr?n local: build source th?nh c?ng; health, t?o bucket, upload, presigned download, HTTP Range v? cleanup ??t; backend/schema tr?n checkout s?ch v?i MySQL/MinIO t?m ??t **170/170, 0 skip**. Actionlint ??t. Hai container th? ?? ???c d?ng; kh?ng thay ??i d?ch v? ho?c DB ?ng d?ng.

## ??i chi?u image ID gi?a Docker classic v? containerd ? 28/11/2026

Run `46028901664` ?? qua to?n b? verify v? build/smoke image. Publication d?ng sau khi push tag backend `9f2d4a6`: inspect.Id tr?n runner l? manifest digest `16b492...`, trong khi registry tr? config digest `99e6e9...` ? tr??ng config.digest. Manifest digest th?c t? tr?n registry kh?p ch?nh x?c image ID ?? ki?m th?. C?c tag version/latest v?n gi? digest c? khi ??i chi?u sau l?i.

Validator d?ng chung cho hai publisher ch?p nh?n image ID kh?p ch?nh x?c config digest (Docker classic) ho?c manifest digest (containerd), v?n t? ch?i digest sai ??nh d?ng ho?c kh?ng kh?p c? hai. Kh?ng b? qua checksum, revision, platform ho?c non-root checks. Registry response v?n ph?i l? manifest single-platform. Ki?m th? release **23/23 ??t**, g?m t?i hi?n containerd ? c? publisher t? ??ng v? th? c?ng; d? li?u c?a l?n CI l?i ???c ??i chi?u read-only.

Tham kh?o c?u tr?c hai lo?i digest trong [Docker manifest](https://docs.docker.com/reference/cli/docker/manifest/) v? [th?o lu?n upstream v? image ID c?a containerd](https://github.com/moby/moby/discussions/53307).
