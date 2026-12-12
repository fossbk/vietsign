const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {parseYamlDocuments} = require('./yaml-subset.cjs');

const PRODUCTION_ORIGIN = 'https://vietsign.emr.edu.vn';
const PRODUCTION_API_BASE = 'https://vietsign.emr.edu.vn/user-service';
const RETIRED_DOMAINS = ['vietsign.ibme.edu.vn', 'wesign.ibme.edu.vn'];

const MINIO_CREDENTIAL_ENV_NAMES = new Set([
  'MINIO_ROOT_USER',
  'MINIO_ROOT_PASSWORD',
  'MINIO_ACCESS_KEY',
  'MINIO_SECRET_KEY',
]);

const MINIO_SECRET_DATA_KEYS = new Set([
  'rootUser',
  'rootPassword',
  ...MINIO_CREDENTIAL_ENV_NAMES,
]);

function assertCondition(condition, message) {
  if (!condition) throw new Error(message);
}

function listContainers(doc) {
  const podSpec =
    doc.kind === 'Pod'
      ? doc.spec
      : doc.kind === 'CronJob'
        ? doc.spec?.jobTemplate?.spec?.template?.spec
        : doc.spec?.template?.spec;
  if (!podSpec) return [];
  return [
    ...(podSpec.containers || []),
    ...(podSpec.initContainers || []),
    ...(podSpec.ephemeralContainers || []),
  ];
}

function validateMinioImageReference(image) {
  assertCondition(typeof image === 'string' && image.trim().length > 0, 'MinIO container image must be defined');
  const ref = image.trim();
  assertCondition(
    !/(^|\/)minio\/minio(:|$|@)/.test(ref),
    `MinIO image "${ref}" uses blocked upstream minio/minio registry`
  );
  assertCondition(!/:latest(@|$)/.test(ref), `MinIO image "${ref}" must not use mutable :latest tag`);
  const hasDigest = /@sha256:[a-f0-9]{64}$/.test(ref);
  const tagPart = ref.split('@')[0];
  const lastSlash = tagPart.lastIndexOf('/');
  const colonIdx = tagPart.indexOf(':', lastSlash + 1);
  const hasPinnedTag = colonIdx !== -1 && tagPart.slice(colonIdx + 1).length > 0;
  assertCondition(hasDigest || hasPinnedTag, `MinIO image "${ref}" must be pinned by release tag or sha256 digest`);
}

