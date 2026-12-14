# VietSign Kubernetes Manifests (`k8s/`)

Operational guide for deploying VietSign's dedicated single-node MinIO instance and production runtime configuration for `https://vietsign.emr.edu.vn`.

## 1. Provision Cluster-Only `Secret/minio-secret`

Never commit MinIO credentials to git. Both `StatefulSet/minio` (`k8s/minio.yaml`) and `Deployment/vietsign-backend` (`k8s/backend-deployment.yaml`) read credentials exclusively from `Secret/minio-secret` using keys `rootUser` and `rootPassword`.

Create the secret directly in the cluster before applying `k8s/minio.yaml`:

```bash
read -r -p "MINIO rootUser: " MINIO_ROOT_USER
read -r -s -p "MINIO rootPassword (min 16 chars): " MINIO_ROOT_PASSWORD
echo

kubectl create secret generic minio-secret \
  --from-literal=rootUser="${MINIO_ROOT_USER}" \
  --from-literal=rootPassword="${MINIO_ROOT_PASSWORD}"

unset MINIO_ROOT_USER MINIO_ROOT_PASSWORD
```

## 2. Pinned MinIO Image & Fallbacks

`k8s/minio.yaml` pins `StatefulSet/minio` to a verified, pullable multi-arch digest of MinIO `RELEASE.2025-10-15T17-29-55Z` (with `imagePullPolicy: IfNotPresent` and Console enabled on port `9001`):

```text
coollabsio/minio:RELEASE.2025-10-15T17-29-55Z@sha256:69b55a1c1c5dc285ce04db96689f5b2102317fc77a50680a1874ca6efd1c87f9
```

Do **not** switch back to `minio/minio:latest` or `quay.io/minio/minio:*` — both return `pull access denied` / `401 Unauthorized` on anonymous pulls.

Operator fallbacks if the target host is air-gapped or prefers a locally built image:

1. **Server-cached image digest:** inspect images already cached in containerd (`sudo ctr -n k8s.io images ls | grep minio`) and point `StatefulSet/minio` at that immutable `@sha256:...` digest.
2. **Source build from pinned MinIO Go commit:** build a dedicated production image from official `github.com/minio/minio@9e49d5e7a648f00e26f2246f4dc28e6b07f8c84a` (`RELEASE.2025-10-15T17-29-55Z`) with the web Console enabled (`MINIO_BROWSER` unset/on so `--console-address :9001` works) and `/data` directory permissions matching the container user, then load it into containerd and reference its pinned tag or `@sha256:` digest. Do **not** deploy `scripts/release/minio/Dockerfile` directly — that image is a disposable CI-only fixture running with `MINIO_BROWSER=off` and non-root UID `65532:65532`.

## 3. Protect MinIO Storage with `reclaimPolicy: Retain`

`k8s/minio.yaml` preserves `storageClassName: "local-path"` and the `50Gi` baseline PVC (`minio-data-minio-0`, adjustable before first apply if media inventory plus headroom exceeds `35Gi`).

Because Rancher's default `local-path` `StorageClass` uses `reclaimPolicy: Delete`, deleting the `PVC` (or recreating storage carelessly) will wipe host media under `/opt/local-path-provisioner/...`. Immediately after `minio-data-minio-0` enters `Bound` state, enforce `reclaimPolicy: Retain` on its bound `PersistentVolume`:

```bash
PV_NAME="$(kubectl get pvc minio-data-minio-0 -o jsonpath='{.spec.volumeName}')"
kubectl patch pv "${PV_NAME}" -p '{"spec":{"persistentVolumeReclaimPolicy":"Retain"}}'
kubectl get pv "${PV_NAME}" -o jsonpath='{.spec.persistentVolumeReclaimPolicy}{"\n"}'
# Expected output: Retain
```

### Optional: Dedicated Retaining StorageClass (Greenfield Clusters Only)

Kubernetes does not allow modifying `reclaimPolicy` on an existing `StorageClass` or changing `volumeClaimTemplates` on an existing `StatefulSet`. For a brand-new cluster that wants `reclaimPolicy: Retain` enforced at the StorageClass level instead of patching individual PVs, you can create a separate StorageClass:

```yaml
apiVersion: storage.k8s.io/v1
kind: StorageClass
metadata:
  name: local-path-retain
provisioner: rancher.io/local-path
volumeBindingMode: WaitForFirstConsumer
reclaimPolicy: Retain
```

## 4. Apply Runtime ConfigMaps & Manifests

Runtime ConfigMaps target the production domain `https://vietsign.emr.edu.vn`:

- `k8s/backend-configmap.yaml`: `MINIO_PUBLIC_URL: "https://vietsign.emr.edu.vn"` (`MINIO_BUCKET_NAME: "vietsign"`, `MINIO_ENDPOINT: "minio"`, `MINIO_PORT: "9000"`)
- `k8s/frontend-configmap.yaml`: `window.ENV.NEXT_PUBLIC_API_ROOT` and `window.ENV.NEXT_PUBLIC_API_ROOT_NODE` = `"https://vietsign.emr.edu.vn/user-service"`

Apply manifests and restart workloads to pick up ConfigMap updates:

```bash
kubectl apply -f k8s/minio.yaml
kubectl apply -f k8s/backend-configmap.yaml
kubectl apply -f k8s/frontend-configmap.yaml
kubectl rollout status statefulset/minio
kubectl rollout restart deployment/vietsign-backend deployment/vietsign-frontend
```

## 5. Static Manifest Validation

Run the automated static validation tests from the repository root:

```bash
node --test scripts/release/k8s-manifests.test.cjs
```

## 6. Interactive End-to-End Server Rebuild Wizard

For full guided rebuild, media restoration, DB URL migration, live `/vocabularies/1930` verification, and off-cluster backup cron setup on the server, run [`scripts/minio/rebuild-wizard.sh`](../scripts/minio/rebuild-wizard.sh) (see [`docs/minio/README.md`](../docs/minio/README.md)).
