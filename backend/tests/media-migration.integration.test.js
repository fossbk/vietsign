const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const mysql = require('mysql2/promise');
const Minio = require('minio');
const { createMinioStorage } = require('../../scripts/media-migration/storage.cjs');

const testDbUrl = process.env.CURRICULUM_TEST_DB_URL;
const testMinioPort = process.env.CURRICULUM_TEST_MINIO_PORT;
const cliPath = path.resolve(__dirname, '../../scripts/media-migration/cli.cjs');

async function createAllTwelveLegacyTables(db) {
  await db.query(`
    CREATE TABLE vocabulary_video (
      vocabulary_video_id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      video_location VARCHAR(255) DEFAULT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

    CREATE TABLE vocabulary_image (
      vocabulary_image_id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      image_location VARCHAR(255) DEFAULT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

    CREATE TABLE part_video (
      part_video_id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      video_location VARCHAR(255) DEFAULT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

    CREATE TABLE part_image (
      part_image_id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      image_location VARCHAR(255) DEFAULT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

    CREATE TABLE question (
      question_id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      image_location VARCHAR(255) DEFAULT NULL,
      video_location VARCHAR(255) DEFAULT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

    CREATE TABLE answer (
      answer_id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      image_location VARCHAR(255) DEFAULT NULL,
      video_location VARCHAR(255) DEFAULT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

    CREATE TABLE topic (
      topic_id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      image_location VARCHAR(255) DEFAULT NULL,
      video_location VARCHAR(255) DEFAULT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

    CREATE TABLE user (
      user_id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      avatar_location VARCHAR(255) DEFAULT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

    CREATE TABLE lesson (
      lesson_id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      image_location VARCHAR(255) DEFAULT NULL,
      video_location VARCHAR(255) DEFAULT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

    CREATE TABLE class_room (
      class_room_id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      image_location VARCHAR(255) DEFAULT NULL,
      thumbnail_path VARCHAR(255) DEFAULT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

    CREATE TABLE data_collection (
      data_collection_id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      data_location VARCHAR(255) DEFAULT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

    CREATE TABLE question_exam_user_mapping (
      question_exam_user_id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      minio_path VARCHAR(500) DEFAULT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);
}

async function emptyAndRemoveBucket(client, bucketName) {
  if (!(await client.bucketExists(bucketName))) return;
  const storage = createMinioStorage(client);
  const objects = await storage.listObjects(bucketName);
  for (const obj of objects) {
    await client.removeObject(bucketName, obj.key);
  }
  await client.removeBucket(bucketName);
}

test(
  'audited media ingestion and 12-table MySQL URL migration CLI (dry-run -> backup guard -> apply -> idempotent rerun)',
  { skip: !testDbUrl || !testMinioPort },
  async (t) => {
    const baseDbUrl = new URL(testDbUrl);
    assert.equal(
      baseDbUrl.pathname,
      '/curriculum_g1_test',
      'Only the disposable curriculum_g1_test database marker is allowed',
    );
    assert.ok(['127.0.0.1', 'localhost'].includes(baseDbUrl.hostname));

    const suffix = randomBytes(6).toString('hex');
    const isolatedDbName = `media_migration_test_${suffix}`;
    const isolatedBucket = `media-mig-test-${suffix}`;
    const minioAccessKey = process.env.CURRICULUM_TEST_MINIO_ACCESS_KEY || 'g1testadmin';
    const minioSecretKey = process.env.CURRICULUM_TEST_MINIO_SECRET_KEY || 'g1-fixture-only';

    const admin = await mysql.createConnection({
      host: baseDbUrl.hostname,
      port: Number(baseDbUrl.port || '3306'),
      user: decodeURIComponent(baseDbUrl.username),
      password: decodeURIComponent(baseDbUrl.password),
      multipleStatements: true,
      timezone: 'Z',
    });

    const minioClient = new Minio.Client({
      endPoint: '127.0.0.1',
      port: Number(testMinioPort),
      useSSL: false,
      accessKey: minioAccessKey,
      secretKey: minioSecretKey,
    });

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vietsign-media-mig-int-'));
    const sourceDir = path.join(tmpDir, 'source');
    const reportDir = path.join(tmpDir, 'reports');
    fs.mkdirSync(sourceDir, { recursive: true });
    fs.mkdirSync(reportDir, { recursive: true });

    let db;
    try {
      await admin.query(
        `CREATE DATABASE \`${isolatedDbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
      );
      const isolatedUrl = new URL(baseDbUrl.toString());
      isolatedUrl.pathname = `/${isolatedDbName}`;

      db = await mysql.createConnection({
        uri: isolatedUrl.toString(),
        multipleStatements: true,
        charset: 'utf8mb4',
        timezone: 'Z',
      });

      await createAllTwelveLegacyTables(db);
      await minioClient.makeBucket(isolatedBucket, 'us-east-1');

      // Seed rows across ALL 12 legacy media tables
      await db.execute(
        'INSERT INTO vocabulary_video (vocabulary_video_id, video_location) VALUES (?, ?), (?, ?), (?, ?), (?, ?)',
        [
          1872,
          'https://wesign.ibme.edu.vn/upload/vocabularies//0439_%C3%A1c%20c%E1%BA%A3m.mp4',
          1873,
          'https://wesign.ibme.edu.vn/upload/vocabularies//missing_later.mp4',
          1874,
          '/uploads/Data_FSL/already_migrated.mp4',
          1875,
          'https://www.youtube.com/watch?v=keep-external',
        ],
      );
      await db.execute(
        'INSERT INTO vocabulary_image (vocabulary_image_id, image_location) VALUES (?, ?)',
        [10, 'https://wesign.ibme.edu.vn/upload/hust-app//ch%C3%A2u%20ch%E1%BA%A5u.jpg'],
      );
      await db.execute(
        'INSERT INTO part_video (part_video_id, video_location) VALUES (?, ?)',
        [20, 'https://wesign.ibme.edu.vn/upload/hust-app//119_con_ca.mp4'],
      );
      await db.execute(
        'INSERT INTO part_image (part_image_id, image_location) VALUES (?, ?)',
        [30, 'https://wesign.ibme.edu.vn/upload/hust-app//0119_con_ca.png'],
      );
      await db.execute(
        'INSERT INTO question (question_id, image_location, video_location) VALUES (?, ?, ?)',
        [
          71,
          'http://localhost:8080/upload/vietsign/question/1773944658117-689320217.png',
          'https://wesign.ibme.edu.vn/upload/vocabularies//0439_%C3%A1c%20c%E1%BA%A3m.mp4',
        ],
      );
      await db.execute(
        'INSERT INTO answer (answer_id, image_location, video_location) VALUES (?, ?, ?)',
        [81, null, 'https://wesign.ibme.edu.vn/upload/vocabularies//0494_con%20b%C3%B2.mp4'],
      );
      await db.execute(
        'INSERT INTO topic (topic_id, image_location, video_location) VALUES (?, ?, ?)',
        [
          91,
          'https://wesign.ibme.edu.vn/upload/hust-app//TV%20k%E1%BB%83%20chuy%E1%BB%87n.pptx',
          '',
        ],
      );
      await db.execute(
        'INSERT INTO user (user_id, avatar_location) VALUES (?, ?)',
        [
          1,
          'https://wesign.ibme.edu.vn/upload/hust-app//Banner%20Khuye%CC%82%CC%81n%20Ma%CC%83i%20Te%CC%82%CC%81t.png',
        ],
      );
      await db.execute(
        'INSERT INTO lesson (lesson_id, image_location, video_location) VALUES (?, ?, ?)',
        [14, 'https://wesign.ibme.edu.vn/upload/hust-app//lesson_img.jpg', null],
      );
      await db.execute(
        'INSERT INTO class_room (class_room_id, image_location, thumbnail_path) VALUES (?, ?, ?)',
        [
          23,
          'https://wesign.ibme.edu.vn/upload/hust-app//OIP.jpg',
          'https://wesign.ibme.edu.vn/upload/media-general//Vui%20m%E1%BB%ABng0%20.jpg',
        ],
      );
      await db.execute(
        'INSERT INTO data_collection (data_collection_id, data_location) VALUES (?, ?)',
        [61, 'https://wesign.ibme.edu.vn/upload/data-collection//20240706_101714.mp4'],
      );
      await db.execute(
        'INSERT INTO question_exam_user_mapping (question_exam_user_id, minio_path) VALUES (?, ?)',
        [101, 'http://localhost:9000/vietsign/1774282534967-691941042.webm'],
      );

      // Prepare plain source files on disk (including NFD Vietnamese filenames)
      const writeSourceFile = (relParts, content) => {
        const full = path.join(sourceDir, ...relParts);
        fs.mkdirSync(path.dirname(full), { recursive: true });
        fs.writeFileSync(full, content);
      };

      writeSourceFile(['vocabularies', '0439_a\u0301c ca\u0309m.mp4'], Buffer.from('mp4-ac-cam'));
      writeSourceFile(['vocabularies', '0494_con bo\u0300.mp4'], Buffer.from('mp4-con-bo'));
      writeSourceFile(['hust-app', 'cha\u0302u cha\u0302\u0301u.jpg'], Buffer.from('jpg-chau-chau'));
      writeSourceFile(['hust-app', '119_con_ca.mp4'], Buffer.from('mp4-con-ca'));
      writeSourceFile(['hust-app', '0119_con_ca.png'], Buffer.from('png-con-ca'));
      writeSourceFile(['hust-app', 'TV ke\u0302\u0309 chuye\u0323\u0302n.pptx'], Buffer.from('pptx-story'));
      writeSourceFile(
        ['hust-app', 'Banner Khuye\u0302\u0301n Ma\u0303i Te\u0302\u0301t.png'],
        Buffer.from('png-banner-tet'),
      );
      writeSourceFile(['hust-app', 'lesson_img.jpg'], Buffer.from('jpg-lesson'));
      writeSourceFile(['hust-app', 'OIP.jpg'], Buffer.from('jpg-oip-local-conflict'));
      writeSourceFile(['media-general', 'Vui mu\u031b\u0300ng0 .jpg'], Buffer.from('jpg-vui-mung'));
      writeSourceFile(['data-collection', '20240706_101714.mp4'], Buffer.from('mp4-dc'));
      writeSourceFile(['question', '1773944658117-689320217.png'], Buffer.from('png-question'));
      writeSourceFile(['1774282534967-691941042.webm'], Buffer.from('webm-exam'));

      // Pre-populate OIP.jpg in MinIO with DIFFERENT bytes so we verify no silent overwrite!
      const originalRemoteOip = Buffer.from('jpg-oip-original-in-minio-must-stay');
      await minioClient.putObject(
        isolatedBucket,
        'hust-app/OIP.jpg',
        originalRemoteOip,
        originalRemoteOip.length,
        { 'Content-Type': 'image/jpeg' },
      );

      const cliEnv = {
        ...process.env,
        MEDIA_MIGRATION_DB_URL: isolatedUrl.toString(),
        MINIO_ENDPOINT: '127.0.0.1',
        MINIO_PORT: String(testMinioPort),
        MINIO_USE_SSL: 'false',
        MINIO_ACCESS_KEY: minioAccessKey,
        MINIO_SECRET_KEY: minioSecretKey,
        MINIO_BUCKET_NAME: isolatedBucket,
      };

      const runCli = (args) =>
        spawnSync(process.execPath, [cliPath, ...args], {
          encoding: 'utf8',
          env: cliEnv,
        });

      const backupFile = path.join(tmpDir, 'pre-migration-backup.sql');
      fs.writeFileSync(
        backupFile,
        '-- MySQL dump 10.13\n/*!40101 SET NAMES utf8mb4 */;\nCREATE TABLE vocabulary_video (vocabulary_video_id BIGINT);\n',
      );

      await t.test('default dry-run scans all 12 tables and source dir without modifying MinIO or MySQL', async () => {
        const dryReportPath = path.join(reportDir, 'dry-run.json');
        const dryMissingPath = path.join(reportDir, 'dry-missing.json');
        const res = runCli([
          '--source',
          sourceDir,
          '--report',
          dryReportPath,
          '--missing-report',
          dryMissingPath,
        ]);
        assert.equal(res.status, 0, res.stderr);

        const report = JSON.parse(fs.readFileSync(dryReportPath, 'utf8'));
        assert.equal(report.mode, 'dry-run');
        assert.equal(report.ingest.summary.toUpload, 12);
        assert.equal(report.ingest.summary.uploaded, 0);
        assert.equal(report.ingest.summary.conflicts, 1);
        assert.equal(report.migration.summary.tablesScanned, 12);
        assert.equal(report.migration.summary.rowsScanned, 15);
        assert.equal(report.migration.summary.matchedRows, 1); // only pre-existing hust-app/OIP.jpg
        assert.equal(report.migration.summary.matchedFields, 1);
        assert.equal(report.migration.summary.updatedRows, 0);
        assert.equal(report.migration.summary.updatedFields, 0);
        assert.equal(report.migration.summary.alreadyRelativeRows, 1);
        assert.equal(report.migration.summary.nonLegacyRows, 1);
        assert.equal(report.migration.summary.missingMediaRows, 13);
        assert.equal(report.migration.summary.missingMediaFields, 14);

        // Confirm zero MinIO uploads and zero MySQL writes happened
        const storage = createMinioStorage(minioClient);
        assert.equal(await storage.objectExists(isolatedBucket, 'vocabularies/0439_ác cảm.mp4'), false);
        assert.equal(await storage.objectExists(isolatedBucket, 'hust-app/OIP.jpg'), true);
        const [[row]] = await db.query(
          'SELECT image_location FROM class_room WHERE class_room_id = 23',
        );
        assert.equal(row.image_location, 'https://wesign.ibme.edu.vn/upload/hust-app//OIP.jpg');
      });

      await t.test('apply without --backup-file fails fast before touching MinIO or MySQL', async () => {
        const res = runCli(['apply', '--source', sourceDir]);
        assert.notEqual(res.status, 0);
        assert.match(res.stderr, /backup/i);
        const storage = createMinioStorage(minioClient);
        assert.equal(await storage.objectExists(isolatedBucket, 'vocabularies/0439_ác cảm.mp4'), false);
      });

      await t.test('apply uploads missing NFC objects with Content-Type, avoids overwriting conflicts, rewrites verified rows across all 12 tables, and leaves missing row untouched', async () => {
        const applyReportPath = path.join(reportDir, 'apply-1.json');
        const applyMissingPath = path.join(reportDir, 'missing-1.json');
        const res = runCli([
          'apply',
          '--source',
          sourceDir,
          '--backup-file',
          backupFile,
          '--report',
          applyReportPath,
          '--missing-report',
          applyMissingPath,
        ]);
        assert.equal(res.status, 0, res.stderr);

        const report = JSON.parse(fs.readFileSync(applyReportPath, 'utf8'));
        assert.equal(report.mode, 'apply');
        assert.equal(report.ingest.summary.uploaded, 12);
        assert.equal(report.ingest.summary.conflicts, 1);
        assert.equal(report.migration.summary.updatedRows, 12);
        assert.equal(report.migration.summary.updatedFields, 14);
        assert.equal(report.migration.summary.alreadyRelativeRows, 1);
        assert.equal(report.migration.summary.missingMediaRows, 1);

        // Verify real MinIO UTF-8 NFC keys and Content-Type metadata
        const mp4Stat = await minioClient.statObject(isolatedBucket, 'vocabularies/0439_ác cảm.mp4');
        assert.equal(mp4Stat.metaData['content-type'], 'video/mp4');
        const bannerStat = await minioClient.statObject(
          isolatedBucket,
          'hust-app/Banner Khuyến Mãi Tết.png',
        );
        assert.equal(bannerStat.metaData['content-type'], 'image/png');
        const pptxStat = await minioClient.statObject(isolatedBucket, 'hust-app/TV kể chuyện.pptx');
        assert.equal(
          pptxStat.metaData['content-type'],
          'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        );

        // Verify mismatched object in MinIO was NOT overwritten
        const remoteStream = await minioClient.getObject(isolatedBucket, 'hust-app/OIP.jpg');
        const chunks = [];
        for await (const chunk of remoteStream) chunks.push(chunk);
        assert.deepEqual(Buffer.concat(chunks), originalRemoteOip);

        // Verify MySQL updates across tables
        const [vocabRows] = await db.query(
          'SELECT vocabulary_video_id, video_location FROM vocabulary_video ORDER BY vocabulary_video_id',
        );
        assert.deepEqual(
          vocabRows.map((r) => [r.vocabulary_video_id, r.video_location]),
          [
            [1872, '/uploads/vocabularies/0439_%C3%A1c%20c%E1%BA%A3m.mp4'],
            [1873, 'https://wesign.ibme.edu.vn/upload/vocabularies//missing_later.mp4'],
            [1874, '/uploads/Data_FSL/already_migrated.mp4'],
            [1875, 'https://www.youtube.com/watch?v=keep-external'],
          ],
        );

        const [[userRow]] = await db.query('SELECT avatar_location FROM user WHERE user_id = 1');
        assert.equal(
          userRow.avatar_location,
          '/uploads/hust-app/Banner%20Khuy%E1%BA%BFn%20M%C3%A3i%20T%E1%BA%BFt.png',
        );

        const [[examRow]] = await db.query(
          'SELECT minio_path FROM question_exam_user_mapping WHERE question_exam_user_id = 101',
        );
        assert.equal(examRow.minio_path, '/uploads/1774282534967-691941042.webm');

        const [[classRow]] = await db.query(
          'SELECT image_location, thumbnail_path FROM class_room WHERE class_room_id = 23',
        );
        assert.equal(classRow.image_location, '/uploads/hust-app/OIP.jpg');
        assert.equal(
          classRow.thumbnail_path,
          '/uploads/media-general/Vui%20m%E1%BB%ABng0%20.jpg',
        );

        const [[vocabImgRow]] = await db.query(
          'SELECT image_location FROM vocabulary_image WHERE vocabulary_image_id = 10',
        );
        assert.equal(vocabImgRow.image_location, '/uploads/hust-app/ch%C3%A2u%20ch%E1%BA%A5u.jpg');

        const [[partVidRow]] = await db.query(
          'SELECT video_location FROM part_video WHERE part_video_id = 20',
        );
        assert.equal(partVidRow.video_location, '/uploads/hust-app/119_con_ca.mp4');

        const [[partImgRow]] = await db.query(
          'SELECT image_location FROM part_image WHERE part_image_id = 30',
        );
        assert.equal(partImgRow.image_location, '/uploads/hust-app/0119_con_ca.png');

        const [[questionRow]] = await db.query(
          'SELECT image_location, video_location FROM question WHERE question_id = 71',
        );
        assert.equal(questionRow.image_location, '/uploads/question/1773944658117-689320217.png');
        assert.equal(
          questionRow.video_location,
          '/uploads/vocabularies/0439_%C3%A1c%20c%E1%BA%A3m.mp4',
        );

        const [[answerRow]] = await db.query(
          'SELECT video_location FROM answer WHERE answer_id = 81',
        );
        assert.equal(answerRow.video_location, '/uploads/vocabularies/0494_con%20b%C3%B2.mp4');

        const [[topicRow]] = await db.query(
          'SELECT image_location FROM topic WHERE topic_id = 91',
        );
        assert.equal(topicRow.image_location, '/uploads/hust-app/TV%20k%E1%BB%83%20chuy%E1%BB%87n.pptx');

        const [[lessonRow]] = await db.query(
          'SELECT image_location FROM lesson WHERE lesson_id = 14',
        );
        assert.equal(lessonRow.image_location, '/uploads/hust-app/lesson_img.jpg');

        const [[dcRow]] = await db.query(
          'SELECT data_location FROM data_collection WHERE data_collection_id = 61',
        );
        assert.equal(dcRow.data_location, '/uploads/data-collection/20240706_101714.mp4');

        // Verify explicit missing-media report
        const missingReport = JSON.parse(fs.readFileSync(applyMissingPath, 'utf8'));
        assert.equal(missingReport.missingCount, 1);
        assert.deepEqual(missingReport.missingMedia, [
          {
            table: 'vocabulary_video',
            primaryKeyColumn: 'vocabulary_video_id',
            primaryKey: 1873,
            column: 'video_location',
            originalUrl: 'https://wesign.ibme.edu.vn/upload/vocabularies//missing_later.mp4',
            expectedObjectKey: 'vocabularies/missing_later.mp4',
            targetUrl: '/uploads/vocabularies/missing_later.mp4',
          },
        ]);
      });

      await t.test('adding the missing media file and re-running apply is idempotent and updates only the newly satisfied row', async () => {
        writeSourceFile(['vocabularies', 'missing_later.mp4'], Buffer.from('mp4-missing-now-here'));

        const applyReport2Path = path.join(reportDir, 'apply-2.json');
        const res2 = runCli([
          'apply',
          '--source',
          sourceDir,
          '--backup-file',
          backupFile,
          '--report',
          applyReport2Path,
        ]);
        assert.equal(res2.status, 0, res2.stderr);

        const report2 = JSON.parse(fs.readFileSync(applyReport2Path, 'utf8'));
        assert.equal(report2.ingest.summary.uploaded, 1);
        assert.equal(report2.ingest.summary.alreadyPresent, 12);
        assert.equal(report2.ingest.summary.conflicts, 1);
        assert.equal(report2.migration.summary.updatedRows, 1);
        assert.equal(report2.migration.summary.updatedFields, 1);
        assert.equal(report2.migration.summary.alreadyRelativeRows, 13);
        assert.equal(report2.migration.summary.alreadyRelativeFields, 15);
        assert.equal(report2.migration.summary.missingMediaRows, 0);

        const [[row1873]] = await db.query(
          'SELECT video_location FROM vocabulary_video WHERE vocabulary_video_id = 1873',
        );
        assert.equal(row1873.video_location, '/uploads/vocabularies/missing_later.mp4');

        // Third run: complete no-op
        const applyReport3Path = path.join(reportDir, 'apply-3.json');
        const res3 = runCli([
          'apply',
          '--source',
          sourceDir,
          '--backup-file',
          backupFile,
          '--report',
          applyReport3Path,
        ]);
        assert.equal(res3.status, 0, res3.stderr);
        const report3 = JSON.parse(fs.readFileSync(applyReport3Path, 'utf8'));
        assert.equal(report3.ingest.summary.uploaded, 0);
        assert.equal(report3.migration.summary.updatedRows, 0);
        assert.equal(report3.migration.summary.updatedFields, 0);
        assert.equal(report3.migration.summary.alreadyRelativeRows, 14);
        assert.equal(report3.migration.summary.alreadyRelativeFields, 16);
        assert.equal(report3.migration.summary.missingMediaRows, 0);
      });
    } finally {
      if (db) await db.end();
      await admin.query(`DROP DATABASE IF EXISTS \`${isolatedDbName}\``);
      await admin.end();
      await emptyAndRemoveBucket(minioClient, isolatedBucket);
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  },
);
