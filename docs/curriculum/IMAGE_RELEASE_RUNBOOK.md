# Phát hành image tự động và tùy chọn F1/F5

**Cập nhật 27/11/2026:** đã khôi phục luồng push `main` → kiểm thử → build/smoke → tự đẩy image lên Docker Hub. Các tag tương thích `latest`, phiên bản ứng dụng và SHA ngắn được cập nhật để nối lại đầu ra của pipeline cũ. Xem [hướng dẫn tự động và phạm vi commit](AUTOMATIC_IMAGE_PUBLICATION.md). Đây là thay đổi được yêu cầu sau F1/F5; không thay đổi code curriculum hoặc tự nạp dữ liệu RC1.

Phạm vi: build, kiểm chứng và phát hành image. Không deploy, migration, nhập/xuất bản học liệu hoặc bật AI. Thay đổi này bổ sung sau mốc G5C `86056cc`; không sửa runtime curriculum, package version hay manifest Kubernetes. Audit tại [RELEASE_AUDIT_G1_G5C.md](RELEASE_AUDIT_G1_G5C.md) và [checklist theo đợt](RELEASE_CHECKLIST_G1_G5C.md) vẫn là điều kiện triển khai ứng dụng.

## Hai workflow độc lập

| Workflow | Kích hoạt | Kết quả | Quyền |
|---|---|---|---|
| `VietSign CI - Build and Push` (`ci-cd.yml`) | Push/PR vào main, hoặc chạy thủ công | Tests, build và smoke image; main hiện hành tự push tag tương thích và lưu digest; PR chỉ kiểm thử/build | `contents: read`; secrets Docker Hub chỉ dùng ở bước publication trên main |
| `Publish verified images` (`publish-images.yml`) | Tùy chọn: chạy thủ công trên main, nhập CI run ID và SHA đầy đủ | Nạp đúng image đã kiểm thử; tag `sha-<40 ký tự>` và hồ sơ digest | `contents/actions: read`; credentials ở job dùng environment `image-release` |

Luồng tự động ghi lại `latest`, package version hiện tại `1.1.70`/`1.1.86` và SHA ngắn. Luồng thủ công tùy chọn chỉ ghi tag `sha-<40 ký tự>`, không sửa tag tương thích hay Kubernetes. Một lần push main xử lý HEAD của push, không tạo image riêng cho mọi commit trung gian. Cả hai luồng đều không có bước rollout pod hoặc thay đổi DB.

CI chặn publication nếu backend/schema tests có fail/skip/cancel/todo; kiểm lint curriculum, build webpack/typecheck và browser suite G1–G5C trước job images. MySQL/MinIO test chỉ được tạo trong runner GitHub-hosted, dữ liệu ở tmpfs và bị dừng cuối job; không lấy `.env` hay credentials ứng dụng. Browser/backend tests dùng fixture tổng hợp, không dùng workbook hoặc DB local của người phát triển.

