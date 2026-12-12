const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  normalizeObjectKey,
  parseLegacyMediaUrl,
  detectContentType,
} = require('../../scripts/media-migration/urlRules.cjs');
const {
  ingestMedia,
  parseSourceSpec,
} = require('../../scripts/media-migration/ingest.cjs');
const { LEGACY_MEDIA_TABLES } = require('../../scripts/media-migration/tables.cjs');
const {
  validateBackupGuard,
  migrateDatabaseMedia,
} = require('../../scripts/media-migration/migrate.cjs');
const { parseCliArgs } = require('../../scripts/media-migration/cli.cjs');

test('parseLegacyMediaUrl rewrites wesign.ibme.edu.vn URL with double slash and Vietnamese UTF-8 NFC', () => {
  const result = parseLegacyMediaUrl(
    'https://wesign.ibme.edu.vn/upload/vocabularies//0439_%C3%A1c%20c%E1%BA%A3m.mp4',
  );

  assert.equal(result.kind, 'legacy');
  assert.equal(result.objectKey, 'vocabularies/0439_ác cảm.mp4');
  assert.equal(result.objectKey, result.objectKey.normalize('NFC'));
  assert.equal(result.targetUrl, '/uploads/vocabularies/0439_%C3%A1c%20c%E1%BA%A3m.mp4');
});

test('parseLegacyMediaUrl normalizes NFD Vietnamese percent-encoding to UTF-8 NFC and preserves filename spaces', () => {
  const nfdResult = parseLegacyMediaUrl(
    'https://wesign.ibme.edu.vn/upload/hust-app//Banner%20Khuye%CC%82%CC%81n%20Ma%CC%83i%20Te%CC%82%CC%81t.png',
  );
  assert.equal(nfdResult.kind, 'legacy');
  assert.equal(nfdResult.objectKey, 'hust-app/Banner Khuyến Mãi Tết.png');
  assert.equal(
    nfdResult.targetUrl,
    '/uploads/hust-app/Banner%20Khuy%E1%BA%BFn%20M%C3%A3i%20T%E1%BA%BFt.png',
  );

  const trailingSpace = parseLegacyMediaUrl(
    'https://wesign.ibme.edu.vn/upload/media-general//Vui%20m%E1%BB%ABng0%20.jpg',
  );
  assert.equal(trailingSpace.kind, 'legacy');
  assert.equal(trailingSpace.objectKey, 'media-general/Vui mừng0 .jpg');
  assert.equal(trailingSpace.targetUrl, '/uploads/media-general/Vui%20m%E1%BB%ABng0%20.jpg');
});

test('parseLegacyMediaUrl rewrites localhost:8080/upload/vietsign and localhost:9000/vietsign patterns', () => {
  const uploadProxy = parseLegacyMediaUrl(
    'http://localhost:8080/upload/vietsign/question/1773944658117-689320217.png',
  );
  assert.equal(uploadProxy.kind, 'legacy');
  assert.equal(uploadProxy.objectKey, 'question/1773944658117-689320217.png');
  assert.equal(uploadProxy.targetUrl, '/uploads/question/1773944658117-689320217.png');

  const directMinio = parseLegacyMediaUrl(
    'http://localhost:9000/vietsign/1774282534967-691941042.webm',
  );
  assert.equal(directMinio.kind, 'legacy');
  assert.equal(directMinio.objectKey, '1774282534967-691941042.webm');
  assert.equal(directMinio.targetUrl, '/uploads/1774282534967-691941042.webm');

  const repeatedSlashes = parseLegacyMediaUrl(
    'http://localhost:8080/upload/vietsign///Data_FSL//clip%201.mp4',
  );
  assert.equal(repeatedSlashes.kind, 'legacy');
  assert.equal(repeatedSlashes.objectKey, 'Data_FSL/clip 1.mp4');
  assert.equal(repeatedSlashes.targetUrl, '/uploads/Data_FSL/clip%201.mp4');

  const customBucket = parseLegacyMediaUrl(
    'http://localhost:9000/vietsign/1774282534967-691941042.webm',
    { bucketName: 'media-mig-test-123' },
  );
  assert.equal(customBucket.kind, 'legacy');
  assert.equal(customBucket.objectKey, '1774282534967-691941042.webm');
  assert.equal(customBucket.targetUrl, '/uploads/1774282534967-691941042.webm');
});

