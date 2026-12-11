const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {parseYamlDocuments} = require('./yaml-subset.cjs');
const {
  validateK8sManifests,
  validateMinioImageReference,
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

test('YAML subset parser handles multi-doc markers, quoted values, block chomping, and rejects trailing YAML', () => {
  const docs = parseYamlDocuments([
    '--- # first document',
    'kind: ConfigMap',
    'metadata:',
    '  name: "a:b # not a comment"',
    'data:',
    '  list: ["a,b", "c"]',
    '  items:',
    '    -  name: padded',
    '       port: 9000',
    '  strip: |-',
    '    line1',
    '  keep: |+',
    '    line2',
    '...',
    '---',
    'kind: Service',
    'metadata:',
    '  name: second',
  ].join('\n'));

  assert.equal(docs.length, 2);
  assert.equal(docs[0].metadata.name, 'a:b # not a comment');
  assert.deepEqual(docs[0].data.list, ['a,b', 'c']);
  assert.deepEqual(docs[0].data.items, [{name: 'padded', port: 9000}]);
  assert.equal(docs[0].data.strip, 'line1');
  assert.equal(docs[0].data.keep, 'line2\n');
  assert.equal(docs[1].metadata.name, 'second');

  assert.throws(
    () => parseYamlDocuments('kind: Service\n- stray-root-item\n'),
    /Unexpected trailing YAML/
  );
});

test('MinIO manifest uses a pinned pullable image and preserves ports, probes, resources, and 50Gi local-path PVC', t => {
  const result = validateMinioManifest(path.join(REPO_K8S_DIR, 'minio.yaml'));
  assert.equal(result.serviceName, 'minio');
  assert.equal(result.statefulSetName, 'minio');
  assert.doesNotMatch(result.image, /(^|\/)minio\/minio(:|$|@)/);
  assert.doesNotMatch(result.image, /:latest(@|$)/);
  assert.match(result.image, /@sha256:[a-f0-9]{64}$/);

  validateMinioImageReference('coollabsio/minio:RELEASE.2025-10-15T17-29-55Z');

  const mutations = [
    [yaml => yaml.replace(/image:\s*.+/, 'image: minio/minio:latest'), /blocked upstream minio\/minio/],
    [yaml => yaml.replace(/image:\s*.+/, 'image: quay.io/minio/minio:RELEASE.2025-09-07T16-13-09Z'), /blocked upstream minio\/minio/],
    [yaml => yaml.replace(/image:\s*.+/, 'image: coollabsio/minio:latest'), /mutable :latest/],
    [yaml => yaml.replace(/image:\s*.+/, 'image: coollabsio/minio'), /pinned by release tag or sha256 digest/],
    [yaml => yaml.replace('nodePort: 32000', 'nodePort: 32099'), /nodePort 32000/],
    [yaml => yaml.replace('nodePort: 32001', 'nodePort: 32098'), /nodePort 32001/],
    [yaml => yaml.replace('storage: 50Gi', 'storage: 10Gi'), /50Gi/],
    [yaml => yaml.replace('storageClassName: "local-path"', 'storageClassName: "standard"'), /local-path/],
    [yaml => yaml.replace('/minio/health/ready', '/healthz'), /readinessProbe/],
    [yaml => yaml.replace('memory: 2Gi', 'memory: 256Mi'), /resource requests/],
  ];

  for (const [mutate, pattern] of mutations) {
    const dir = copyK8sDir(t);
    const file = path.join(dir, 'minio.yaml');
    fs.writeFileSync(file, mutate(fs.readFileSync(file, 'utf8')));
    assert.throws(() => validateMinioManifest(file), pattern);
  }
});

test('MinIO and backend manifests wire credentials exclusively through Secret/minio-secret with zero committed credentials', t => {
  validateMinioSecretWiring(REPO_K8S_DIR);

  const mutations = [
    [dir => {
      const file = path.join(dir, 'minio.yaml');
      const content = fs.readFileSync(file, 'utf8').replace(
        /- name: MINIO_ROOT_PASSWORD[\s\S]*?key: rootPassword/,
        '- name: MINIO_ROOT_PASSWORD\n              value: "plaintext-secret"'
      );
      fs.writeFileSync(file, content);
    }, /must not embed a plaintext value/],
    [dir => {
      const file = path.join(dir, 'minio.yaml');
      const content = fs.readFileSync(file, 'utf8').replace(
        'key: rootPassword',
        'key: rootPassword\n            - name: MINIO_ROOT_PASSWORD\n              value: "override"'
      );
      fs.writeFileSync(file, content);
    }, /duplicate env entries/],
    [dir => {
      const file = path.join(dir, 'backend-deployment.yaml');
      const content = fs.readFileSync(file, 'utf8').replace(
        /- name: MINIO_SECRET_KEY[\s\S]*?key: rootPassword/,
        '- name: MINIO_SECRET_KEY\n              value: "plaintext-secret"'
      );
      fs.writeFileSync(file, content);
    }, /must not embed a plaintext value/],
    [dir => {
      const file = path.join(dir, 'backend-deployment.yaml');
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('name: minio-secret', 'name: wrong-secret'));
    }, /Secret\/minio-secret/],
    [dir => {
      const file = path.join(dir, 'minio.yaml');
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('key: rootUser', 'key: username'));
    }, /key "rootUser"/],
    [dir => {
      const file = path.join(dir, 'minio.yaml');
      const original = fs.readFileSync(file, 'utf8');
      const updated = original.replace(
        /^(\s+)containers:\r?$/m,
        '$1initContainers:\n$1  - name: seed\n$1    image: busybox:1.36\n$1    env:\n$1      - name: MINIO_ROOT_PASSWORD\n$1        value: "leaked"\n$1containers:'
      );
      assert.notEqual(updated, original);
      fs.writeFileSync(file, updated);
    }, /must not hardcode plaintext value/],
    [dir => {
      fs.writeFileSync(
        path.join(dir, 'minio-secret.yaml'),
        'apiVersion: v1\nkind: Secret\nmetadata:\n  name: minio-secret\ntype: Opaque\nstringData:\n  rootUser: admin\n  rootPassword: secret\n'
      );
    }, /must not commit Secret\/minio-secret/],
    [dir => {
      const file = path.join(dir, 'backend-configmap.yaml');
      fs.appendFileSync(file, '\n  MINIO_SECRET_KEY: "leaked"\n');
    }, /must not embed MinIO credential/],
  ];

  for (const [mutate, pattern] of mutations) {
    const dir = copyK8sDir(t);
    mutate(dir);
    assert.throws(() => validateMinioSecretWiring(dir), pattern);
  }
});

