const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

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

function stripComment(text) {
  let quote = null;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\' && quote === '"') {
        i += 1;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '#' && (i === 0 || /\s/.test(text[i - 1]))) {
      return text.slice(0, i).trimEnd();
    }
  }
  return text.trimEnd();
}

function splitKeyValue(text) {
  let quote = null;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\' && quote === '"') {
        i += 1;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === ':' && (i === text.length - 1 || /\s/.test(text[i + 1]))) {
      return {
        key: unquote(text.slice(0, i).trim()),
        rest: stripComment(text.slice(i + 1).trim()),
      };
    }
  }
  return null;
}

function unquote(value) {
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    return JSON.parse(value);
  }
  if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) {
    return value.slice(1, -1).replace(/''/g, "'");
  }
  return value;
}

function parseScalar(raw) {
  const value = stripComment(raw).trim();
  if (value === '' || value === 'null' || value === '~') return null;
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (/^-?\d+$/.test(value)) return Number(value);
  if (value.startsWith('[') && value.endsWith(']')) {
    const inner = value.slice(1, -1).trim();
    if (!inner) return [];
    return inner.split(',').map(part => parseScalar(part));
  }
  return unquote(value);
}

function nextContentLine(lines, index) {
  let i = index;
  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (trimmed !== '' && !trimmed.startsWith('#')) return i;
    i += 1;
  }
  return lines.length;
}

function indentOf(line) {
  let count = 0;
  while (count < line.length && line[count] === ' ') count += 1;
  return count;
}

function parseBlockScalar(lines, startIndex, parentIndent) {
  let i = startIndex;
  let blockIndent = null;
  const collected = [];
  while (i < lines.length) {
    const line = lines[i];
    if (line.trim() === '') {
      collected.push('');
      i += 1;
      continue;
    }
    const ind = indentOf(line);
    if (ind <= parentIndent) break;
    if (blockIndent === null) blockIndent = ind;
    collected.push(line.slice(Math.min(blockIndent, ind)));
    i += 1;
  }
  while (collected.length > 0 && collected[collected.length - 1] === '') {
    collected.pop();
  }
  return {value: collected.join('\n'), next: i};
}

function parseMapping(lines, startIndex, baseIndent, initialEntry = null) {
  const obj = {};
  let i = startIndex;
  if (initialEntry) {
    const {key, rest, lineIndent} = initialEntry;
    const parsed = parseMappingValue(lines, i, lineIndent, rest);
    obj[key] = parsed.value;
    i = parsed.next;
  }
  while (true) {
    i = nextContentLine(lines, i);
    if (i >= lines.length) break;
    const line = lines[i];
    const ind = indentOf(line);
    if (ind < baseIndent) break;
    if (ind > baseIndent) {
      throw new Error(`Unexpected indentation at line ${i + 1}: ${line}`);
    }
    const trimmed = line.trim();
    if (trimmed.startsWith('- ') || trimmed === '-') break;
    const pair = splitKeyValue(trimmed);
    if (!pair) {
      throw new Error(`Invalid YAML mapping line ${i + 1}: ${line}`);
    }
    const parsed = parseMappingValue(lines, i + 1, ind, pair.rest);
    obj[pair.key] = parsed.value;
    i = parsed.next;
  }
  return {value: obj, next: i};
}

function parseMappingValue(lines, nextIndex, keyIndent, rest) {
  if (rest === '|' || rest === '|-' || rest === '|+') {
    return parseBlockScalar(lines, nextIndex, keyIndent);
  }
  if (rest !== '') {
    return {value: parseScalar(rest), next: nextIndex};
  }
  const upcoming = nextContentLine(lines, nextIndex);
  if (upcoming >= lines.length) return {value: null, next: upcoming};
  const upcomingIndent = indentOf(lines[upcoming]);
  const upcomingTrimmed = lines[upcoming].trim();
  if (upcomingIndent > keyIndent) {
    return parseNode(lines, upcoming, upcomingIndent);
  }
  if (upcomingIndent === keyIndent && (upcomingTrimmed.startsWith('- ') || upcomingTrimmed === '-')) {
    return parseSequence(lines, upcoming, upcomingIndent);
  }
  return {value: null, next: nextIndex};
}

