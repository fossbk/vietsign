'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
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

function readWizard() {
  assert.ok(fs.existsSync(WIZARD_PATH), `Expected wizard script at ${WIZARD_PATH}`);
  const raw = fs.readFileSync(WIZARD_PATH);
  return { raw, text: raw.toString('utf8') };
}

function splitWizardSections(text) {
  const markerIdx = text.indexOf(STAGES_MARKER);
  assert.notEqual(markerIdx, -1, `Wizard must preserve the "${STAGES_MARKER}" marker`);
  return {
    library: text.slice(0, markerIdx),
    stages: text.slice(markerIdx),
  };
}

function extractStageBlocks(stagesText) {
  const matches = [...stagesText.matchAll(/^\s*stage\s+"([^"]+)"/gm)];
  return matches.map((match, idx) => {
    const start = match.index;
    const end = idx + 1 < matches.length ? matches[idx + 1].index : stagesText.length;
    return {
      index: idx + 1,
      title: match[1],
      body: stagesText.slice(start, end),
    };
  });
}

test('wizard script exists, uses LF line endings, preserves canonical wizard library, and passes bash -n', () => {
  const { raw, text } = readWizard();

  assert.equal(raw.includes(0x0d), false, 'Bash wizard script must use Unix LF line endings (no CR bytes)');
  assert.ok(text.startsWith('#!/usr/bin/env bash\n'), 'Wizard must start with #!/usr/bin/env bash');

  const { library, stages } = splitWizardSections(text);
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
  const actualStageCalls = [...stages.matchAll(/^\s*stage\s+"([^"]+)"/gm)].map((m) => m[1]);
  assert.ok(declaredStages >= 1, 'TOTAL_STAGES must be at least 1');
  assert.equal(
    actualStageCalls.length,
    declaredStages,
    `TOTAL_STAGES (${declaredStages}) must equal actual stage() count (${actualStageCalls.length})`,
  );

  const bashBin = findBashBinary();
  assert.ok(bashBin, 'A bash binary is required to verify shell syntax via bash -n');
  const syntax = spawnSync(bashBin, ['-n', WIZARD_PATH], { encoding: 'utf8' });
  assert.equal(syntax.status, 0, `bash -n failed:\n${syntax.stderr || syntax.stdout}`);
});

test('Stage 1 guides a strictly read-only server pre-flight audit covering K8s, local-path, images, data/, and Nginx', () => {
  const { text } = readWizard();
  const { stages } = splitWizardSections(text);
  const blocks = extractStageBlocks(stages);
  assert.ok(blocks.length >= 4, 'Expected at least 4 stages for pre-flight, secret, k8s apply, and bucket policy verification');

  const stage1 = blocks[0];
  assert.match(stage1.title, /pre-?flight|audit/i, 'Stage 1 title should identify pre-flight audit');

  // Strictly read-only: no cluster mutation commands in Stage 1
  assert.doesNotMatch(
    stage1.body,
    /\bkubectl\b[^\n]*\b(apply|patch|create|delete|replace|rollout\s+restart|scale)\b/,
    'Stage 1 pre-flight audit must remain strictly read-only',
  );

  // Must cover all 5 audit surfaces from Issue #7 AC 1
  assert.match(stage1.body, /pvc/i, 'Stage 1 must inspect Kubernetes PVCs');
  assert.match(stage1.body, /local-path/i, 'Stage 1 must inspect host local-path storage directories');
  assert.match(stage1.body, /ctr|crictl|docker\s+images/i, 'Stage 1 must inspect cached MinIO container images');
  assert.match(stage1.body, /data\/|SERVER_DATA_DIR/i, 'Stage 1 must inspect server data/ backup directories');
  assert.match(stage1.body, /nginx/i, 'Stage 1 must inspect live Nginx/gateway routing');
  assert.match(stage1.body, /vietsign\.emr\.edu\.vn/, 'Stage 1 must check routing for vietsign.emr.edu.vn');
});