test('parseLegacyMediaUrl classifies already-relative, empty, non-legacy, traversal, query/hash, and malformed legacy URLs', () => {
  assert.equal(parseLegacyMediaUrl('/uploads/Data_FSL/1234.mp4').kind, 'already_relative');
  assert.equal(
    parseLegacyMediaUrl('/uploads/vocabularies/0439_%C3%A1c%20c%E1%BA%A3m.mp4').kind,
    'already_relative',
  );
  assert.equal(parseLegacyMediaUrl(null).kind, 'empty');
  assert.equal(parseLegacyMediaUrl('   ').kind, 'empty');
  assert.equal(parseLegacyMediaUrl('https://www.youtube.com/watch?v=abc').kind, 'non_legacy');
  assert.equal(parseLegacyMediaUrl('https://qipedc.moet.gov.vn/videos/D0001.mp4').kind, 'non_legacy');
  assert.equal(parseLegacyMediaUrl('/curriculum-media/v1/ca.webp').kind, 'non_legacy');

  assert.equal(
    parseLegacyMediaUrl('https://wesign.ibme.edu.vn/upload/vocabularies//bad%ZZ.mp4').kind,
    'invalid_legacy',
  );
  assert.equal(
    parseLegacyMediaUrl('https://wesign.ibme.edu.vn/upload/vocabularies/%2e%2e/secret.mp4').kind,
    'invalid_legacy',
  );
  // Regression: nested dot-segment traversal must NOT be silently resolved by new URL()
  assert.equal(
    parseLegacyMediaUrl('http://localhost:9000/vietsign/a/%2e%2e/secret.mp4').kind,
    'invalid_legacy',
  );
  assert.equal(
    parseLegacyMediaUrl('https://wesign.ibme.edu.vn/upload/vocabularies/sub/../secret.mp4').kind,
    'invalid_legacy',
  );
  // Regression: query strings and fragments must NOT be silently stripped
  assert.equal(
    parseLegacyMediaUrl('https://wesign.ibme.edu.vn/upload/vocabularies//clip.mp4?token=1').kind,
    'invalid_legacy',
  );
  assert.equal(
    parseLegacyMediaUrl('https://wesign.ibme.edu.vn/upload/vocabularies//clip.mp4#t=5').kind,
    'invalid_legacy',
  );
  assert.equal(
    parseLegacyMediaUrl('https://wesign.ibme.edu.vn/upload///').kind,
    'invalid_legacy',
  );
});

test('detectContentType maps media and document extensions accurately', () => {
  assert.equal(detectContentType('vocabularies/0439_ác cảm.mp4'), 'video/mp4');
  assert.equal(detectContentType('1774282534967.WEBM'), 'video/webm');
  assert.equal(detectContentType('hust-app/cu_qua.jpg'), 'image/jpeg');
  assert.equal(detectContentType('hust-app/download.jpeg'), 'image/jpeg');
  assert.equal(detectContentType('hust-app/0097_cap_sach.png'), 'image/png');
  assert.equal(detectContentType('hust-app/clip.webp'), 'image/webp');
  assert.equal(
    detectContentType('hust-app/TV kể chuyện hai dê qua cầu.pptx'),
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  );
  assert.equal(detectContentType('others/unknown.bin'), 'application/octet-stream');
});

test('normalizeObjectKey converts NFD paths and rejects unsafe segments', () => {
  const nfdKey = 'hust-app/Banner Khuye\u0302\u0301n Ma\u0303i Te\u0302\u0301t.png';
  assert.equal(normalizeObjectKey(nfdKey), 'hust-app/Banner Khuyến Mãi Tết.png');
  assert.throws(() => normalizeObjectKey('../secret.mp4'), /Unsafe/);
  assert.throws(() => normalizeObjectKey('vocabularies//../x.mp4'), /Unsafe/);
  assert.throws(() => normalizeObjectKey('///'), /empty/);
});

