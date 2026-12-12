'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const WIZARD_PATH = path.join(REPO_ROOT, 'scripts', 'minio', 'rebuild-wizard.sh');
const STAGES_MARKER = '# STAGES:';

function findBashBinary() {
  const candidates = process.platform === 'win32'
    ? [
        'C:\\Program Files\\Git\\bin\\bash.exe',
        'C:\\Program Files\\Git\\usr\\bin\\bash.exe',
        'bash',
      ]
    : ['bash'];
  for (const candidate of candidates) {
    const check = spawnSync(candidate, ['--version'], { encoding: 'utf8' });
    if (!check.error && check.status === 0) {
      return candidate;
    }
  }
  return null;
}

function loadWizardContext() {
  assert.ok(fs.existsSync(WIZARD_PATH), `Expected wizard script at ${WIZARD_PATH}`);
  const raw = fs.readFileSync(WIZARD_PATH);
  const text = raw.toString('utf8');
  const markerIdx = text.indexOf(STAGES_MARKER);
  assert.notEqual(markerIdx, -1, `Wizard must preserve the "${STAGES_MARKER}" marker`);
  const library = text.slice(0, markerIdx);
  const stages = text.slice(markerIdx);

  const matches = [...stages.matchAll(/^\s*stage\s+"([^"]+)"/gm)];
  const blocks = matches.map((match, idx) => {
    const start = match.index;
    const end = idx + 1 < matches.length ? matches[idx + 1].index : stages.length;
    return {
      index: idx + 1,
      title: match[1],
      body: stages.slice(start, end),
    };
  });

  return { raw, text, library, stages, blocks };
}