test('Stages 2-4 provision cluster-only Secret/minio-secret, apply manifests with PV Retain, and verify bucket policies', () => {
  const { text } = readWizard();
  const { stages } = splitWizardSections(text);
  const blocks = extractStageBlocks(stages);
  assert.ok(blocks.length >= 4, 'Expected Stages 1-4');

  const stage2 = blocks[1];
  const stage3 = blocks[2];
  const stage4 = blocks[3];

  // Stage 2: hidden secret entry / strong password generation -> cluster-only Secret/minio-secret
  assert.match(stage2.body, /ask_secret\s+MINIO_ROOT_PASSWORD\b/, 'Stage 2 must capture MINIO_ROOT_PASSWORD via ask_secret');
  assert.match(stage2.body, /minio-secret/, 'Stage 2 must target Secret/minio-secret');
  assert.match(stage2.body, /rootUser/, 'Stage 2 must set Secret key rootUser');
  assert.match(stage2.body, /rootPassword/, 'Stage 2 must set Secret key rootPassword');
  assert.match(stage2.body, /\bconfirm\b/, 'Stage 2 must confirm before creating/updating Secret/minio-secret');
  assert.doesNotMatch(stage2.body, /write_env\s+MINIO_ROOT_PASSWORD\b/, 'MINIO_ROOT_PASSWORD must never be written via write_env');
  assert.doesNotMatch(stage2.body, /write_env\s+MINIO_ROOT_USER\b/, 'MINIO_ROOT_USER must remain cluster-only');
  assert.doesNotMatch(stage2.body, /--from-literal=rootPassword=/, 'Avoid exposing rootPassword in kubectl argv via --from-literal');

  // Stage 3: apply updated K8s MinIO & ConfigMaps + patch PV reclaimPolicy: Retain
  assert.match(stage3.body, /k8s\/minio\.yaml/, 'Stage 3 must apply k8s/minio.yaml');
  assert.match(stage3.body, /k8s\/backend-configmap\.yaml/, 'Stage 3 must apply k8s/backend-configmap.yaml');
  assert.match(stage3.body, /k8s\/frontend-configmap\.yaml/, 'Stage 3 must apply k8s/frontend-configmap.yaml');
  assert.match(stage3.body, /persistentVolumeReclaimPolicy.*Retain|Retain/, 'Stage 3 must patch bound PV to reclaimPolicy: Retain');
  assert.match(stage3.body, /minio-data-minio-0/, 'Stage 3 must resolve bound PV from PVC minio-data-minio-0');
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

test('Stages 5-6 guide media ingestion from data/ + Google Drive and dry-run -> verified MySQL backup -> confirm -> apply', () => {
  const { text } = readWizard();
  const { stages } = splitWizardSections(text);
  const blocks = extractStageBlocks(stages);
  assert.ok(blocks.length >= 6, 'Expected Stages 5-6 for media recovery and DB URL migration');

  const stage5 = blocks[4];
  const stage6 = blocks[5];

  // Stage 5: inspect & upload from server data/ and Google Drive into vietsign via #6 CLI
  assert.match(stage5.body, /Google Drive/i, 'Stage 5 must guide Google Drive media recovery');
  assert.match(stage5.body, /data\/|PLAIN_SERVER_MEDIA_DIR|SERVER_DATA_DIR/i, 'Stage 5 must cover server data/ media recovery');
  assert.match(stage5.body, /scripts\/media-migration\/cli\.cjs/, 'Stage 5 must invoke scripts/media-migration/cli.cjs');
  assert.match(stage5.body, /ingest\s+--dry-run/, 'Stage 5 must preview ingestion in --dry-run mode first');
  assert.match(stage5.body, /ingest\s+--apply/, 'Stage 5 must upload via ingest --apply');
  assert.match(stage5.body, /\bconfirm\b/, 'Stage 5 must confirm before uploading objects to MinIO');
  assert.doesNotMatch(stage5.body, /--minio-secret-key/, 'Avoid passing MinIO secret key as a CLI argument');

  // open_url for Google Drive must precede asking for local Google Drive directory
  const openDriveIdx = stage5.body.indexOf('open_url');
  const askDriveDirIdx = stage5.body.indexOf('ask GDRIVE_MEDIA_DIR');
  assert.ok(openDriveIdx !== -1 && askDriveDirIdx !== -1 && openDriveIdx < askDriveDirIdx,
    'Stage 5 must open the Google Drive URL before asking for GDRIVE_MEDIA_DIR');

  // Stage 6: migrate --dry-run -> mysqldump backup verification -> confirm -> migrate --apply
  assert.match(stage6.body, /scripts\/media-migration\/cli\.cjs/, 'Stage 6 must invoke scripts/media-migration/cli.cjs');
  assert.match(stage6.body, /migrate\s+--dry-run/, 'Stage 6 must run DB URL migration in dry-run mode');
  assert.match(stage6.body, /mysqldump/, 'Stage 6 must guide/take a MySQL dump backup');
  assert.match(stages, /sha256sum/, 'Wizard must compute backup checksum with sha256sum');
  assert.match(stage6.body, /backup_sha256|--backup-sha256/, 'Stage 6 must verify backup SHA-256 before apply');
  assert.match(stage6.body, /--backup-file/, 'Stage 6 must pass --backup-file to apply mode');
  assert.match(stage6.body, /--backup-sha256/, 'Stage 6 must pass --backup-sha256 to apply mode');
  assert.match(stage6.body, /migrate\s+--apply/, 'Stage 6 must run migrate --apply');
  assert.doesNotMatch(stage6.body, /--db-url\s+["']?mysql:\/\//, 'Avoid passing MySQL password in --db-url CLI argument');

  const dryRunIdx = stage6.body.indexOf('migrate --dry-run');
  const dumpIdx = stage6.body.indexOf('mysqldump');
  const applyIdx = stage6.body.indexOf('migrate --apply');
  const confirmBeforeApplyIdx = stage6.body.lastIndexOf('confirm', applyIdx);
  assert.ok(dryRunIdx !== -1 && dumpIdx !== -1 && applyIdx !== -1, 'Stage 6 must include dry-run, mysqldump, and apply');
  assert.ok(dryRunIdx < dumpIdx, 'Stage 6 must run dry-run before taking backup and applying');
  assert.ok(dumpIdx < confirmBeforeApplyIdx && confirmBeforeApplyIdx < applyIdx,
    'Stage 6 must require explicit confirm between MySQL backup verification and migrate --apply');
});

test('Stage 7 verifies MinIO readiness, /vocabularies/1930 HTTP 200/206 Range streaming, browser playback, and 403 privacy', () => {
  const { text } = readWizard();
  const { stages } = splitWizardSections(text);
  const blocks = extractStageBlocks(stages);
  assert.ok(blocks.length >= 8, 'Expected all 8 stages including live verification and off-cluster backup');

  const stage7 = blocks[6];
  assert.match(stage7.body, /\/minio\/health\/ready/, 'Stage 7 must verify MinIO readiness');
  assert.match(stage7.body, /https:\/\/vietsign\.emr\.edu\.vn/, 'Stage 7 must target https://vietsign.emr.edu.vn');
  assert.match(stage7.body, /1930/, 'Stage 7 must default/verify vocabulary 1930');
  assert.match(stage7.body, /teaching-management\/vocabularies\//, 'Stage 7 must resolve video URL from the vocabulary API');
  assert.match(stage7.body, /Range:\s*bytes=0-1023/, 'Stage 7 must verify HTTP 206 with Range: bytes=0-1023');
  assert.match(stage7.body, /200/, 'Stage 7 must check HTTP 200');
  assert.match(stage7.body, /206/, 'Stage 7 must check HTTP 206 Partial Content');
  assert.match(stage7.body, /Không tải được video minh họa/, 'Stage 7 must confirm playback without the Vietnamese error banner');
  assert.match(stage7.body, /open_url/, 'Stage 7 must open /vocabularies/1930 in the browser for playback confirmation');
  assert.match(stage7.body, /curriculum-practice\//, 'Stage 7 must verify private curriculum-practice path returns 403');
  assert.match(stage7.body, /vietsign-practice-private\//, 'Stage 7 must verify private bucket returns 403');
  assert.match(stage7.body, /403/, 'Stage 7 must check HTTP 403 on private paths');
  assert.match(stage7.body, /\bconfirm\b/, 'Stage 7 must require browser playback confirmation');
});

test('Stage 8 configures and verifies a scheduled off-cluster backup cron job (mc mirror or rclone) covering both buckets', () => {
  const { text } = readWizard();
  const { stages } = splitWizardSections(text);
  const blocks = extractStageBlocks(stages);
  assert.ok(blocks.length >= 8, 'Expected Stage 8 for off-cluster backups');

  const stage8 = blocks[7];
  assert.match(stage8.body, /mc\s+mirror/, 'Stage 8 must support mc mirror off-cluster sync');
  assert.match(stage8.body, /rclone/, 'Stage 8 must support rclone off-cluster sync');
  assert.match(stage8.body, /\bvietsign\b/, 'Stage 8 must back up the vietsign bucket');
  assert.match(stage8.body, /vietsign-practice-private/, 'Stage 8 must back up the vietsign-practice-private bucket');
  assert.match(stage8.body, /crontab/, 'Stage 8 must install a scheduled cron entry');
  assert.match(stage8.body, /\bconfirm\b/, 'Stage 8 must confirm before installing backup script/cron and running verification');
  assert.doesNotMatch(stage8.body, /write_env\s+BACKUP_REMOTE_SECRET_KEY\b/, 'Backup remote secret must never be written via write_env');
});

test('static security and variable trace: secrets stay masked/uncommitted and every captured value lands in its target', () => {
  const { text } = readWizard();
  const { stages } = splitWizardSections(text);

  // CI workflows do not consume MinIO credentials; wizard must not call set_secret in stages
  assert.doesNotMatch(stages, /^\s*set_secret\b/m, 'Stages must not push MinIO credentials to GitHub Actions secrets');

  // Never commit known dev/legacy passwords or literal secrets
  for (const forbidden of ['vulinh3122001', 'Hust20232', 'minioadmin']) {
    assert.equal(stages.includes(forbidden), false, `Wizard must not embed literal credential "${forbidden}"`);
  }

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

  // Every captured variable must actually be consumed in its intended target after capture
  const allCaptured = [...new Set([...publicCaptures, ...secretCaptures])];
  for (const varName of allCaptured) {
    const captureRe = new RegExp(`^\\s*ask(?:_secret)?\\s+${varName}\\b`, 'm');
    const captureMatch = captureRe.exec(stages);
    assert.ok(captureMatch, `Expected capture line for ${varName}`);
    const afterCapture = stages.slice(captureMatch.index + captureMatch[0].length);
    const usageRe = new RegExp(`\\$\\{?${varName}\\b`);
    assert.match(afterCapture, usageRe, `Captured variable ${varName} must be consumed after capture (no orphaned asks)`);
  }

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
