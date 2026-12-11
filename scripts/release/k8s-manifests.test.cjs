const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  validateK8sManifests,
  validateMinioManifest,
  validateMinioSecretWiring,
  validateRuntimeConfigMaps,
  validateMinioRetentionDocs,
} = require('./k8s-manifests.cjs');

const REPO_K8S_DIR = path.resolve(__dirname, '..', '..', 'k8s');

function copyK8sDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vietsign-k8s-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  for (const name of fs.readdirSync(REPO_K8S_DIR)) {
    const src = path.join(REPO_K8S_DIR, name);
    if (fs.statSync(src).isFile()) {
      fs.copyFileSync(src, path.join(dir, name));
    }
  }
  return dir;
}

test('MinIO manifest uses a pinned pullable image and preserves ports, probes, resources, and 50Gi local-path PVC', t => {
  const result = validateMinioManifest(path.join(REPO_K8S_DIR, 'minio.yaml'));
  assert.equal(result.serviceName, 'minio');
  assert.equal(result.statefulSetName, 'minio');
  assert.doesNotMatch(result.image, /(^|\/)minio\/minio:latest$/);
  assert.doesNotMatch(result.image, /:latest(@|$)/);
  assert.match(result.image, /@sha256:[a-f0-9]{64}$/);

  const mutations = [
    yaml => yaml.replace(/image:\s*.+/, 'image: minio/minio:latest'),
    yaml => yaml.replace(/image:\s*.+/, 'image: quay.io/minio/minio:RELEASE.2025-09-07T16-13-09Z'),
    yaml => yaml.replace('nodePort: 32000', 'nodePort: 32099'),
    yaml => yaml.replace('nodePort: 32001', 'nodePort: 32098'),
    yaml => yaml.replace('storage: 50Gi', 'storage: 10Gi'),
    yaml => yaml.replace('storageClassName: "local-path"', 'storageClassName: "standard"'),
    yaml => yaml.replace('/minio/health/ready', '/healthz'),
    yaml => yaml.replace('memory: 2Gi', 'memory: 256Mi'),
  ];

  for (const mutate of mutations) {
    const dir = copyK8sDir(t);
    const file = path.join(dir, 'minio.yaml');
    fs.writeFileSync(file, mutate(fs.readFileSync(file, 'utf8')));
    assert.throws(() => validateMinioManifest(file));
  }
});

test('MinIO and backend manifests wire credentials exclusively through Secret/minio-secret with zero committed credentials', t => {
  validateMinioSecretWiring(REPO_K8S_DIR);

  const mutations = [
    dir => {
      const file = path.join(dir, 'minio.yaml');
      const content = fs.readFileSync(file, 'utf8').replace(
        /- name: MINIO_ROOT_PASSWORD[\s\S]*?key: rootPassword/,
        '- name: MINIO_ROOT_PASSWORD\n              value: "plaintext-secret"'
      );
      fs.writeFileSync(file, content);
    },
    dir => {
      const file = path.join(dir, 'backend-deployment.yaml');
      const content = fs.readFileSync(file, 'utf8').replace(
        /- name: MINIO_SECRET_KEY[\s\S]*?key: rootPassword/,
        '- name: MINIO_SECRET_KEY\n              value: "plaintext-secret"'
      );
      fs.writeFileSync(file, content);
    },
    dir => {
      const file = path.join(dir, 'backend-deployment.yaml');
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('name: minio-secret', 'name: wrong-secret'));
    },
    dir => {
      const file = path.join(dir, 'minio.yaml');
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('key: rootUser', 'key: username'));
    },
    dir => {
      fs.writeFileSync(
        path.join(dir, 'minio-secret.yaml'),
        'apiVersion: v1\nkind: Secret\nmetadata:\n  name: minio-secret\ntype: Opaque\nstringData:\n  rootUser: admin\n  rootPassword: secret\n'
      );
    },
    dir => {
      const file = path.join(dir, 'backend-configmap.yaml');
      fs.appendFileSync(file, '\n  MINIO_SECRET_KEY: "leaked"\n');
    },
  ];

  for (const mutate of mutations) {
    const dir = copyK8sDir(t);
    mutate(dir);
    assert.throws(() => validateMinioSecretWiring(dir));
  }
});

test('backend and frontend runtime ConfigMaps point to https://vietsign.emr.edu.vn', t => {
  const result = validateRuntimeConfigMaps(REPO_K8S_DIR);
  assert.equal(result.minioPublicUrl, 'https://vietsign.emr.edu.vn');
  assert.equal(result.frontendApiRoot, 'https://vietsign.emr.edu.vn/user-service');
  assert.equal(result.frontendApiRootNode, 'https://vietsign.emr.edu.vn/user-service');

  const mutations = [
    dir => {
      const file = path.join(dir, 'backend-configmap.yaml');
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('https://vietsign.emr.edu.vn', 'https://vietsign.ibme.edu.vn'));
    },
    dir => {
      const file = path.join(dir, 'frontend-configmap.yaml');
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('NEXT_PUBLIC_API_ROOT: "https://vietsign.emr.edu.vn/user-service"', 'NEXT_PUBLIC_API_ROOT: "https://vietsign.ibme.edu.vn/user-service"'));
    },
    dir => {
      const file = path.join(dir, 'frontend-configmap.yaml');
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('NEXT_PUBLIC_API_ROOT_NODE: "https://vietsign.emr.edu.vn/user-service"', 'NEXT_PUBLIC_API_ROOT_NODE: "https://vietsign.emr.edu.vn"'));
    },
    dir => {
      const file = path.join(dir, 'backend-configmap.yaml');
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('MINIO_BUCKET_NAME: "vietsign"', 'MINIO_BUCKET_NAME: "other"'));
    },
  ];

  for (const mutate of mutations) {
    const dir = copyK8sDir(t);
    mutate(dir);
    assert.throws(() => validateRuntimeConfigMaps(dir));
  }
});

test('PersistentVolume Retain policy for MinIO local-path storage is documented alongside the manifest', t => {
  validateMinioRetentionDocs(REPO_K8S_DIR);
  const summary = validateK8sManifests(REPO_K8S_DIR);
  assert.equal(summary.minio.serviceName, 'minio');
  assert.equal(summary.runtime.minioPublicUrl, 'https://vietsign.emr.edu.vn');

  const mutations = [
    dir => fs.rmSync(path.join(dir, 'README.md')),
    dir => {
      const file = path.join(dir, 'README.md');
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replaceAll('Retain', 'Delete'));
    },
    dir => {
      const file = path.join(dir, 'minio.yaml');
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replaceAll('Retain', 'Delete'));
    },
  ];

  for (const mutate of mutations) {
    const dir = copyK8sDir(t);
    mutate(dir);
    assert.throws(() => validateMinioRetentionDocs(dir));
  }
});
