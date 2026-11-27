# Chuẩn bị triển khai RC1 B1–B5

Đã bổ sung công cụ vận hành và kiểm thử trên code nền `99717bf89f1376b89576bd0d7ec7cd3a9b731014`. Không sửa gói nội dung RC1 đã chốt, không áp vào DB local ứng dụng/production, không push hoặc rollout. Bộ công cụ được tách thành commit riêng cùng kiểm thử và hướng dẫn này. Công cụ dùng dependency backend từ lockfile, không cần dependency mới.

## Gói đã kiểm tra

- Release: `demo-b1-b5-20261127-rc1`.
- SHA-256 của ZIP: `04153d4ffb0c7a882f8a17da85302f7e359cbeb0ab29fd0301e6f5e4b0151c27`.
- SHA-256 của `checksums.json` sau giải nén: `5762721f231003ad2731d8fe09475ce9ba6e5ae42890762a42d76f663891e37f`.
- 5 bài, 33 hoạt động; 70 ảnh đóng gói, trong đó 63 URL được cấu hình hiện tại dùng; 29 URL video bên ngoài. Các thiếu hụt, nháp và AI tắt được giữ nguyên.

Hash checksum phải lấy từ bản chốt tin cậy này. Không tính một hash mới từ gói vừa sửa rồi coi đó là cùng RC1. CLI không chạy `verify.py` hay bất kỳ script nào trong gói.

## CLI và luồng vận hành

Entrypoint: `node scripts/curriculum-release/cli.cjs`. Các lệnh là `verify`, `plan`, `backup`, `apply`, `media-stage`, `media-check`. Mỗi tùy chọn nhận một giá trị. CLI không đọc `.env`, không tự seed/migrate, không tự publish, không xóa lịch sử. Các output không được tồn tại trước để tránh ghi đè bằng chứng của lần chạy cũ.

Ví dụ dưới dùng PowerShell. `$Bundle` trỏ tới thư mục đã giải nén chứa `manifest.json` và `checksums.json`; không trỏ tới file ZIP. Chạy bằng checkout sạch có các công cụ mới này và backend dependencies đã cài từ lockfile.

```powershell
$Bundle = 'D:/release/demo-b1-b5-20261127-rc1'
$BundleHash = '5762721f231003ad2731d8fe09475ce9ba6e5ae42890762a42d76f663891e37f'
node scripts/curriculum-release/cli.cjs verify --bundle $Bundle --checksums-sha256 $BundleHash
```

Chuẩn bị `target.json` từ thông tin môi trường đích do người vận hành xác nhận. Lấy UUID bằng truy vấn chỉ đọc `SELECT DATABASE(), @@server_uuid`; không sao chép UUID local.

```json
{
  "environment": "staging",
  "host": "staging-db.example.internal",
  "port": 3306,
  "database": "vietsign_staging",
  "serverUuid": "UUID_THAT_CUA_DB_STAGING"
}
```

Kết nối đặt qua `CURRICULUM_RELEASE_DB_URL` trong môi trường tiến trình, cấp bằng trình quản lý bí mật, không lưu vào Git hay shell history. URL phải khớp host/port/database trong target. Nếu dùng TLS, đặt `CURRICULUM_RELEASE_TLS_CA` tới file CA; kết nối Node xác minh certificate và mysqldump dùng `VERIFY_IDENTITY`. Có thể dùng SSH tunnel do người vận hành quản lý. Không đặt password trong target/plan/manifest.

Lệnh plan chỉ dùng SELECT và transaction read-only:

```powershell
node scripts/curriculum-release/cli.cjs plan --bundle $Bundle --checksums-sha256 $BundleHash --target target.json --out rc1-plan.json
```

Đọc cả `rc1-plan.json` và `rc1-plan.json.md`. JSON chứa before/after metadata, cấu hình thay đổi, mapping, số bản thêm/tái sử dụng và `planHash`. Đối chiếu phạm vi 33 mã T của B1–B5. Không đưa plan lên public vì có đáp án. Mọi thay đổi nội dung/schema sau plan làm apply bị từ chối; cần tạo và duyệt plan mới.

Các điều kiện dừng gồm: target/UUID sai; DB local ứng dụng tại localhost:3308; schema nền thiếu; bài ready hoặc activity có version published; bản nháp mới hơn/đã biên tập; trùng định danh; nghĩa/source của item xung đột; checksum gói sai. Không tự sửa các xung đột này để tiếp tục nạp.