function parseSequence(lines, startIndex, baseIndent) {
  const items = [];
  let i = startIndex;
  while (true) {
    i = nextContentLine(lines, i);
    if (i >= lines.length) break;
    const line = lines[i];
    const ind = indentOf(line);
    if (ind < baseIndent) break;
    if (ind > baseIndent) {
      throw new Error(`Unexpected sequence indentation at line ${i + 1}: ${line}`);
    }
    const trimmed = line.trim();
    if (!(trimmed.startsWith('- ') || trimmed === '-')) break;
    const afterDash = trimmed === '-' ? '' : trimmed.slice(2).trim();
    if (afterDash === '') {
      const upcoming = nextContentLine(lines, i + 1);
      if (upcoming < lines.length && indentOf(lines[upcoming]) > baseIndent) {
        const child = parseNode(lines, upcoming, indentOf(lines[upcoming]));
        items.push(child.value);
        i = child.next;
      } else {
        items.push(null);
        i += 1;
      }
      continue;
    }
    const pair = splitKeyValue(afterDash);
    if (pair) {
      const childIndent = ind + 2;
      const mapped = parseMapping(lines, i + 1, childIndent, {
        key: pair.key,
        rest: pair.rest,
        lineIndent: childIndent,
      });
      items.push(mapped.value);
      i = mapped.next;
    } else {
      items.push(parseScalar(afterDash));
      i += 1;
    }
  }
  return {value: items, next: i};
}

function parseNode(lines, startIndex, baseIndent) {
  const idx = nextContentLine(lines, startIndex);
  if (idx >= lines.length) return {value: null, next: idx};
  const trimmed = lines[idx].trim();
  if (trimmed.startsWith('- ') || trimmed === '-') {
    return parseSequence(lines, idx, baseIndent);
  }
  return parseMapping(lines, idx, baseIndent);
}

function parseYamlDocuments(content) {
  const normalized = content.replace(/\r\n/g, '\n');
  const rawDocs = normalized.split(/^---\s*$/m);
  const docs = [];
  for (const raw of rawDocs) {
    const lines = raw.split('\n');
    const first = nextContentLine(lines, 0);
    if (first >= lines.length) continue;
    const parsed = parseNode(lines, first, indentOf(lines[first]));
    if (parsed.value !== null) docs.push(parsed.value);
  }
  return docs;
}

function assertCondition(condition, message) {
  if (!condition) throw new Error(message);
}

function validateMinioImageReference(image) {
  assertCondition(typeof image === 'string' && image.trim().length > 0, 'MinIO container image must be defined');
  const ref = image.trim();
  assertCondition(!/(^|\/)minio\/minio(:|$|@)/.test(ref), `MinIO image "${ref}" uses blocked upstream minio/minio registry`);
  assertCondition(!/quay\.io\/minio\/minio(:|$|@)/.test(ref), `MinIO image "${ref}" uses unauthorized quay.io/minio/minio registry`);
  assertCondition(!/:latest(@|$)/.test(ref), `MinIO image "${ref}" must not use mutable :latest tag`);
  const hasDigest = /@sha256:[a-f0-9]{64}$/.test(ref);
  const tagPart = ref.split('@')[0];
  const lastSlash = tagPart.lastIndexOf('/');
  const colonIdx = tagPart.indexOf(':', lastSlash + 1);
  const hasPinnedTag = colonIdx !== -1 && tagPart.slice(colonIdx + 1).length > 0;
  assertCondition(hasDigest || hasPinnedTag, `MinIO image "${ref}" must be pinned by release tag or sha256 digest`);
  assertCondition(hasDigest, `MinIO image "${ref}" should be pinned by immutable @sha256 digest`);
}