function validateMinioDocuments(docs) {
  const service = docs.find(doc => doc.kind === 'Service' && doc.metadata?.name === 'minio');
  assertCondition(Boolean(service), 'k8s/minio.yaml must define Service/minio');
  assertCondition(service.spec?.type === 'NodePort', 'Service/minio must use NodePort');
  assertCondition(service.spec?.selector?.app === 'minio', 'Service/minio must select app=minio');

  const ports = service.spec?.ports || [];
  const apiPort = ports.find(p => p.name === 'api');
  const consolePort = ports.find(p => p.name === 'console');
  assertCondition(
    apiPort && apiPort.port === 9000 && apiPort.targetPort === 9000 && apiPort.nodePort === 32000,
    'Service/minio must expose API port 9000 -> targetPort 9000 -> nodePort 32000'
  );
  assertCondition(
    consolePort && consolePort.port === 9001 && consolePort.targetPort === 9001 && consolePort.nodePort === 32001,
    'Service/minio must expose Console port 9001 -> targetPort 9001 -> nodePort 32001'
  );

  const sts = docs.find(doc => doc.kind === 'StatefulSet' && doc.metadata?.name === 'minio');
  assertCondition(Boolean(sts), 'k8s/minio.yaml must define StatefulSet/minio');
  assertCondition(sts.spec?.serviceName === 'minio', 'StatefulSet/minio must set serviceName: minio');
  assertCondition(sts.spec?.replicas === 1, 'StatefulSet/minio must run a single replica');

  const container = listContainers(sts).find(c => c.name === 'minio');
  assertCondition(Boolean(container), 'StatefulSet/minio must define container "minio"');
  validateMinioImageReference(container.image);

  const args = container.args || [];
  assertCondition(
    args.includes('server') && args.includes('/data') && args.includes('--console-address') && args.includes(':9001'),
    'MinIO container args must start server /data with --console-address :9001'
  );

  const containerPorts = container.ports || [];
  assertCondition(
    containerPorts.some(p => p.name === 'api' && p.containerPort === 9000) &&
    containerPorts.some(p => p.name === 'console' && p.containerPort === 9001),
    'MinIO container must expose containerPorts 9000 (api) and 9001 (console)'
  );

  assertCondition(
    container.livenessProbe?.httpGet?.path === '/minio/health/live' && container.livenessProbe?.httpGet?.port === 9000,
    'MinIO livenessProbe must check /minio/health/live on port 9000'
  );
  assertCondition(
    container.readinessProbe?.httpGet?.path === '/minio/health/ready' && container.readinessProbe?.httpGet?.port === 9000,
    'MinIO readinessProbe must check /minio/health/ready on port 9000'
  );

  assertCondition(
    container.resources?.requests?.memory === '512Mi' &&
    container.resources?.requests?.cpu === '250m' &&
    container.resources?.limits?.memory === '2Gi' &&
    container.resources?.limits?.cpu === '1000m',
    'MinIO container must preserve resource requests (512Mi/250m) and limits (2Gi/1000m)'
  );

  const mount = (container.volumeMounts || []).find(m => m.name === 'minio-data');
  assertCondition(mount && mount.mountPath === '/data', 'MinIO container must mount minio-data at /data');

  const pvc = (sts.spec?.volumeClaimTemplates || []).find(v => v.metadata?.name === 'minio-data');
  assertCondition(Boolean(pvc), 'StatefulSet/minio must define minio-data volumeClaimTemplate');
  assertCondition(
    Array.isArray(pvc.spec?.accessModes) && pvc.spec.accessModes.includes('ReadWriteOnce'),
    'minio-data PVC must use ReadWriteOnce'
  );
  assertCondition(pvc.spec?.storageClassName === 'local-path', 'minio-data PVC must preserve storageClassName: local-path');
  assertCondition(pvc.spec?.resources?.requests?.storage === '50Gi', 'minio-data PVC must preserve 50Gi storage request');

  return {
    serviceName: service.metadata.name,
    statefulSetName: sts.metadata.name,
    image: container.image,
  };
}

function validateMinioManifest(filePath) {
  const docs = parseYamlDocuments(fs.readFileSync(filePath, 'utf8'));
  return validateMinioDocuments(docs);
}

function assertSecretKeyRef(envList, envName, secretName, keyName, label) {
  const matches = (envList || []).filter(item => item && item.name === envName);
  assertCondition(matches.length > 0, `${label} must define env ${envName}`);
  assertCondition(matches.length === 1, `${label} must not define duplicate env entries for ${envName}`);
  const entry = matches[0];
  assertCondition(entry.value === undefined, `${label} env ${envName} must not embed a plaintext value`);
  const ref = entry.valueFrom?.secretKeyRef;
  assertCondition(
    ref && ref.name === secretName && ref.key === keyName,
    `${label} env ${envName} must reference Secret/${secretName} key "${keyName}"`
  );
}