function createFakeStorage(initialObjects = {}) {
  const objects = new Map();
  for (const [key, entry] of Object.entries(initialObjects)) {
    const body = Buffer.isBuffer(entry.body) ? entry.body : Buffer.from(entry.body);
    objects.set(key, {
      key,
      body,
      size: body.length,
      etag: entry.etag || crypto.createHash('md5').update(body).digest('hex'),
      contentType: entry.contentType || 'application/octet-stream',
    });
  }

  return {
    objects,
    async listObjects(_bucketName) {
      return [...objects.values()].map((item) => ({
        key: item.key,
        size: item.size,
        etag: item.etag,
      }));
    },
    async objectExists(_bucketName, key) {
      return objects.has(key);
    },
    async getObjectSha256(_bucketName, key) {
      const item = objects.get(key);
      if (!item) throw new Error(`Missing object: ${key}`);
      return crypto.createHash('sha256').update(item.body).digest('hex');
    },
    async putFile(_bucketName, key, localPath, metadata) {
      const body = fs.readFileSync(localPath);
      objects.set(key, {
        key,
        body,
        size: body.length,
        etag: crypto.createHash('md5').update(body).digest('hex'),
        contentType: metadata.contentType,
      });
    },
  };
}

test('ingestMedia normalizes NFD Vietnamese filenames to NFC, skips identical objects, refuses to overwrite mismatches, and sets Content-Type', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vietsign-ingest-'));
  try {
    const vocabDir = path.join(tmpDir, 'vocabularies');
    const hustDir = path.join(tmpDir, 'hust-app');
    fs.mkdirSync(vocabDir, { recursive: true });
    fs.mkdirSync(hustDir, { recursive: true });

    const nfdFilename = '0439_a\u0301c ca\u0309m.mp4';
    const videoBytes = Buffer.from('fake-mp4-content-ac-cam');
    fs.writeFileSync(path.join(vocabDir, nfdFilename), videoBytes);

    const sameBytes = Buffer.from('same-image-bytes');
    fs.writeFileSync(path.join(hustDir, 'cu_qua.jpg'), sameBytes);

    const localConflictBytes = Buffer.from('new-conflicting-png-bytes');
    const remoteOriginalBytes = Buffer.from('existing-remote-png-bytes');
    fs.writeFileSync(path.join(hustDir, '0097_cap_sach.png'), localConflictBytes);

    fs.writeFileSync(path.join(hustDir, '.DS_Store'), Buffer.from('junk'));

    const storage = createFakeStorage({
      'hust-app/cu_qua.jpg': { body: sameBytes, contentType: 'image/jpeg' },
      'hust-app/0097_cap_sach.png': { body: remoteOriginalBytes, contentType: 'image/png' },
    });

    const dryReport = await ingestMedia({
      sources: [parseSourceSpec(tmpDir)],
      storage,
      bucketName: 'vietsign',
      apply: false,
    });

    assert.equal(dryReport.mode, 'dry-run');
    assert.equal(dryReport.summary.scannedFiles, 3);
    assert.equal(dryReport.summary.skippedJunk, 1);
    assert.equal(dryReport.summary.alreadyPresent, 1);
    assert.equal(dryReport.summary.toUpload, 1);
    assert.equal(dryReport.summary.uploaded, 0);
    assert.equal(dryReport.summary.conflicts, 1);
    assert.equal(dryReport.toUpload[0].objectKey, 'vocabularies/0439_ác cảm.mp4');
    assert.equal(dryReport.toUpload[0].contentType, 'video/mp4');
    assert.equal(storage.objects.has('vocabularies/0439_ác cảm.mp4'), false);

    const applyReport = await ingestMedia({
      sources: [parseSourceSpec(tmpDir)],
      storage,
      bucketName: 'vietsign',
      apply: true,
    });

    assert.equal(applyReport.mode, 'apply');
    assert.equal(applyReport.summary.uploaded, 1);
    assert.equal(applyReport.summary.conflicts, 1);
    const uploaded = storage.objects.get('vocabularies/0439_ác cảm.mp4');
    assert.ok(uploaded);
    assert.equal(uploaded.contentType, 'video/mp4');
    assert.deepEqual(uploaded.body, videoBytes);
    assert.deepEqual(storage.objects.get('hust-app/0097_cap_sach.png').body, remoteOriginalBytes);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('ingestMedia supports prefix=dir mappings, rejects raw MinIO XL storage dirs, and detects source key collisions', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vietsign-ingest-edge-'));
  try {
    const driveFolder = path.join(tmpDir, 'gdrive-export');
    const secondFolder = path.join(tmpDir, 'second-export');
    const rawMinioDir = path.join(tmpDir, 'raw-minio');
    fs.mkdirSync(driveFolder, { recursive: true });
    fs.mkdirSync(secondFolder, { recursive: true });
    fs.mkdirSync(path.join(rawMinioDir, '.minio.sys'), { recursive: true });

    fs.writeFileSync(path.join(driveFolder, 'clip.mp4'), Buffer.from('version-1'));
    fs.writeFileSync(path.join(secondFolder, 'clip.mp4'), Buffer.from('version-2-different'));

    const storage = createFakeStorage();

    await assert.rejects(
      () => ingestMedia({ sources: [parseSourceSpec(rawMinioDir)], storage, apply: false }),
      /raw MinIO/i,
    );

    const collisionReport = await ingestMedia({
      sources: [
        parseSourceSpec(`vocabularies=${driveFolder}`),
        parseSourceSpec(`vocabularies=${secondFolder}`),
      ],
      storage,
      apply: true,
    });

    assert.equal(collisionReport.summary.sourceCollisions, 1);
    assert.equal(collisionReport.summary.scannedFiles, 2);
    assert.equal(collisionReport.summary.uploaded, 0);
    assert.equal(storage.objects.has('vocabularies/clip.mp4'), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('ingestMedia verifies multipart-ETag remote objects by SHA-256 without overwriting mismatches', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vietsign-multipart-'));
  try {
    const dir = path.join(tmpDir, 'vocabularies');
    fs.mkdirSync(dir, { recursive: true });
    const sameBytes = Buffer.from('multipart-same-video-bytes');
    const diffLocal = Buffer.from('multipart-local-diff-bytes');
    const diffRemote = Buffer.from('multipart-remote-xxx-bytes');
    assert.equal(diffLocal.length, diffRemote.length);

    fs.writeFileSync(path.join(dir, 'same.mp4'), sameBytes);
    fs.writeFileSync(path.join(dir, 'diff.mp4'), diffLocal);

    const storage = createFakeStorage({
      'vocabularies/same.mp4': {
        body: sameBytes,
        etag: '"deadbeefdeadbeefdeadbeefdeadbeef-2"',
        contentType: 'video/mp4',
      },
      'vocabularies/diff.mp4': {
        body: diffRemote,
        etag: '"cafebabecafebabecafebabecafebabe-2"',
        contentType: 'video/mp4',
      },
    });

    const report = await ingestMedia({
      sources: [parseSourceSpec(tmpDir)],
      storage,
      apply: true,
    });

    assert.equal(report.summary.alreadyPresent, 1);
    assert.equal(report.summary.conflicts, 1);
    assert.equal(report.summary.uploaded, 0);
    assert.match(report.conflicts[0].reason, /SHA-256 mismatch/);
    assert.deepEqual(storage.objects.get('vocabularies/diff.mp4').body, diffRemote);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

function createFakeDb(tableRowsByName) {
  const tables = new Map();
  for (const [name, rows] of Object.entries(tableRowsByName)) {
    tables.set(name, rows.map((row) => ({ ...row })));
  }

  let snapshot = null;
  let writeCount = 0;

  return {
    tables,
    get writeCount() {
      return writeCount;
    },
    async beginTransaction() {
      snapshot = new Map();
      for (const [name, rows] of tables.entries()) {
        snapshot.set(name, rows.map((row) => ({ ...row })));
      }
    },
    async commit() {
      snapshot = null;
    },
    async rollback() {
      if (snapshot) {
        tables.clear();
        for (const [name, rows] of snapshot.entries()) {
          tables.set(name, rows);
        }
        snapshot = null;
      }
    },
    async query(sql) {
      const match = sql.match(/FROM `([^`]+)`/i);
      if (!match) throw new Error(`Unexpected query: ${sql}`);
      const tableName = match[1];
      if (!tables.has(tableName)) {
        const err = new Error(`Table '${tableName}' doesn't exist`);
        err.code = 'ER_NO_SUCH_TABLE';
        throw err;
      }
      return [tables.get(tableName).map((row) => ({ ...row }))];
    },
    async execute(sql, params) {
      const match = sql.match(
        /^UPDATE `([^`]+)` SET `([^`]+)` = \? WHERE `([^`]+)` = \? AND `([^`]+)` = \?$/i,
      );
      if (!match) throw new Error(`Unexpected execute SQL: ${sql}`);
      const [, tableName, column, pkCol] = match;
      const [newValue, pkValue, expectedOldValue] = params;
      const rows = tables.get(tableName) || [];
      let affectedRows = 0;
      for (const row of rows) {
        if (row[pkCol] === pkValue && row[column] === expectedOldValue) {
          row[column] = newValue;
          affectedRows += 1;
          writeCount += 1;
        }
      }
      return [{ affectedRows }];
    },
  };
}

function buildAllTwelveTablesFixture(overrides = {}) {
  const base = {};
  for (const spec of LEGACY_MEDIA_TABLES) {
    base[spec.table] = overrides[spec.table] || [];
  }
  return base;
}

const VALID_SQL_DUMP_FIXTURE =
  '-- MySQL dump 10.13  Distrib 8.0.36\n/*!40101 SET NAMES utf8mb4 */;\nCREATE TABLE vocabulary_video (vocabulary_video_id BIGINT);\n';

test('LEGACY_MEDIA_TABLES covers all 12 expected legacy media tables', () => {
  assert.deepEqual(
    LEGACY_MEDIA_TABLES.map((t) => t.table),
    [
      'vocabulary_video',
      'vocabulary_image',
      'part_video',
      'part_image',
      'question',
      'answer',
      'topic',
      'user',
      'lesson',
      'class_room',
      'data_collection',
      'question_exam_user_mapping',
    ],
  );
});

test('migrateDatabaseMedia dry-run scans all 12 tables with zero DB writes and distinguishes row counts from field counts', async () => {
  const db = createFakeDb(
    buildAllTwelveTablesFixture({
      vocabulary_video: [
        {
          vocabulary_video_id: 1872,
          video_location:
            'https://wesign.ibme.edu.vn/upload/vocabularies//0439_%C3%A1c%20c%E1%BA%A3m.mp4',
        },
        {
          vocabulary_video_id: 1873,
          video_location: 'https://wesign.ibme.edu.vn/upload/vocabularies//missing_word.mp4',
        },
        {
          vocabulary_video_id: 1874,
          video_location: '/uploads/Data_FSL/already.mp4',
        },
      ],
      question: [
        {
          question_id: 71,
          image_location:
            'http://localhost:8080/upload/vietsign/question/1773944658117-689320217.png',
          video_location:
            'https://wesign.ibme.edu.vn/upload/vocabularies//0439_%C3%A1c%20c%E1%BA%A3m.mp4',
        },
      ],
      question_exam_user_mapping: [
        {
          question_exam_user_id: 10,
          minio_path: 'http://localhost:9000/vietsign/1774282534967-691941042.webm',
        },
      ],
      user: [
        {
          user_id: 9,
          avatar_location:
            'https://wesign.ibme.edu.vn/upload/hust-app//Banner%20Khuye%CC%82%CC%81n%20Ma%CC%83i%20Te%CC%82%CC%81t.png',
        },
      ],
    }),
  );

  const storage = createFakeStorage({
    'vocabularies/0439_ác cảm.mp4': { body: 'mp4', contentType: 'video/mp4' },
    'question/1773944658117-689320217.png': { body: 'png', contentType: 'image/png' },
    '1774282534967-691941042.webm': { body: 'webm', contentType: 'video/webm' },
    'hust-app/Banner Khuyến Mãi Tết.png': { body: 'png', contentType: 'image/png' },
  });

  const report = await migrateDatabaseMedia({
    db,
    storage,
    bucketName: 'vietsign',
    apply: false,
  });

  assert.equal(report.mode, 'dry-run');
  assert.equal(db.writeCount, 0);
  assert.equal(report.summary.tablesScanned, 12);
  assert.equal(report.summary.rowsScanned, 6);
  // question #71 has 2 matched URL fields on 1 row -> 4 distinct matched rows, 5 matched fields
  assert.equal(report.summary.matchedRows, 4);
  assert.equal(report.summary.matchedFields, 5);
  assert.equal(report.summary.updatedRows, 0);
  assert.equal(report.summary.updatedFields, 0);
  assert.equal(report.summary.alreadyRelativeRows, 1);
  assert.equal(report.summary.alreadyRelativeFields, 1);
  assert.equal(report.summary.missingMediaRows, 1);
  assert.equal(report.summary.missingMediaFields, 1);
  assert.deepEqual(report.missingMedia, [
    {
      table: 'vocabulary_video',
      primaryKeyColumn: 'vocabulary_video_id',
      primaryKey: 1873,
      column: 'video_location',
      originalUrl: 'https://wesign.ibme.edu.vn/upload/vocabularies//missing_word.mp4',
      expectedObjectKey: 'vocabularies/missing_word.mp4',
      targetUrl: '/uploads/vocabularies/missing_word.mp4',
    },
  ]);
});

test('migrateDatabaseMedia apply enforces backup guard, rewrites only verified objects, leaves missing rows untouched, and is idempotent on repeat run', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vietsign-backup-guard-'));
  try {
    const emptyBackup = path.join(tmpDir, 'empty.sql');
    fs.writeFileSync(emptyBackup, '');
    const nonSqlBackup = path.join(tmpDir, 'bogus.txt');
    fs.writeFileSync(nonSqlBackup, 'not a database dump');
    const validBackup = path.join(tmpDir, 'vietsign-backup.sql');
    fs.writeFileSync(validBackup, VALID_SQL_DUMP_FIXTURE);

    const db = createFakeDb(
      buildAllTwelveTablesFixture({
        vocabulary_video: [
          {
            vocabulary_video_id: 1872,
            video_location:
              'https://wesign.ibme.edu.vn/upload/vocabularies//0439_%C3%A1c%20c%E1%BA%A3m.mp4',
          },
          {
            vocabulary_video_id: 1873,
            video_location: 'https://wesign.ibme.edu.vn/upload/vocabularies//missing_word.mp4',
          },
          {
            vocabulary_video_id: 1874,
            video_location: '/uploads/Data_FSL/already.mp4',
          },
        ],
      }),
    );

    const storage = createFakeStorage({
      'vocabularies/0439_ác cảm.mp4': { body: 'mp4', contentType: 'video/mp4' },
    });

    await assert.rejects(
      () => migrateDatabaseMedia({ db, storage, apply: true }),
      /backup/i,
    );
    await assert.rejects(
      () => migrateDatabaseMedia({ db, storage, apply: true, backupFile: emptyBackup }),
      /empty/i,
    );
    await assert.rejects(
      () => migrateDatabaseMedia({ db, storage, apply: true, backupFile: nonSqlBackup }),
      /SQL dump/i,
    );
    await assert.rejects(
      () =>
        migrateDatabaseMedia({
          db,
          storage,
          apply: true,
          backupFile: path.join(tmpDir, 'nope.sql'),
        }),
      /exist/i,
    );
    assert.equal(db.writeCount, 0);

    const firstApply = await migrateDatabaseMedia({
      db,
      storage,
      apply: true,
      backupFile: validBackup,
    });
    assert.equal(firstApply.mode, 'apply');
    assert.equal(firstApply.summary.updatedRows, 1);
    assert.equal(firstApply.summary.updatedFields, 1);
    assert.equal(firstApply.summary.missingMediaRows, 1);
    assert.equal(firstApply.summary.alreadyRelativeRows, 1);
    assert.ok(firstApply.backup && firstApply.backup.sha256.length === 64);
    assert.equal(
      db.tables.get('vocabulary_video')[0].video_location,
      '/uploads/vocabularies/0439_%C3%A1c%20c%E1%BA%A3m.mp4',
    );
    assert.equal(
      db.tables.get('vocabulary_video')[1].video_location,
      'https://wesign.ibme.edu.vn/upload/vocabularies//missing_word.mp4',
    );
    assert.equal(
      db.tables.get('vocabulary_video')[2].video_location,
      '/uploads/Data_FSL/already.mp4',
    );

    storage.objects.set('vocabularies/missing_word.mp4', {
      key: 'vocabularies/missing_word.mp4',
      body: Buffer.from('added-mp4'),
      size: 9,
      etag: crypto.createHash('md5').update('added-mp4').digest('hex'),
      contentType: 'video/mp4',
    });

    const writesBeforeSecond = db.writeCount;
    const secondApply = await migrateDatabaseMedia({
      db,
      storage,
      apply: true,
      backupFile: validBackup,
    });
    assert.equal(secondApply.summary.updatedRows, 1);
    assert.equal(secondApply.summary.alreadyRelativeRows, 2);
    assert.equal(secondApply.summary.missingMediaRows, 0);
    assert.equal(db.writeCount - writesBeforeSecond, 1);
    assert.equal(
      db.tables.get('vocabulary_video')[1].video_location,
      '/uploads/vocabularies/missing_word.mp4',
    );

    const thirdApply = await migrateDatabaseMedia({
      db,
      storage,
      apply: true,
      backupFile: validBackup,
    });
    assert.equal(thirdApply.summary.updatedRows, 0);
    assert.equal(thirdApply.summary.alreadyRelativeRows, 3);
    assert.equal(thirdApply.summary.missingMediaRows, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('parseCliArgs defaults to dry-run, supports repeatable --source, and rejects conflicting flags', () => {
  const defaultArgs = parseCliArgs([]);
  assert.equal(defaultArgs.command, 'dry-run');
  assert.equal(defaultArgs.apply, false);

  const multiSource = parseCliArgs([
    'apply',
    '--source',
    '/tmp/data',
    '--source',
    'vocabularies=/tmp/drive-vocab',
    '--backup-file',
    '/tmp/backup.sql',
    '--report',
    '/tmp/report.json',
    '--missing-report',
    '/tmp/missing.json',
  ]);
  assert.equal(multiSource.command, 'apply');
  assert.equal(multiSource.apply, true);
  assert.deepEqual(multiSource.sources, ['/tmp/data', 'vocabularies=/tmp/drive-vocab']);
  assert.equal(multiSource.backupFile, '/tmp/backup.sql');
  assert.equal(multiSource.reportPath, '/tmp/report.json');
  assert.equal(multiSource.missingReportPath, '/tmp/missing.json');

  assert.throws(() => parseCliArgs(['apply', '--dry-run']), /cannot combine/i);
  assert.throws(() => parseCliArgs(['unknown-cmd']), /Unknown command/i);
  assert.throws(() => parseCliArgs(['--unknown-flag', '1']), /Unknown option/i);
});

test('validateBackupGuard accepts SQL and gzip dumps and rejects mismatched sha256 or non-SQL files', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vietsign-sha-'));
  try {
    const sqlFile = path.join(tmpDir, 'dump.sql');
    fs.writeFileSync(sqlFile, VALID_SQL_DUMP_FIXTURE);
    assert.throws(
      () => validateBackupGuard({ backupFile: sqlFile, backupSha256: '0'.repeat(64) }),
      /checksum mismatch/i,
    );

    const gzFile = path.join(tmpDir, 'dump.sql.gz');
    fs.writeFileSync(gzFile, Buffer.from([0x1f, 0x8b, 0x08, 0x00, 0x00]));
    const gzGuard = validateBackupGuard({ backupFile: gzFile });
    assert.equal(gzGuard.format, 'gzip');

    const junkFile = path.join(tmpDir, 'junk.txt');
    fs.writeFileSync(junkFile, 'hello world');
    assert.throws(() => validateBackupGuard({ backupFile: junkFile }), /SQL dump/i);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('migrateDatabaseMedia updates only verified column on multi-column rows and rolls back atomically on mid-transaction failure', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vietsign-tx-'));
  try {
    const backup = path.join(tmpDir, 'backup.sql');
    fs.writeFileSync(backup, VALID_SQL_DUMP_FIXTURE);

    const db = createFakeDb(
      buildAllTwelveTablesFixture({
        question: [
          {
            question_id: 50,
            image_location: 'http://localhost:8080/upload/vietsign/question/ok.png',
            video_location: 'https://wesign.ibme.edu.vn/upload/vocabularies//missing.mp4',
          },
          {
            question_id: 51,
            image_location: 'http://localhost:8080/upload/vietsign/question/ok2.png',
            video_location: null,
          },
        ],
      }),
    );

    const storage = createFakeStorage({
      'question/ok.png': { body: 'png1', contentType: 'image/png' },
      'question/ok2.png': { body: 'png2', contentType: 'image/png' },
    });

    let execCalls = 0;
    const origExecute = db.execute.bind(db);
    db.execute = async (sql, params) => {
      execCalls += 1;
      if (execCalls === 2) {
        throw new Error('Injected SQL write failure');
      }
      return origExecute(sql, params);
    };

    await assert.rejects(
      () => migrateDatabaseMedia({ db, storage, apply: true, backupFile: backup }),
      /Injected SQL write failure/,
    );
    assert.equal(
      db.tables.get('question')[0].image_location,
      'http://localhost:8080/upload/vietsign/question/ok.png',
    );

    db.execute = origExecute;
    const result = await migrateDatabaseMedia({ db, storage, apply: true, backupFile: backup });
    assert.equal(result.summary.updatedRows, 2);
    assert.equal(result.summary.updatedFields, 2);
    assert.equal(result.summary.missingMediaRows, 1);
    assert.equal(db.tables.get('question')[0].image_location, '/uploads/question/ok.png');
    assert.equal(
      db.tables.get('question')[0].video_location,
      'https://wesign.ibme.edu.vn/upload/vocabularies//missing.mp4',
    );
    assert.equal(db.tables.get('question')[1].image_location, '/uploads/question/ok2.png');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('migrateDatabaseMedia flags non-NFC MinIO keys and does not rewrite rows against non-NFC keys', async () => {
  const nfdKey = 'vocabularies/0439_a\u0301c ca\u0309m.mp4';
  const db = createFakeDb(
    buildAllTwelveTablesFixture({
      vocabulary_video: [
        {
          vocabulary_video_id: 1872,
          video_location:
            'https://wesign.ibme.edu.vn/upload/vocabularies//0439_%C3%A1c%20c%E1%BA%A3m.mp4',
        },
      ],
    }),
  );
  const storage = createFakeStorage({
    [nfdKey]: { body: 'mp4', contentType: 'video/mp4' },
  });

  const report = await migrateDatabaseMedia({ db, storage, apply: false });
  assert.equal(report.summary.matchedRows, 0);
  assert.equal(report.summary.missingMediaRows, 1);
  assert.equal(report.summary.nonNfcBucketKeys, 1);
  assert.deepEqual(report.nonNfcBucketKeys, [nfdKey]);
});

test('CLI process supports --help, enforces backup guard in apply mode, and redacts mysql URLs on error', () => {
  const cliPath = path.resolve(__dirname, '../../scripts/media-migration/cli.cjs');

  const helpRun = spawnSync(process.execPath, [cliPath, '--help'], { encoding: 'utf8' });
  assert.equal(helpRun.status, 0, helpRun.stderr);
  assert.match(helpRun.stdout, /dry-run/i);
  assert.match(helpRun.stdout, /--backup-file/);

  const noBackupRun = spawnSync(
    process.execPath,
    [cliPath, 'apply', '--db-url', 'mysql://secretuser:supersecretpass@127.0.0.1:3306/vietsign'],
    { encoding: 'utf8' },
  );
  assert.notEqual(noBackupRun.status, 0);
  assert.match(noBackupRun.stderr, /backup/i);
  assert.equal(noBackupRun.stderr.includes('supersecretpass'), false);
});