## Backup, restore thử và apply

Chỉ thực hiện khi đã có lệnh triển khai cho đúng môi trường. Đưa luồng ghi curriculum/editor về maintenance trước backup/apply. Khóa importer không thay thế maintenance ứng dụng. Công cụ khóa content khi apply và recheck toàn bộ plan trong transaction.

```powershell
$PlanHash = 'HASH_DA_DUYET_TU_RC1_PLAN'
node scripts/curriculum-release/cli.cjs backup --bundle $Bundle --checksums-sha256 $BundleHash --target target.json --plan rc1-plan.json --expected-plan-hash $PlanHash --confirm-maintenance vietsign_staging --out rc1-backup.json
```

Máy vận hành cần `mysqldump` tương thích MySQL trên PATH; có thể chỉ rõ `--mysqldump PATH`. Lệnh tạo `rc1-backup.json.sql` và receipt checksum/target/plan. DB không được thay đổi khi backup. Backup có thể chứa dữ liệu người dùng: lưu riêng với quyền hạn chế, không commit hoặc đưa vào thư mục media.

Khôi phục dump vào **DB cô lập khác**, tuyệt đối không restore đè DB đang dùng. Kiểm tra schema, nội dung và lịch sử. Dùng `importer.readState()` + `importer.hash()` trong công cụ mới để so hash nội dung DB khôi phục với `stateHash` của plan; chỉ sau khi thực sự kiểm tra mới ghi `restore-proof.json`:

```json
{
  "status": "verified",
  "backupSha256": "HASH_FILE_SQL_TRONG_RECEIPT",
  "restoredContentStateHash": "STATE_HASH_DA_DO_TREN_DB_KHOI_PHUC",
  "checkedAt": "THOI_DIEM_KIEM_TRA_ISO",
  "isolatedRestoreTarget": "TEN_DB_KHOI_PHUC_TAM"
}
```

Đây là chứng cứ do người vận hành tạo sau restore; CLI kiểm tra sự khớp checksum/target/state, không thể xác thực độc lập lời khai trong một JSON tùy ý. Không điền placeholder thành `verified` nếu chưa khôi phục và đo hash. Kiểm thử tự động đã thực hiện restore thật vào DB khác trước apply.

```powershell
node scripts/curriculum-release/cli.cjs apply --bundle $Bundle --checksums-sha256 $BundleHash --target target.json --plan rc1-plan.json --expected-plan-hash $PlanHash --confirm-maintenance vietsign_staging --backup rc1-backup.json --restore-report restore-proof.json --out rc1-applied.json
```

Kết quả: tạo bài/hoạt động còn thiếu hoặc giữ ID hiện có; thêm immutable draft versions, ánh xạ asset IDs, giữ item/asset/version cũ và mọi bảng lịch sử/nhóm. Không hạ trạng thái item đã approved. Lượt học và bài lớp cũ giữ version cũ. Chạy plan sau apply phải báo không còn phiên bản/metadata cần thêm. Không chạy lại plan cũ; lần kiểm tra tiếp theo luôn tạo plan mới.

`*.pending.json` được ghi trước transaction. Nếu tiến trình bị ngắt sau commit nhưng trước khi ghi receipt cuối, không kết luận transaction chưa chạy: đọc DB, tạo dry-run mới và đối chiếu version hashes trước khi xử lý. Khi lỗi giữa transaction, toàn bộ ghi dữ liệu được rollback; auto-increment có thể có khoảng trống, đó không phải mất dữ liệu. Không có lệnh rollback phá hủy nội dung/lịch sử sau khi đã sử dụng; ưu tiên sửa bằng bản nháp mới hoặc khôi phục theo quy trình maintenance đã duyệt.

## Phương án phục vụ ảnh

Chọn image Nginx riêng chỉ chứa ảnh RC1 và cấu hình chỉ phục vụ đúng đường dẫn. Không đổi URL trong content. Cách này tránh đưa package đáp án hoặc hồ sơ duyệt vào image frontend, và giải quyết `.dockerignore` hiện loại `public/curriculum-media/`.