function validateMinioManifest(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const docs = parseYamlDocuments(raw);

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

  const container = (sts.spec?.template?.spec?.containers || []).find(c => c.name === 'minio');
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

function assertSecretKeyRef(envList, envName, secretName, keyName, label) {
  const entry = (envList || []).find(item => item && item.name === envName);
  assertCondition(Boolean(entry), `${label} must define env ${envName}`);
  assertCondition(entry.value === undefined, `${label} env ${envName} must not embed a plaintext value`);
  const ref = entry.valueFrom?.secretKeyRef;
  assertCondition(
    ref && ref.name === secretName && ref.key === keyName,
    `${label} env ${envName} must reference Secret/${secretName} key "${keyName}"`
  );
}

function listContainers(doc) {
  if (doc.kind === 'Pod') return doc.spec?.containers || [];
  if (doc.kind === 'CronJob') return doc.spec?.jobTemplate?.spec?.template?.spec?.containers || [];
  return doc.spec?.template?.spec?.containers || [];
}

function validateMinioSecretWiring(k8sDir) {
  const minioDocs = parseYamlDocuments(fs.readFileSync(path.join(k8sDir, 'minio.yaml'), 'utf8'));
  const minioSts = minioDocs.find(doc => doc.kind === 'StatefulSet' && doc.metadata?.name === 'minio');
  const minioContainer = (minioSts?.spec?.template?.spec?.containers || []).find(c => c.name === 'minio');
  assertCondition(Boolean(minioContainer), 'StatefulSet/minio must define container "minio"');
  assertSecretKeyRef(minioContainer.env, 'MINIO_ROOT_USER', 'minio-secret', 'rootUser', 'StatefulSet/minio');
  assertSecretKeyRef(minioContainer.env, 'MINIO_ROOT_PASSWORD', 'minio-secret', 'rootPassword', 'StatefulSet/minio');

  const backendDocs = parseYamlDocuments(fs.readFileSync(path.join(k8sDir, 'backend-deployment.yaml'), 'utf8'));
  const backendDep = backendDocs.find(doc => doc.kind === 'Deployment' && doc.metadata?.name === 'vietsign-backend');
  const backendContainer = (backendDep?.spec?.template?.spec?.containers || []).find(c => c.name === 'backend');
  assertCondition(Boolean(backendContainer), 'Deployment/vietsign-backend must define container "backend"');
  assertSecretKeyRef(backendContainer.env, 'MINIO_ACCESS_KEY', 'minio-secret', 'rootUser', 'Deployment/vietsign-backend');
  assertSecretKeyRef(backendContainer.env, 'MINIO_SECRET_KEY', 'minio-secret', 'rootPassword', 'Deployment/vietsign-backend');

  const yamlFiles = fs.readdirSync(k8sDir).filter(name => /\.ya?ml$/i.test(name)).sort();
  for (const fileName of yamlFiles) {
    const docs = parseYamlDocuments(fs.readFileSync(path.join(k8sDir, fileName), 'utf8'));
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

function validateRuntimeConfigMaps(k8sDir) {
  const backendRaw = fs.readFileSync(path.join(k8sDir, 'backend-configmap.yaml'), 'utf8');
  for (const retired of RETIRED_DOMAINS) {
    assertCondition(!backendRaw.includes(retired), `backend-configmap.yaml must not reference retired domain ${retired}`);
  }
  const backendDocs = parseYamlDocuments(backendRaw);
  const backendCm = backendDocs.find(doc => doc.kind === 'ConfigMap' && doc.metadata?.name === 'vietsign-backend-config');
  assertCondition(Boolean(backendCm), 'k8s/backend-configmap.yaml must define ConfigMap/vietsign-backend-config');
  const backendData = backendCm.data || {};
  assertCondition(
    backendData.MINIO_PUBLIC_URL === PRODUCTION_ORIGIN,
    `ConfigMap/vietsign-backend-config MINIO_PUBLIC_URL must be "${PRODUCTION_ORIGIN}"`
  );
  assertCondition(backendData.MINIO_ENDPOINT === 'minio', 'ConfigMap/vietsign-backend-config must preserve MINIO_ENDPOINT: minio');
  assertCondition(String(backendData.MINIO_PORT) === '9000', 'ConfigMap/vietsign-backend-config must preserve MINIO_PORT: 9000');
  assertCondition(backendData.MINIO_BUCKET_NAME === 'vietsign', 'ConfigMap/vietsign-backend-config must preserve MINIO_BUCKET_NAME: vietsign');
  assertCondition(String(backendData.MINIO_USE_SSL) === 'false', 'ConfigMap/vietsign-backend-config must preserve MINIO_USE_SSL: false');

  const frontendRaw = fs.readFileSync(path.join(k8sDir, 'frontend-configmap.yaml'), 'utf8');
  for (const retired of RETIRED_DOMAINS) {
    assertCondition(!frontendRaw.includes(retired), `frontend-configmap.yaml must not reference retired domain ${retired}`);
  }
  const frontendDocs = parseYamlDocuments(frontendRaw);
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

function validateMinioRetentionDocs(k8sDir) {
  const minioRaw = fs.readFileSync(path.join(k8sDir, 'minio.yaml'), 'utf8');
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
  const minio = validateMinioManifest(path.join(k8sDir, 'minio.yaml'));
  validateMinioSecretWiring(k8sDir);
  const runtime = validateRuntimeConfigMaps(k8sDir);
  validateMinioRetentionDocs(k8sDir);
  return {minio, runtime};
}

module.exports = {
  parseYamlDocuments,
  validateK8sManifests,
  validateMinioManifest,
  validateMinioSecretWiring,
  validateRuntimeConfigMaps,
  validateMinioRetentionDocs,
};