function validateSecretWiringFromParsed(parsedByFile) {
  const minioDocs = parsedByFile.get('minio.yaml');
  assertCondition(Boolean(minioDocs), 'k8s/minio.yaml is required');
  const minioSts = minioDocs.find(doc => doc.kind === 'StatefulSet' && doc.metadata?.name === 'minio');
  const minioContainer = minioSts ? listContainers(minioSts).find(c => c.name === 'minio') : null;
  assertCondition(Boolean(minioContainer), 'StatefulSet/minio must define container "minio"');
  assertSecretKeyRef(minioContainer.env, 'MINIO_ROOT_USER', 'minio-secret', 'rootUser', 'StatefulSet/minio');
  assertSecretKeyRef(minioContainer.env, 'MINIO_ROOT_PASSWORD', 'minio-secret', 'rootPassword', 'StatefulSet/minio');

  const backendDocs = parsedByFile.get('backend-deployment.yaml');
  assertCondition(Boolean(backendDocs), 'k8s/backend-deployment.yaml is required');
  const backendDep = backendDocs.find(doc => doc.kind === 'Deployment' && doc.metadata?.name === 'vietsign-backend');
  const backendContainer = backendDep ? listContainers(backendDep).find(c => c.name === 'backend') : null;
  assertCondition(Boolean(backendContainer), 'Deployment/vietsign-backend must define container "backend"');
  assertSecretKeyRef(backendContainer.env, 'MINIO_ACCESS_KEY', 'minio-secret', 'rootUser', 'Deployment/vietsign-backend');
  assertSecretKeyRef(backendContainer.env, 'MINIO_SECRET_KEY', 'minio-secret', 'rootPassword', 'Deployment/vietsign-backend');

  for (const [fileName, docs] of parsedByFile.entries()) {
    for (const doc of docs) {
      if (doc.kind === 'Secret') {
        assertCondition(
          doc.metadata?.name !== 'minio-secret',
          `${fileName} must not commit Secret/minio-secret to source control`
        );
        for (const field of ['data', 'stringData']) {
          const map = doc[field] || {};
          for (const key of Object.keys(map)) {
            assertCondition(
              !MINIO_SECRET_DATA_KEYS.has(key),
              `${fileName} Secret/${doc.metadata?.name || 'unknown'} must not commit MinIO credential key "${key}"`
            );
          }
        }
      }
      if (doc.kind === 'ConfigMap') {
        const data = doc.data || {};
        for (const key of Object.keys(data)) {
          assertCondition(
            !MINIO_CREDENTIAL_ENV_NAMES.has(key),
            `${fileName} ConfigMap/${doc.metadata?.name || 'unknown'} must not embed MinIO credential "${key}"`
          );
        }
      }
      for (const container of listContainers(doc)) {
        for (const env of container.env || []) {
          if (MINIO_CREDENTIAL_ENV_NAMES.has(env?.name)) {
            assertCondition(
              env.value === undefined,
              `${fileName} container "${container.name}" must not hardcode plaintext value for ${env.name}`
            );
          }
        }
      }
    }
  }
}

function loadYamlDirectory(k8sDir) {
  const rawByFile = new Map();
  const parsedByFile = new Map();
  const yamlFiles = fs.readdirSync(k8sDir).filter(name => /\.ya?ml$/i.test(name)).sort();
  for (const fileName of yamlFiles) {
    const raw = fs.readFileSync(path.join(k8sDir, fileName), 'utf8');
    rawByFile.set(fileName, raw);
    parsedByFile.set(fileName, parseYamlDocuments(raw));
  }
  return {rawByFile, parsedByFile};
}

function validateMinioSecretWiring(k8sDir) {
  const {parsedByFile} = loadYamlDirectory(k8sDir);
  validateSecretWiringFromParsed(parsedByFile);
}

