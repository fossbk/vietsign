# VietSign MinIO Rebuild, Media Recovery & Backup Runbook

Operational runbook for rebuilding VietSign's dedicated single-node MinIO instance on Kubernetes, consolidating public media under relative `/uploads/*` paths in `vietsign`, migrating legacy MySQL media URLs, verifying live dictionary playback, and scheduling off-cluster backups.

## Interactive Server Rebuild Wizard

Run the interactive bash wizard directly on the production Kubernetes host (Ubuntu):

```bash
./scripts/minio/rebuild-wizard.sh
```

The wizard walks through 8 focused stages with confirmation gates before every mutating or irreversible step:

1. **Server pre-flight audit (read-only):** checks Kubernetes namespace/PVCs/PVs, host `/opt/local-path-provisioner` storage, cached MinIO images, server `data/` backup directories (including raw MinIO XL detection), and live Nginx/gateway routing for `https://vietsign.emr.edu.vn`.
2. **Cluster-only `Secret/minio-secret`:** captures (with hidden input) or auto-generates strong MinIO root credentials (`rootUser`, `rootPassword`) directly into Kubernetes `Secret/minio-secret` without writing secrets to `.env` or git.
3. **Kubernetes manifests & PV `Retain`:** validates and applies `k8s/minio.yaml`, `k8s/backend-configmap.yaml`, and `k8s/frontend-configmap.yaml`, waits for `statefulset/minio`, and patches the bound `PersistentVolume` to `reclaimPolicy: Retain`.
4. **Backend startup & bucket policies:** restarts `vietsign-backend` and `vietsign-frontend`, checks `initMinio()` logs, verifies MinIO readiness (`200`), public read (`200`) on `vietsign`, and anonymous denial (`403`) on `vietsign/curriculum-practice/*`, `vietsign/exam-practice/*`, and `vietsign-practice-private/*`.
5. **Media inventory & ingestion:** guides inspecting plain media folders from server `data/` and Google Drive and uploading missing files with UTF-8 NFC keys into `vietsign` via `scripts/media-migration/cli.cjs ingest`.
6. **MySQL legacy URL migration:** runs `scripts/media-migration/cli.cjs migrate --dry-run` across all 12 media tables, takes and verifies a `mysqldump` backup (non-empty + `Dump completed` + SHA-256), and confirms before running `migrate --apply`.
7. **Live verification:** checks MinIO readiness, resolves `/vocabularies/1930` under `https://vietsign.emr.edu.vn`, verifies HTTP `200` and `206 Partial Content` (`Range: bytes=0-1023`), verifies private paths return `403`, and opens `/vocabularies/1930` to confirm playback without *"Không tải được video minh họa"*.
8. **Off-cluster backup cron:** installs and verifies a scheduled `mc mirror` or `rclone` backup job covering both `vietsign` and `vietsign-practice-private` outside Kubernetes.

Resumable non-secret operator selections are stored outside git in `${HOME}/.vietsign-minio-rebuild.env` (mode `0600`; override with `ENV_FILE=/path/to/state.env`). Secrets are never persisted to the state file or committed to git.

## Related Guides & Tooling

- Kubernetes manifest details and PV retention policy: [`k8s/README.md`](../../k8s/README.md)
- Media ingestion and 12-table URL migration CLI: [`scripts/media-migration/cli.cjs`](../../scripts/media-migration/cli.cjs)
- Static validation tests (run from repo root):

```bash
bash -n scripts/minio/rebuild-wizard.sh
node --test scripts/minio/rebuild-wizard.test.cjs
node --test scripts/release/k8s-manifests.test.cjs
```