```powershell
node scripts/curriculum-release/cli.cjs media-stage --bundle $Bundle --checksums-sha256 $BundleHash --out media-rc1
docker build --build-arg NGINX_IMAGE=nginx@sha256:8eb04fe3b385090e9aa02961f77398ad09b6bf33ab07f6669a5bb7acce22c0d3 --tag vietsign-rc1-media:rc1 media-rc1
```

Đã build và chạy image ảnh trên máy local, cổng thử 33133; chưa push. `NGINX_IMAGE` bắt buộc truyền rõ; Docker có thể cảnh báo ARG không có mặc định, cố ý không dùng tag latest ngầm. Khi phát hành phải dùng registry/digest thực tế đã kiểm thử, không lấy image ID local làm registry digest.

Trên staging/pod, dùng Service riêng và reverse proxy cùng origin, giữ nguyên path. Route `/curriculum-media/g3a/` tới service ảnh. Với `/A-Z/*.webp` và `/1-9/*.webp`, chỉ route **các URL có trong `media/images.json`**; không route toàn bộ hai prefix vì các phần khác của web còn dùng ảnh ngoài RC1. Các path còn lại vẫn tới frontend hiện hành. Service ảnh trả 404 cho URL không nằm trong gói, tắt directory listing, cache 5 phút; không đặt cache immutable dài cho đường dẫn chữ/số có thể thay đổi ở gói sau.

Image thử chạy với filesystem read-only và tmpfs cho `/var/cache/nginx`, `/var/run`. Khi triển khai thật, bổ sung health/readiness `/healthz`, resources và policy theo cluster. Chưa sinh manifest áp thẳng cluster vì chưa có namespace, registry, ingress controller và cơ chế routing đích; áp dụng nhầm cấu hình có thể làm hỏng ảnh của phần web khác.

Sau khi routing sẵn sàng, kiểm tra bằng origin web đích:

```powershell
node scripts/curriculum-release/cli.cjs media-check --bundle $Bundle --checksums-sha256 $BundleHash --base-url https://demo.example.internal --out rc1-media-http.json
```

Phải đạt đủ 70 ảnh, đúng Content-Type và SHA-256. Đặc biệt kiểm tra các trang chữ cái/số ngoài curriculum vẫn hoạt động. Video là URL bên ngoài, không tải vào image này; thử lại 29 video trên staging và các thiết bị demo.

## Kiểm thử đã thực hiện

- Bộ synthetic + hồi quy import G3A/G3B: **36/36 pass, 0 skipped**.
- Gói RC1 thật trên DB cô lập: **12/12 pass, 0 skipped**. Bao gồm nạp mới, nâng cấp từ B1 legacy có lịch sử, backup/restore thật, CLI apply, chạy lặp, stale plan, sai target, schema thiếu, nội dung published/ready, và bản nháp đã biên tập.
- Chèn lỗi ngay trước thêm version: các item/asset/lesson/activity vừa tạo đều rollback; lịch sử ngoài phạm vi giữ nguyên.
- Image ảnh: **70/70 HTTP đúng checksum**; private/unknown paths đều 404.
- Schema kiểm tra cấu trúc tối thiểu/index và fingerprint; không thay cho đối chiếu toàn bộ schema production, các migration journal và nghiệm thu ứng dụng thực tế.

Bằng chứng tại `outputs/rc1-deploy-preparation-20261127/`. Test chỉ dùng container MySQL tạm cổng 33129 và Nginx tạm cổng 33133, không dùng DB ứng dụng cổng 3308. Bộ test tự tạo/xóa DB có prefix ngẫu nhiên; các container test được dọn sau nghiệm thu.

## Việc cần làm tiếp

Xác định staging target/namespace/ingress/registry, rồi chạy plan bằng tài khoản đọc. Sau khi có diff cụ thể, backup/restore và lệnh áp staging, mới chạy apply. Nghiệm thu UI 33 hoạt động và ảnh/video bằng image ứng dụng mới nhất, rồi chuẩn bị rollout production riêng. Bước chuẩn bị này không thay thế nghiệm thu staging hoặc cấp quyền thay đổi production.

Lần rà soát trước commit chưa xác định được staging: máy không có Kubernetes context, `KUBECONFIG` và `CURRICULUM_RELEASE_DB_URL` chưa được thiết lập; repository chỉ có manifest chung và ví dụ staging. Không dùng địa chỉ MySQL/service của manifest chung làm staging mặc định. Chưa tạo diff trên DB staging thật và chưa liên hệ cluster từ lượt rà soát này.