test('backend and frontend runtime ConfigMaps point to https://vietsign.emr.edu.vn', t => {
  const result = validateRuntimeConfigMaps(REPO_K8S_DIR);
  assert.equal(result.minioPublicUrl, 'https://vietsign.emr.edu.vn');
  assert.equal(result.frontendApiRoot, 'https://vietsign.emr.edu.vn/user-service');
  assert.equal(result.frontendApiRootNode, 'https://vietsign.emr.edu.vn/user-service');

  const mutations = [
    [dir => {
      const file = path.join(dir, 'backend-configmap.yaml');
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('https://vietsign.emr.edu.vn', 'https://vietsign.ibme.edu.vn'));
    }, /retired domain vietsign\.ibme\.edu\.vn/],
    [dir => {
      const file = path.join(dir, 'backend-configmap.yaml');
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('MINIO_PORT: "9000"', 'MINIO_PORT: 9000'));
    }, /string MINIO_PORT/],
    [dir => {
      const file = path.join(dir, 'backend-configmap.yaml');
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('MINIO_USE_SSL: "false"', 'MINIO_USE_SSL: false'));
    }, /string MINIO_USE_SSL/],
    [dir => {
      const file = path.join(dir, 'frontend-configmap.yaml');
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('NEXT_PUBLIC_API_ROOT: "https://vietsign.emr.edu.vn/user-service"', 'NEXT_PUBLIC_API_ROOT: "https://vietsign.ibme.edu.vn/user-service"'));
    }, /retired domain vietsign\.ibme\.edu\.vn/],
    [dir => {
      const file = path.join(dir, 'frontend-configmap.yaml');
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('NEXT_PUBLIC_API_ROOT_NODE: "https://vietsign.emr.edu.vn/user-service"', 'NEXT_PUBLIC_API_ROOT_NODE: "https://vietsign.emr.edu.vn"'));
    }, /NEXT_PUBLIC_API_ROOT_NODE/],
    [dir => {
      const file = path.join(dir, 'backend-configmap.yaml');
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('MINIO_BUCKET_NAME: "vietsign"', 'MINIO_BUCKET_NAME: "other"'));
    }, /MINIO_BUCKET_NAME/],
  ];

  for (const [mutate, pattern] of mutations) {
    const dir = copyK8sDir(t);
    mutate(dir);
    assert.throws(() => validateRuntimeConfigMaps(dir), pattern);
  }
});

test('PersistentVolume Retain policy for MinIO local-path storage is documented alongside the manifest', t => {
  validateMinioRetentionDocs(REPO_K8S_DIR);
  const summary = validateK8sManifests(REPO_K8S_DIR);
  assert.equal(summary.minio.serviceName, 'minio');
  assert.equal(summary.runtime.minioPublicUrl, 'https://vietsign.emr.edu.vn');

  const mutations = [
    [dir => fs.rmSync(path.join(dir, 'README.md')), /README\.md must exist/],
    [dir => {
      const file = path.join(dir, 'README.md');
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replaceAll('Retain', 'Delete'));
    }, /reclaimPolicy: Retain/],
    [dir => {
      const file = path.join(dir, 'minio.yaml');
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replaceAll('Retain', 'Delete'));
    }, /reclaimPolicy: Retain/],
  ];

  for (const [mutate, pattern] of mutations) {
    const dir = copyK8sDir(t);
    mutate(dir);
    assert.throws(() => validateMinioRetentionDocs(dir), pattern);
  }
});