function validateRuntimeConfigMapsFromLoaded(rawByFile, parsedByFile) {
  const backendRaw = rawByFile.get('backend-configmap.yaml');
  assertCondition(typeof backendRaw === 'string', 'k8s/backend-configmap.yaml is required');
  for (const retired of RETIRED_DOMAINS) {
    assertCondition(!backendRaw.includes(retired), `backend-configmap.yaml must not reference retired domain ${retired}`);
  }
  const backendDocs = parsedByFile.get('backend-configmap.yaml');
  const backendCm = backendDocs.find(doc => doc.kind === 'ConfigMap' && doc.metadata?.name === 'vietsign-backend-config');
  assertCondition(Boolean(backendCm), 'k8s/backend-configmap.yaml must define ConfigMap/vietsign-backend-config');
  const backendData = backendCm.data || {};
  assertCondition(
    backendData.MINIO_PUBLIC_URL === PRODUCTION_ORIGIN,
    `ConfigMap/vietsign-backend-config MINIO_PUBLIC_URL must be "${PRODUCTION_ORIGIN}"`
  );
  assertCondition(backendData.MINIO_ENDPOINT === 'minio', 'ConfigMap/vietsign-backend-config must preserve MINIO_ENDPOINT: "minio"');
  assertCondition(backendData.MINIO_PORT === '9000', 'ConfigMap/vietsign-backend-config must preserve string MINIO_PORT: "9000"');
  assertCondition(backendData.MINIO_BUCKET_NAME === 'vietsign', 'ConfigMap/vietsign-backend-config must preserve MINIO_BUCKET_NAME: "vietsign"');
  assertCondition(backendData.MINIO_USE_SSL === 'false', 'ConfigMap/vietsign-backend-config must preserve string MINIO_USE_SSL: "false"');

  const frontendRaw = rawByFile.get('frontend-configmap.yaml');
  assertCondition(typeof frontendRaw === 'string', 'k8s/frontend-configmap.yaml is required');
  for (const retired of RETIRED_DOMAINS) {
    assertCondition(!frontendRaw.includes(retired), `frontend-configmap.yaml must not reference retired domain ${retired}`);
  }
  const frontendDocs = parsedByFile.get('frontend-configmap.yaml');
  const frontendCm = frontendDocs.find(doc => doc.kind === 'ConfigMap' && doc.metadata?.name === 'frontend-config');
  assertCondition(Boolean(frontendCm), 'k8s/frontend-configmap.yaml must define ConfigMap/frontend-config');
  const configJs = frontendCm.data?.['config.js'];
  assertCondition(typeof configJs === 'string' && configJs.trim().length > 0, 'ConfigMap/frontend-config must define data["config.js"]');

  const sandbox = {window: {}};
  vm.runInNewContext(configJs, sandbox, {timeout: 100});
  const env = sandbox.window?.ENV;
  assertCondition(env && typeof env === 'object', 'frontend-config config.js must assign window.ENV');
  assertCondition(
    env.NEXT_PUBLIC_API_ROOT === PRODUCTION_API_BASE,
    `frontend-config window.ENV.NEXT_PUBLIC_API_ROOT must be "${PRODUCTION_API_BASE}"`
  );
  assertCondition(
    env.NEXT_PUBLIC_API_ROOT_NODE === PRODUCTION_API_BASE,
    `frontend-config window.ENV.NEXT_PUBLIC_API_ROOT_NODE must be "${PRODUCTION_API_BASE}"`
  );

  return {
    minioPublicUrl: backendData.MINIO_PUBLIC_URL,
    frontendApiRoot: env.NEXT_PUBLIC_API_ROOT,
    frontendApiRootNode: env.NEXT_PUBLIC_API_ROOT_NODE,
  };
}

function validateRuntimeConfigMaps(k8sDir) {
  const {rawByFile, parsedByFile} = loadYamlDirectory(k8sDir);
  return validateRuntimeConfigMapsFromLoaded(rawByFile, parsedByFile);
}

function validateMinioRetentionDocs(k8sDir, minioRawOverride) {
  const minioRaw = minioRawOverride ?? fs.readFileSync(path.join(k8sDir, 'minio.yaml'), 'utf8');
  assertCondition(
    /reclaimPolicy:\s*Retain|persistentVolumeReclaimPolicy["']?\s*:\s*["']?Retain/.test(minioRaw),
    'k8s/minio.yaml must document or configure reclaimPolicy: Retain for the local-path PersistentVolume'
  );

  const readmePath = path.join(k8sDir, 'README.md');
  assertCondition(fs.existsSync(readmePath), 'k8s/README.md must exist alongside Kubernetes manifests');
  const readme = fs.readFileSync(readmePath, 'utf8');
  assertCondition(
    /reclaimPolicy:\s*Retain/.test(readme) &&
    /persistentVolumeReclaimPolicy["']?\s*:\s*["']?Retain/.test(readme),
    'k8s/README.md must document reclaimPolicy: Retain and the kubectl patch pv command'
  );
  assertCondition(
    readme.includes('minio-data-minio-0') && readme.includes('local-path'),
    'k8s/README.md must reference minio-data-minio-0 and local-path storage'
  );
  assertCondition(
    readme.includes('minio-secret') && readme.includes('rootUser') && readme.includes('rootPassword'),
    'k8s/README.md must document cluster-only Secret/minio-secret provisioning (rootUser and rootPassword)'
  );
}

function validateK8sManifests(k8sDir) {
  const {rawByFile, parsedByFile} = loadYamlDirectory(k8sDir);
  const minio = validateMinioDocuments(parsedByFile.get('minio.yaml') || []);
  validateSecretWiringFromParsed(parsedByFile);
  const runtime = validateRuntimeConfigMapsFromLoaded(rawByFile, parsedByFile);
  validateMinioRetentionDocs(k8sDir, rawByFile.get('minio.yaml'));
  return {minio, runtime};
}

module.exports = {
  parseYamlDocuments,
  validateK8sManifests,
  validateMinioImageReference,
  validateMinioManifest,
  validateMinioSecretWiring,
  validateRuntimeConfigMaps,
  validateMinioRetentionDocs,
};