Dockerfile dùng Node 22 Alpine; backend `npm ci --omit=dev`, chạy `node src/index.js` bằng user `node`, không nodemon. Frontend `npm ci --ignore-scripts` (tránh prepare/Husky trong Docker), build webpack và chạy standalone bằng user `nextjs`. Lockfiles không đổi. Kiểm thử image xác nhận module native backend và frontend HTTP hoạt động. Node 22 được chọn theo [lịch hỗ trợ Node.js](https://nodejs.org/en/about/previous-releases).

Build hiện chỉ hỗ trợ `linux/amd64`, tắt provenance tự sinh để giữ manifest một platform; không hỗ trợ phát hành manifest list/arm64. Base tag và Alpine packages có thể thay đổi giữa các lần build: lockfile không bảo đảm image bit-for-bit giống nhau. Vì vậy publication dùng lại artifact, tuyệt đối không build lại; SHA tag đã có bytes khác sẽ bị từ chối.

Docker context theo allowlist: không lấy `.env`, node_modules của máy, tests/outputs/backups và học liệu curriculum nháp local. Backend chỉ đóng gói `src` cùng dependencies production; frontend dùng source/public đã commit, loại `curriculum-media`, `curriculum-g2-fixtures` và preview local. Học liệu được duyệt sau này cần quy trình đóng gói riêng; không bỏ bộ lọc để đưa nháp lên image. Không coi allowlist là công cụ quét toàn bộ bí mật/nội dung cũ trong Git: vẫn phải review checkout được phát hành.

## Cấu hình quản trị cho luồng SHA bất biến thủ công (tùy chọn)

Các bước dưới đây chưa được thực hiện bởi commit này, cần hoàn tất trước khi sử dụng `Publish verified images`. Chúng không phải điều kiện của luồng tự động tương thích; luồng tự động dùng secrets Docker Hub cấp repository như trước, không yêu cầu environment `image-release` hoặc biến xác nhận immutable tags:

1. Tạo environment `image-release`; chỉ cho nhánh main, đặt người duyệt và ngăn tự duyệt/bypass theo khả năng gói GitHub. Đặt secrets `DOCKERHUB_USERNAME`, `DOCKERHUB_TOKEN` tại environment, giới hạn quyền ghi vào hai repository cần dùng; rà soát/xóa credentials publication cũ cấp repository nếu không còn cần. YAML đặt tên environment không tự tạo các luật bảo vệ. Xem [GitHub environments](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments).
2. Đặt environment variable `DOCKERHUB_NAMESPACE` đúng namespace sở hữu `vietsign-be` và `vietsign-fe` (không mặc định username chính là namespace).
3. Bật immutable tags cho cả hai repository Docker Hub, áp vào `^sha-[a-f0-9]{40}$` hoặc toàn bộ tag nếu phù hợp hiện trạng. Kiểm tra policy thực tế rồi mới đặt environment variable `IMMUTABLE_SHA_TAGS_CONFIRMED=true`. Biến này là xác nhận của người vận hành, **không phải kết quả script tự kiểm tra cấu hình registry**. Nếu registry/gói dịch vụ không hỗ trợ, không đặt biến để vượt chốt; cần đổi phương án trước. [Docker Hub immutable tags](https://docs.docker.com/docker-hub/repos/manage/hub-images/immutable-tags/).
4. Đặt branch protection/ruleset main, review thay đổi workflow/release scripts và required checks `verify`/`images` theo tên hiển thị thực tế. Rà soát automation/credentials bên ngoài repository và bảo toàn digest đang chạy trước mọi push/deploy về sau.
5. Xác nhận GitHub Actions/storage quota, khả năng lưu artifact trong 14 ngày, và nơi lưu hồ sơ release lâu dài. Thiết lập environment không có trong Git nên phải có bằng chứng kiểm tra riêng.

Preflight trong code và concurrency chỉ bảo vệ các lần chạy workflow này. Chúng không khóa tác nhân ghi registry bên ngoài; immutability tại registry mới ngăn cuộc đua ghi đè giữa bước kiểm tra và push.

## Chọn và phát hành ứng viên SHA bất biến thủ công

1. Sau khi được phép push, chờ CI của commit dự định phát hành hoàn tất. Ghi SHA đầy đủ, run ID, run attempt và kết quả `verify`/`images`. PR run, fork, nhánh khác, job skipped, artifact hết hạn hoặc attempt cũ đều không hợp lệ.
2. Review diff/code và phạm vi release. Artifact có tên `release-images-<SHA>-<run-id>-<attempt>`, gồm `backend.tar`, `frontend.tar`, `manifest.json`; lưu 14 ngày. Re-run CI cần **Re-run all jobs** để hai job và artifact cùng attempt; không ghép verify của attempt cũ với images mới.
3. Khi đã được giao phát hành, mở workflow `Publish verified images`, chọn main, nhập `ci_run_id` và `expected_sha` chính xác. Người duyệt environment kiểm SHA/run trước khi cho job tiếp tục. Publisher dùng scripts đã review ở main tại lần dispatch, source images thuộc run được chỉ định.
4. Publisher đối chiếu API GitHub: workflow, repository, main, event, commit, kết quả run/jobs, attempt và artifact. File ZIP được tải theo artifact ID, kiểm SHA-256 bằng digest GitHub **trước giải nén**. Kiểm tiếp manifest, checksum cả hai tar trước `docker load`, image ID, revision label, platform và non-root user.
5. Preflight cả hai SHA tag trước push. Chỉ `404 MANIFEST_UNKNOWN` được hiểu là tag chưa có; lỗi auth/quota/network/manifest không hỗ trợ làm job thất bại. Tag đã tồn tại với image ID khác bị từ chối. Tag trùng image ID được dùng lại. Sau push, đọc lại registry để xác nhận image ID và ghi content digest.
6. Chỉ hồ sơ `publication.json` có `status: complete` và đủ hai image mới được bàn giao cho bước deploy riêng. Hồ sơ ghi SHA, CI run/attempt, tag, image ID, digest và tham chiếu `namespace/repository@sha256:...`. Lưu artifact `publication-<run-id>-<attempt>` và step summary vào hồ sơ release lâu dài; retention mặc định 90 ngày, có thể bị giới hạn bởi policy tổ chức. Dùng [digest cố định khi triển khai/rollback](https://docs.docker.com/reference/cli/docker/image/pull/), không dùng tag mutable.

Không chạy lại workflow cũ tại cutoff G1–G5C để lấy image: workflow cũ có thể tự push tag version. Các cutoff trong checklist là mốc phạm vi kỹ thuật; chúng chưa có artifact từ cơ chế mới. Nếu cần phát hành cutoff cũ, phải chuẩn bị/review một commit ứng viên mang đúng code cutoff cùng pipeline an toàn và bộ kiểm thử phù hợp. Cơ chế hiện tại không tự cherry-pick, dựng lại hoặc phát hành các mốc đó.

## Thất bại và chạy lại

- Artifact hết hạn/mất hoặc hash sai: dừng. Không tự build trong publisher. Chạy CI mới khi được phép; nếu SHA tag đã xuất bản có bytes khác thì cần commit ứng viên mới, không xóa tag để vượt khóa.
- Hai repository không có giao dịch nguyên tử chung. Backend có thể đã push khi frontend lỗi. Job giữ hồ sơ `incomplete` cùng các digest đã xác nhận; không deploy cặp này. Lỗi trước khi tạo hồ sơ (kiểm CI/artifact/login) chỉ có log workflow.
- Sau khi xử lý nguyên nhân, retry publisher với **cùng run ID/SHA/artifact**: image giống nhau được reuse, image còn thiếu mới được push. Nếu push thành công nhưng lookup sau đó lỗi, registry có thể đã có tag dù hồ sơ chưa ghi; retry xác minh lại. Không xóa image/tag để rollback lỗi publication.
- Rollback ứng dụng là công việc riêng theo digest cũ và tương thích schema/data; tuyệt đối không rollback DB hoặc thay đổi publication học liệu từ workflow này.

## Bằng chứng kiểm tra local — 17/11/2026

Kiểm trên worktree tách từ `86056cc` cộng thay đổi F1/F5, giữ nguyên bản nháp và DB local:

- Release guard tests: 13/13 đạt, không skip; kiểm sai repo/branch/SHA/attempt, job skipped, checksum hỏng, traversal, non-root, lỗi registry, collision, partial publish và retry. Tất cả lookup/push trong unit tests được giả lập; không truy cập registry có xác thực hoặc push thật.
- Workflow syntax: actionlint 1.7.12 đạt; không chạy shellcheck/pyflakes trong kiểm tra này.
- Curriculum lint, build webpack trên host và TypeScript `--noEmit` đạt; Docker backend/frontend build production bằng lockfile và webpack đạt; smoke bằng `--network none` đạt. Backend smoke không khởi động entrypoint để tránh DB/storage side effects.
- Save → checksum manifest → load → kiểm image ID/revision/non-root của cả hai image đạt. Tag local dùng SHA nền chỉ để kiểm tra, không phải image đã phát hành của commit cuối.
- Không chạy lại backend/schema integration hoặc browser fixture cần ghi DB trong lượt này. Các bước đó bắt buộc trong CI trước khi có artifact đủ điều kiện; chưa có bằng chứng một GitHub CI run/publication thật của commit này.

F1/F5 đã có thay đổi trong code và kiểm tra local nêu trên; cấu hình GitHub/registry, CI online, quyền deploy, nội dung đã duyệt, các điều kiện F2/F3/F4/F6/F7 vẫn cần xử lý riêng. Đặc biệt giới hạn request editor F6 không được sửa trong commit phát hành image.