test('wizard script exists, uses LF line endings, preserves canonical wizard library, and passes bash -n', () => {
  const { raw, text, library, stages, blocks } = loadWizardContext();

  assert.equal(raw.includes(0x0d), false, 'Bash wizard script must use Unix LF line endings (no CR bytes)');
  assert.ok(text.startsWith('#!/usr/bin/env bash\n'), 'Wizard must start with #!/usr/bin/env bash');
  assert.match(library, /^set -euo pipefail$/m, 'Wizard library must enforce set -euo pipefail');

  const requiredHelpers = [
    '_clear',
    'banner',
    'stage',
    'say',
    'step',
    'note',
    'warn',
    'open_url',
    'pause',
    'confirm',
    '_existing',
    'ask',
    'ask_secret',
    'write_env',
    'set_secret',
    'set_var',
    'finish',
  ];
  for (const helper of requiredHelpers) {
    assert.match(
      library,
      new RegExp(`^${helper}\\(\\)`, 'm'),
      `Wizard library above STAGES marker must preserve helper "${helper}()"`,
    );
  }

  assert.match(stages, /^run_wizard\(\)\s*\{/m, 'Stages section must wrap stages inside run_wizard()');
  assert.match(stages, /run_wizard "\$@"; exit\s*$/, 'Wizard must end with run_wizard "$@"; exit');

  const totalMatch = stages.match(/^TOTAL_STAGES=(\d+)$/m);
  assert.ok(totalMatch, 'Stages section must declare TOTAL_STAGES=<n>');
  const declaredStages = Number(totalMatch[1]);
  assert.equal(declaredStages, 10, 'Expected 10 focused stages');
  assert.equal(
    blocks.length,
    declaredStages,
    `TOTAL_STAGES (${declaredStages}) must equal actual stage() count (${blocks.length})`,
  );

  const bashBin = findBashBinary();
  assert.ok(bashBin, 'A bash binary is required to verify shell syntax via bash -n');
  const syntax = spawnSync(bashBin, ['-n', WIZARD_PATH], { encoding: 'utf8' });
  assert.equal(syntax.status, 0, `bash -n failed:\n${syntax.stderr || syntax.stdout}`);
});

test('Stage 1 guides a strictly read-only server pre-flight audit covering K8s, local-path, images, data/, and Nginx', () => {
  const { blocks } = loadWizardContext();
  const stage1 = blocks[0];
  assert.match(stage1.title, /pre-?flight|audit/i, 'Stage 1 title should identify pre-flight audit');

  assert.doesNotMatch(
    stage1.body,
    /\bkubectl\b[^\n]*\b(apply|patch|create|delete|replace|rollout\s+restart|scale)\b/,
    'Stage 1 pre-flight audit must remain strictly read-only',
  );
  assert.doesNotMatch(stage1.body, /^\s*kubectl\s+(get|patch)\s+pv\b/m, 'Stage 1 PV checks must pass through _kb_cluster to respect KUBE_CONTEXT');

  assert.match(stage1.body, /pvc/i, 'Stage 1 must inspect Kubernetes PVCs');
  assert.match(stage1.body, /local-path/i, 'Stage 1 must inspect host local-path storage directories');
  assert.match(stage1.body, /ctr|crictl|docker\s+images/i, 'Stage 1 must inspect cached MinIO container images');
  assert.match(stage1.body, /data\/|SERVER_DATA_DIR/i, 'Stage 1 must inspect server data/ backup directories');
  assert.match(stage1.body, /nginx/i, 'Stage 1 must inspect live Nginx/gateway routing');
  assert.match(stage1.body, /vietsign\.emr\.edu\.vn/, 'Stage 1 must check routing for vietsign.emr.edu.vn');
});

test('Stages 2-4 provision cluster-only Secret/minio-secret, apply manifests with PV Retain, and verify bucket policies', () => {
  const { blocks } = loadWizardContext();
  const [stage2, stage3, stage4] = [blocks[1], blocks[2], blocks[3]];

  // Stage 2: hidden secret entry / strong password generation -> cluster-only Secret/minio-secret
  assert.match(stage2.body, /ask_secret\s+MINIO_ROOT_PASSWORD\b/, 'Stage 2 must capture MINIO_ROOT_PASSWORD via ask_secret');
  assert.match(stage2.body, /minio-secret/, 'Stage 2 must target Secret/minio-secret');
  assert.match(stage2.body, /rootUser/, 'Stage 2 must set Secret key rootUser');
  assert.match(stage2.body, /rootPassword/, 'Stage 2 must set Secret key rootPassword');
  assert.match(stage2.body, /\bconfirm\b/, 'Stage 2 must confirm before creating/updating Secret/minio-secret');
  assert.doesNotMatch(stage2.body, /write_env\s+MINIO_ROOT_PASSWORD\b/, 'MINIO_ROOT_PASSWORD must never be written via write_env');
  assert.doesNotMatch(stage2.body, /write_env\s+MINIO_ROOT_USER\b/, 'MINIO_ROOT_USER must remain cluster-only');
  assert.doesNotMatch(stage2.body, /--from-literal=rootPassword=/, 'Avoid exposing rootPassword in kubectl argv via --from-literal');

  // Stage 3: apply updated K8s MinIO & ConfigMaps + patch PV reclaimPolicy: Retain (honoring KUBE_CONTEXT)
  assert.match(stage3.body, /k8s\/minio\.yaml/, 'Stage 3 must apply k8s/minio.yaml');
  assert.match(stage3.body, /k8s\/backend-configmap\.yaml/, 'Stage 3 must apply k8s/backend-configmap.yaml');
  assert.match(stage3.body, /k8s\/frontend-configmap\.yaml/, 'Stage 3 must apply k8s/frontend-configmap.yaml');
  assert.match(stage3.body, /persistentVolumeReclaimPolicy.*Retain/, 'Stage 3 must patch bound PV to reclaimPolicy: Retain');
  assert.match(stage3.body, /minio-data-minio-0/, 'Stage 3 must resolve bound PV from PVC minio-data-minio-0');
  assert.doesNotMatch(stage3.body, /\bkubectl\s+(get|patch)\s+pv\b/, 'Stage 3 PV commands must use _kb_cluster to respect KUBE_CONTEXT');
  assert.match(stage3.body, /\bconfirm\b/, 'Stage 3 must confirm before applying manifests and patching PV');

  // Stage 4: restart backend + confirm startup and bucket policies (200 public, 403 private)
  assert.match(stage4.body, /vietsign-backend/, 'Stage 4 must restart/verify deployment/vietsign-backend');
  assert.match(stage4.body, /\/minio\/health\/ready/, 'Stage 4 must verify MinIO readiness endpoint');
  assert.match(stage4.body, /curriculum-practice\//, 'Stage 4 must verify anonymous 403 on vietsign/curriculum-practice/*');
  assert.match(stage4.body, /vietsign-practice-private\//, 'Stage 4 must verify anonymous 403 on vietsign-practice-private/*');
  assert.match(stage4.body, /200/, 'Stage 4 must verify HTTP 200 public read on vietsign');
  assert.match(stage4.body, /403/, 'Stage 4 must verify HTTP 403 anonymous denial on private paths');
  assert.match(stage4.body, /\bconfirm\b/, 'Stage 4 must confirm before restarting deployments');
});

test('Stages 5-7 guide media ingestion from data/ + Google Drive and dry-run -> verified MySQL backup -> confirm -> apply', () => {
  const { stages, blocks } = loadWizardContext();
  const [stage5, stage6, stage7] = [blocks[4], blocks[5], blocks[6]];

  assert.match(stages, /scripts\/media-migration\/cli\.cjs/, 'Wizard must wire scripts/media-migration/cli.cjs');
  assert.match(stages, /sha256sum/, 'Wizard must compute backup checksum with sha256sum');

  // Stage 5: inspect & upload from server data/ and Google Drive into vietsign
  assert.match(stage5.body, /Google Drive/i, 'Stage 5 must guide Google Drive media recovery');
  assert.match(stage5.body, /data\/|PLAIN_SERVER_MEDIA_DIR|SERVER_DATA_DIR/i, 'Stage 5 must cover server data/ media recovery');
  assert.match(stage5.body, /ingest\s+--dry-run/, 'Stage 5 must preview ingestion in --dry-run mode first');
  assert.match(stage5.body, /ingest\s+--apply/, 'Stage 5 must upload via ingest --apply');
  assert.match(stage5.body, /\bconfirm\b/, 'Stage 5 must confirm before uploading objects to MinIO');
  assert.doesNotMatch(stage5.body, /--minio-secret-key/, 'Avoid passing MinIO secret key as a CLI argument');

  const openDriveIdx = stage5.body.indexOf('open_url');
  const askDriveDirIdx = stage5.body.indexOf('ask GDRIVE_MEDIA_DIR');
  assert.ok(
    openDriveIdx !== -1 && askDriveDirIdx !== -1 && openDriveIdx < askDriveDirIdx,
    'Stage 5 must open the Google Drive URL before asking for GDRIVE_MEDIA_DIR',
  );

  // Stage 6: migrate --dry-run -> mysqldump backup verification (strictly read-only DB stage)
  assert.match(stage6.body, /migrate\s+--dry-run/, 'Stage 6 must run DB URL migration in dry-run mode');
  assert.match(stage6.body, /mysqldump/, 'Stage 6 must take a verified MySQL dump backup');
  assert.match(stage6.body, /backup_sha256/, 'Stage 6 must compute and verify backup SHA-256');
  assert.doesNotMatch(stage6.body, /migrate\s+--apply/, 'Stage 6 dry-run/backup stage must not mutate MySQL');

  const dryRunIdx = stage6.body.indexOf('migrate --dry-run');
  const dumpIdx = stage6.body.indexOf('mysqldump');
  assert.ok(dryRunIdx !== -1 && dumpIdx !== -1 && dryRunIdx < dumpIdx, 'Stage 6 must run dry-run before mysqldump');

  // Stage 7: guarded apply requiring verified backup + explicit confirm
  assert.match(stage7.body, /--backup-file/, 'Stage 7 must pass --backup-file to apply mode');
  assert.match(stage7.body, /--backup-sha256/, 'Stage 7 must pass --backup-sha256 to apply mode');
  assert.match(stage7.body, /migrate\s+--apply/, 'Stage 7 must run migrate --apply');
  assert.doesNotMatch(stage7.body, /--db-url\s+["']?mysql:\/\//, 'Avoid passing MySQL password in --db-url CLI argument');
  const applyIdx = stage7.body.indexOf('_run_media_cli migrate --apply');
  const confirmBeforeApplyIdx = stage7.body.lastIndexOf('confirm', applyIdx);
  assert.ok(applyIdx !== -1 && confirmBeforeApplyIdx !== -1 && confirmBeforeApplyIdx < applyIdx, 'Stage 7 must confirm immediately before executing migrate --apply');
});

test('Stage 8 verifies MinIO readiness, /vocabularies/1930 HTTP 200/206 Range streaming, browser playback, and 403 privacy', () => {
  const { stages, blocks } = loadWizardContext();
  const stage8 = blocks[7];

  assert.match(stage8.body, /\/minio\/health\/ready/, 'Stage 8 must verify MinIO readiness');
  assert.match(stage8.body, /https:\/\/vietsign\.emr\.edu\.vn/, 'Stage 8 must target https://vietsign.emr.edu.vn');
  assert.match(stage8.body, /1930/, 'Stage 8 must default/verify vocabulary 1930');
  assert.match(stage8.body, /teaching-management\/vocabularies\//, 'Stage 8 must resolve video URL from the vocabulary API');
  assert.match(stage8.body, /Range:\s*bytes=0-1023/, 'Stage 8 must verify HTTP 206 with Range: bytes=0-1023');
  assert.match(stage8.body, /head_status"\s*==\s*"200"/, 'Stage 8 must explicitly assert HTTP 200 on resolved video URL');
  assert.match(stage8.body, /range_status"\s*==\s*"206"/, 'Stage 8 must explicitly assert HTTP 206 on Range request');
  assert.match(stages, /tr -d '\\r'/, 'HTTP status parsing must strip CRLF so Ubuntu mawk handles HTTP/2 headers cleanly');
  assert.doesNotMatch(stage8.body, /\bencodeURI\(/, 'Stage 8 must not double-encode already percent-encoded /uploads/* paths via encodeURI()');
  assert.match(stage8.body, /Không tải được video minh họa/, 'Stage 8 must confirm playback without the Vietnamese error banner');
  assert.match(stage8.body, /open_url/, 'Stage 8 must open /vocabularies/1930 in the browser for playback confirmation');
  assert.match(stage8.body, /curriculum-practice\//, 'Stage 8 must verify private curriculum-practice path returns 403');
  assert.match(stage8.body, /vietsign-practice-private\//, 'Stage 8 must verify private bucket returns 403');
  assert.match(stage8.body, /403/, 'Stage 8 must verify HTTP 403 on private MinIO paths');
  assert.match(stage8.body, /"401"\s*\|\|\s*"\$live_curr_proxy"\s*==\s*"403"/, 'Backend proxy anonymous guard returns 401 (authRequired) or 403');
  assert.match(stage8.body, /\bconfirm\b/, 'Stage 8 must require browser playback confirmation');
});

test('Stages 9-10 configure and verify a scheduled off-cluster backup cron job (mc mirror or rclone) covering both buckets', () => {
  const { blocks } = loadWizardContext();
  const [stage9, stage10] = [blocks[8], blocks[9]];

  assert.match(stage9.body, /BACKUP_TOOL/, 'Stage 9 must select mc or rclone');
  assert.match(stage9.body, /BACKUP_REMOTE_TARGET/, 'Stage 9 must capture off-cluster backup destination');
  assert.match(stage9.body, /ask_secret\s+BACKUP_REMOTE_SECRET_KEY\b/, 'Stage 9 must hide off-cluster secret input');
  assert.doesNotMatch(stage9.body, /write_env\s+BACKUP_REMOTE_SECRET_KEY\b/, 'Backup remote secret must never be written via write_env');

  assert.match(stage10.body, /mc\s+mirror/, 'Stage 10 must support mc mirror off-cluster sync');
  assert.match(stage10.body, /rclone\s+sync/, 'Stage 10 must support rclone off-cluster sync');
  assert.match(stage10.body, /\bvietsign\b/, 'Stage 10 must back up the vietsign bucket');
  assert.match(stage10.body, /vietsign-practice-private/, 'Stage 10 must back up the vietsign-practice-private bucket');
  assert.match(stage10.body, /export PATH=/, 'Generated cron backup script must set an explicit PATH for mc/rclone');
  assert.match(stage10.body, /printf '%q'/, 'Generated backup script and crontab entry must shell-escape paths/targets');
  assert.match(stage10.body, /crontab/, 'Stage 10 must install a scheduled cron entry');
  assert.match(stage10.body, /\bconfirm\b/, 'Stage 10 must confirm before installing backup script/cron and running verification');
});

test('bash safety, secret hygiene, static variable trace, and helper runtime invariants', () => {
  const { stages } = loadWizardContext();

  // CI workflows do not consume MinIO credentials; wizard must not call set_secret in stages
  assert.doesNotMatch(stages, /^\s*set_secret\b/m, 'Stages must not push MinIO credentials to GitHub Actions secrets');

  // Never commit known dev/legacy passwords or literal secrets
  for (const forbidden of ['vulinh3122001', 'Hust20232', 'minioadmin']) {
    assert.equal(stages.includes(forbidden), false, `Wizard must not embed literal credential "${forbidden}"`);
  }

  // EXIT trap tracking arrays must NOT be declared local inside run_wizard()
  assert.doesNotMatch(stages, /^\s*local\s+_WIZARD_(?:TMP_DIRS|BG_PIDS)=/m, 'Trap cleanup arrays must not be local to run_wizard()');

  // Avoid ShellCheck SC2155 / SC2012 / SIGPIPE patterns in authored stages
  assert.doesNotMatch(stages, /^\s*local\s+[A-Za-z_][A-Za-z0-9_]*="\$\(/m, 'Avoid SC2155: declare local separately from command substitution');
  assert.doesNotMatch(stages, /\bls\s+-lh\b[^\n]*\|\s*awk\b/, 'Avoid SC2012: do not parse ls output with awk');
  assert.doesNotMatch(stages, /\/dev\/urandom[^\n]*\|\s*head\b/, 'Avoid pipefail SIGPIPE (141) from infinite /dev/urandom piped into head');

  // Static trace of every ask / ask_secret variable
  const publicCaptures = [...stages.matchAll(/^\s*ask\s+([A-Z][A-Z0-9_]*)\b/gm)].map((m) => m[1]);
  const secretCaptures = [...stages.matchAll(/^\s*ask_secret\s+([A-Z][A-Z0-9_]*)\b/gm)].map((m) => m[1]);
  assert.ok(publicCaptures.length >= 10, 'Expected operator configuration captures via ask');
  assert.ok(secretCaptures.includes('MINIO_ROOT_PASSWORD'), 'Expected MINIO_ROOT_PASSWORD capture via ask_secret');

  for (const secretVar of secretCaptures) {
    assert.doesNotMatch(
      stages,
      new RegExp(`^\\s*write_env\\s+${secretVar}\\b`, 'm'),
      `Secret variable ${secretVar} must never be persisted via write_env`,
    );
    assert.doesNotMatch(
      stages,
      new RegExp(`\\b(echo|say|step|note|warn)\\b[^\\n]*\\$\\{?${secretVar}\\}?`),
      `Secret variable ${secretVar} must never be printed to terminal output`,
    );
  }

  const allCaptured = [...new Set([...publicCaptures, ...secretCaptures])];
  for (const varName of allCaptured) {
    const captureRe = new RegExp(`^\\s*ask(?:_secret)?\\s+${varName}\\b`, 'm');
    const captureMatch = captureRe.exec(stages);
    assert.ok(captureMatch, `Expected capture line for ${varName}`);
    const afterCapture = stages.slice(captureMatch.index + captureMatch[0].length);
    assert.match(afterCapture, new RegExp(`\\$\\{?${varName}\\b`), `Captured variable ${varName} must be consumed after capture`);
  }

  // Verify the URL resolver logic preserves already percent-encoded Vietnamese paths without double-encoding
  const resolverMatch = stages.match(/safePath = process\.env\.RAW_VIDEO_PATH\.replace\([\s\S]*?\);/);
  assert.ok(resolverMatch, 'Expected Stage 8 URL encoder snippet');
  const jsSnippet = resolverMatch[0].replaceAll("'\\''", "'");
  const alreadyEncoded = '/uploads/vocabularies/0439_%C3%A1c%20c%E1%BA%A3m.mp4';
  const rawVietnamese = '/uploads/vocabularies/0439_ác cảm.mp4';
  const strayPercent = '/uploads/vocabularies/100% ok.mp4';
  const encodeFn = new Function('raw', `const process = { env: { RAW_VIDEO_PATH: raw } }; const ${jsSnippet} return safePath;`);
  assert.equal(encodeFn(alreadyEncoded), alreadyEncoded, 'Already percent-encoded path must not be double-encoded');
  assert.equal(encodeFn(rawVietnamese), alreadyEncoded, 'Unencoded Vietnamese path must be percent-encoded cleanly');
  assert.equal(encodeFn(strayPercent), '/uploads/vocabularies/100%25%20ok.mp4', 'Stray literal % and space must be percent-encoded');

  // Verify bash runtime helpers under set -euo pipefail: EXIT trap, finite secret generator, and CRLF HTTP/2 status extraction
  const bashBin = findBashBinary();
  assert.ok(bashBin, 'A bash binary is required for helper runtime checks');
  const probeTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vietsign-wiz-trap-'));
  const runtimeCheck = spawnSync(
    bashBin,
    [
      '-c',
      `set -euo pipefail
       f() {
         _WIZARD_TMP_DIRS=("$1")
         _cleanup() { for d in "\${_WIZARD_TMP_DIRS[@]:-}"; do [[ -n "$d" && -d "$d" ]] && rm -rf "$d" || true; done; }
         trap _cleanup EXIT
       }
       f "$1"
       secret="$(dd if=/dev/urandom bs=24 count=1 2>/dev/null | od -An -tx1 | tr -d ' \\n')"
       [[ "\${#secret}" -eq 48 ]]
       status="$(printf 'HTTP/2 206\\r\\ncontent-range: bytes 0-1023/9999\\r\\n\\r\\n' | tr -d '\\r' | awk '/^HTTP\\//{code=$2} END{print code}')"
       [[ "$status" == "206" ]]`,
      '--',
      probeTmp,
    ],
    { encoding: 'utf8' },
  );
  assert.equal(runtimeCheck.status, 0, `Runtime helper check failed: ${runtimeCheck.stderr}`);
  assert.equal(fs.existsSync(probeTmp), false, 'EXIT trap must remove tracked temp directories after function return');

  // Optional shellcheck gate if installed on the runner
  const sc = spawnSync('shellcheck', ['--version'], { encoding: 'utf8' });
  if (!sc.error && sc.status === 0) {
    const lint = spawnSync('shellcheck', ['-x', WIZARD_PATH], { encoding: 'utf8' });
    assert.equal(lint.status, 0, `shellcheck failed:\n${lint.stdout}\n${lint.stderr}`);
  }
});

test('repeatable wizard is documented and linked from docs/minio/README.md and k8s/README.md', () => {
  const minioDoc = path.join(REPO_ROOT, 'docs', 'minio', 'README.md');
  const k8sDoc = path.join(REPO_ROOT, 'k8s', 'README.md');
  assert.ok(fs.existsSync(minioDoc), 'Expected docs/minio/README.md linking the rebuild wizard');
  assert.ok(fs.existsSync(k8sDoc), 'Expected k8s/README.md');

  const minioContent = fs.readFileSync(minioDoc, 'utf8');
  const k8sContent = fs.readFileSync(k8sDoc, 'utf8');
  assert.match(minioContent, /scripts\/minio\/rebuild-wizard\.sh/, 'docs/minio/README.md must link scripts/minio/rebuild-wizard.sh');
  assert.match(k8sContent, /scripts\/minio\/rebuild-wizard\.sh/, 'k8s/README.md must cross-link scripts/minio/rebuild-wizard.sh');
});
