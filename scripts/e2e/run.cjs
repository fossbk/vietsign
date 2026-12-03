// Runs the real application against disposable, labelled MySQL/MinIO containers.
// Explicit test environment overrides app dotenv targets; no existing DB is used.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const net = require('node:net');
const { spawn, execFileSync } = require('node:child_process');
const mysql = require('../../backend/node_modules/mysql2/promise');
const bcrypt = require('../../backend/node_modules/bcrypt');

const root = path.resolve(__dirname, '../..');
const owner = 'vietsign-web-e2e';
const ports = { db: 33260, storage: 33261, api: 33262, web: 33263, smtp: 33264, mail: 33265, ai: 33266, storageProxy: 33267 };
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const docker = (args, env = process.env) => execFileSync('docker', args, {
  encoding: 'utf8', env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], timeout: 30000,
}).trim();
const children = [];
const containers = [];
let stopped = false;
const runId = crypto.randomBytes(8).toString('hex');
const directory = path.join(root, '.local-backups', 'web-e2e', runId);
const config = {
  owner, runId, ports, database: 'vietsign_e2e',
  apiURL: `http://127.0.0.1:${ports.api}`, baseURL: `http://127.0.0.1:${ports.web}`,
  mailURL: `http://127.0.0.1:${ports.mail}`,
  dbPassword: crypto.randomBytes(24).toString('hex'),
  jwtSecret: crypto.randomBytes(32).toString('hex'),
  controlSecret: crypto.randomBytes(24).toString('hex'),
  uploadTemp: path.join(directory, 'uploads'),
  storagePassword: crypto.randomBytes(24).toString('hex'),
  users: {}, organizations: {}, classes: {}, topics: {}, lessons: {}, vocabularies: {},
};
const configFile = path.join(directory, 'fixture.json');
const reportDir = path.join(root, 'frontend/test-results/web', runId);

function saveConfig() {
  fs.writeFileSync(configFile, JSON.stringify(config, null, 2));
}

async function freePort(port) {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  await new Promise(resolve => server.close(resolve));
}

function child(command, args, options, logName) {
  const fd = fs.openSync(path.join(directory, logName), 'a');
  const proc = spawn(command, args, { ...options, windowsHide: true, stdio: ['ignore', fd, fd] });
  fs.closeSync(fd);
  children.push(proc);
  proc.on('error', error => console.error(`${logName}: ${error.message}`));
  return proc;
}

async function completed(proc) {
  return new Promise((resolve, reject) => {
    proc.once('error', reject);
    proc.once('exit', (code, signal) => resolve(code ?? (signal ? 1 : 0)));
  });
}

async function waitHTTP(url, status, proc) {
  for (let i = 0; i < 120; i++) {
    if (proc.exitCode !== null) throw Error(`Server exited before readiness: ${url}`);
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2500) });
      await response.arrayBuffer();
      if (response.status === status) return;
    } catch {}
    await sleep(500);
  }
  throw Error(`Readiness failed: ${url}`);
}

async function seed() {
  let db;
  for (let i = 0; i < 120; i++) {
    try {
      db = await mysql.createConnection({ host: '127.0.0.1', port: ports.db,
        user: 'root', password: config.dbPassword, database: config.database,
        multipleStatements: true, charset: 'utf8mb4', connectTimeout: 1500 });
      break;
    } catch { await sleep(500); }
  }
  assert.ok(db, 'Isolated MySQL did not become ready');
  try {
    const [[identity]] = await db.query('SELECT DATABASE() db, @@server_uuid server_uuid');
    assert.equal(identity.db, config.database);
    config.dbUUID = identity.server_uuid;
    // Versioned DDL-only fixture; never depends on a private application dump.
    const source = 'scripts/e2e/fixtures/schema.sql';
    const raw = fs.readFileSync(path.join(root, source), 'utf8');
    const tables = [...raw.matchAll(/CREATE TABLE `([^`]+)`[\s\S]*?;(?=\r?\n)/g)];
    assert.equal(tables.length, 58, 'Schema snapshot changed: review before seeding');
    await db.query('SET FOREIGN_KEY_CHECKS=0');
    for (const table of tables) await db.query(table[0].replace(/AUTO_INCREMENT=\d+/g, 'AUTO_INCREMENT=1'));
    await db.query('SET FOREIGN_KEY_CHECKS=1');
    const authMigration = 'database/migrations/20260904_add_auth_revoked_token.sql';
    await db.query(fs.readFileSync(path.join(root, authMigration), 'utf8'));
    const learningSchema = 'scripts/e2e/fixtures/learning.sql';
    await db.query(fs.readFileSync(path.join(root, learningSchema), 'utf8'));
    config.schema = { source, sha256: sha(raw), tables: tables.map(t => t[1]),
      migrations: [authMigration, learningSchema].map(file => ({ path: file, sha256: sha(fs.readFileSync(path.join(root, file))) })),
      scope: 'Auth/classroom/topic/lesson learning; curriculum M1-M4 not seeded' };
    for (const role of ['ADMIN', 'SUPER_ADMIN', 'TEACHER', 'STUDENT', 'CENTER_ADMIN', 'SCHOOL_ADMIN', 'USER']) {
      await db.execute('INSERT INTO role (code,name,description) VALUES (?,?,?)', [role, role, 'E2E fixture']);
    }
    for (const key of ['A', 'B', 'childA']) {
      const [result] = await db.execute('INSERT INTO organization (name,type,status) VALUES (?, ?, ?)',
        [`E2E ${runId} ${key}`, 'SCHOOL', 'ACTIVE']);
      config.organizations[key] = result.insertId;
    }
    await db.execute('UPDATE organization SET parent_id = ? WHERE organization_id = ?',
      [config.organizations.A, config.organizations.childA]);
    for (const [key, code, org, deleted, status] of [
      ['admin', 'ADMIN', 'A', 0, 'active'], ['teacher', 'TEACHER', 'A', 0, 'active'],
      ['student', 'STUDENT', 'A', 0, 'active'], ['otherStudent', 'STUDENT', 'B', 0, 'active'],
      ['otherTeacher', 'TEACHER', 'B', 0, 'active'], ['deleted', 'STUDENT', 'A', 1, 'active'],
      ['inactive', 'STUDENT', 'A', 0, 'inactive'],
      ['logoutUser', 'TEACHER', 'A', 0, 'active'], ['profileProbe', 'STUDENT', 'A', 0, 'active'],
      ['schoolAdmin', 'SCHOOL_ADMIN', 'A', 0, 'active'], ['peerTeacher', 'TEACHER', 'A', 0, 'active'],
      ['unaffiliatedTeacher', 'TEACHER', null, 0, 'active'],
      ['peerStudent', 'STUDENT', 'A', 0, 'active'], ['leftStudent', 'STUDENT', 'A', 0, 'active'],
      ['centerAdmin', 'CENTER_ADMIN', 'A', 0, 'active'],
    ]) {
      const password = `E2e!${crypto.randomBytes(12).toString('hex')}`;
      const user = { code, name: `E2E ${key}`, email: `${key}.${runId}@example.invalid`, password };
      const [result] = await db.execute(
        'INSERT INTO `user` (name,email,password,code,is_deleted,is_oauth2,status,approval_status,created_by) VALUES (?,?,?,?,?,0,?, ?,?)',
        [user.name, user.email, await bcrypt.hash(password, 10), code, deleted, status, 'APPROVED', owner]);
      user.id = result.insertId;
      config.users[key] = user;
      if (code !== 'ADMIN' && org) await db.execute(
        'INSERT INTO organization_manager (organization_id,user_id,role_in_org,is_primary) VALUES (?,?,?,1)',
        [config.organizations[org], user.id, code]);
    }
    for (const [key, teacher, student] of [['A', 'teacher', 'student'], ['B', 'otherTeacher', 'otherStudent']]) {
      const [result] = await db.execute(
        'INSERT INTO class_room (content,class_code,class_level,organization_id,teacher_id,status,is_active,created_by) VALUES (?,?,?,?,?,?,1,?)',
        [`E2E class ${key}`, `E2E-${runId}-${key}`, 'Lớp 1', config.organizations[key], config.users[teacher].id, 'APPROVED', String(config.users[teacher].id)]);
      config.classes[key] = result.insertId;
      await db.execute('INSERT INTO class_teacher (class_room_id,user_id) VALUES (?,?)', [result.insertId, config.users[teacher].id]);
      await db.execute('INSERT INTO class_student (class_room_id,user_id,status) VALUES (?,?,?)', [result.insertId, config.users[student].id, 'ACTIVE']);
    }
    // Old records can contain a relationship ID that collides with another user.
    // Assignment must still come from class_teacher, never that numeric collision.
    await db.execute('UPDATE class_room SET teacher_id = ? WHERE class_room_id = ?',
      [config.users.teacher.id, config.classes.B]);
    for (const [key, status] of [['peerStudent', 'ACTIVE'], ['leftStudent', 'LEFT']]) {
      await db.execute('INSERT INTO class_student (class_room_id,user_id,status) VALUES (?,?,?)',
        [config.classes.A, config.users[key].id, status]);
    }
    for (const [key, teacher, classKey, isPrivate] of [
      ['A', 'teacher', 'A', 1], ['B', 'otherTeacher', 'B', 1], ['common', 'otherTeacher', null, 0],
    ]) {
      const [topic] = await db.execute('INSERT INTO topic (content,description,created_id,is_private,is_active) VALUES (?,?,?,?,1)',
        [`E2E topic ${key}`, `E2E topic content ${key}`, config.users[teacher].id, isPrivate]);
      config.topics[key] = topic.insertId;
      if (classKey) await db.execute('INSERT INTO classroom_topic (classroom_id,topic_id,assigned_by) VALUES (?,?,?)',
        [config.classes[classKey], topic.insertId, config.users[teacher].id]);
      const [lesson] = await db.execute('INSERT INTO lesson (lesson_name,content,created_by,class_room_id,topic_id,is_active) VALUES (?,?,?,?,?,1)',
        [`E2E lesson ${key}`, `E2E lesson content ${key}`, String(config.users[teacher].id), classKey ? config.classes[classKey] : null, topic.insertId]);
      config.lessons[key] = lesson.insertId;
      const [vocabulary] = await db.execute("INSERT INTO vocabulary (content,topic_id,created_id,status,is_private) VALUES (?,?,?,'APPROVED',?)",
        [`E2E word ${key}`, topic.insertId, config.users[teacher].id, isPrivate]);
      config.vocabularies[key] = vocabulary.insertId;
      await db.execute('INSERT INTO topic_vocabulary (topic_id,vocabulary_id,added_by) VALUES (?,?,?)',
        [topic.insertId, vocabulary.insertId, config.users[teacher].id]);
    }
    const [legacyTopic] = await db.execute('INSERT INTO topic (content,class_room_id,created_id,is_private,is_active) VALUES (?,?,?,1,1)',
      ['E2E legacy topic', config.classes.A, config.users.teacher.id]);
    config.topics.legacyA = legacyTopic.insertId;
    const [legacyWord] = await db.execute("INSERT INTO vocabulary (content,topic_id,created_id,status,is_private) VALUES (?,?,?,'APPROVED',1)",
      ['E2E legacy word', legacyTopic.insertId, config.users.teacher.id]);
    config.vocabularies.legacyA = legacyWord.insertId;
    await db.execute('INSERT INTO topic_vocabulary (topic_id,vocabulary_id,added_by) VALUES (?,?,?)',
      [legacyTopic.insertId, legacyWord.insertId, config.users.teacher.id]);
    saveConfig();
  } finally { await db.end(); }
}

async function cleanup() {
  if (stopped) return;
  stopped = true;
  // The fault server owns the restartable AI worker; stop it before terminating its parent.
  await fetch(`http://127.0.0.1:${ports.ai}/control`, { method:'POST',headers:{ Authorization:`Bearer ${config.controlSecret}`,'Content-Type':'application/json' },body:JSON.stringify({worker:'stop'}),signal:AbortSignal.timeout(5000) }).catch(() => {});
  for (const proc of children.reverse()) {
    if (proc.exitCode === null) {
      proc.kill();
      await Promise.race([new Promise(resolve => proc.once('exit', resolve)), sleep(3000)]);
    }
  }
  const results = [];
  for (const name of containers.reverse()) {
    try {
      const info = JSON.parse(docker(['inspect', name]))[0];
      assert.equal(info.Config.Labels['vietsign.e2e.owner'], owner);
      assert.equal(info.Config.Labels['vietsign.e2e.run'], runId);
      assert.equal(info.Name, '/' + name);
      docker(['rm', '-f', name]);
      results.push({ name, removed: true });
    } catch (e) { results.push({ name, removed: false }); console.error(`Cleanup failed for ${name}: ${e.message}`); }
  }
  fs.writeFileSync(path.join(reportDir, 'cleanup.json'), JSON.stringify({ owner, runId, containers: results }, null, 2));
  if (results.some(r => !r.removed)) process.exitCode = 1;
}

async function main() {
  fs.mkdirSync(directory, { recursive: true });
  fs.mkdirSync(reportDir, { recursive: true });
  for (const port of Object.values(ports)) await freePort(port);
  docker(['info', '--format', '{{.ServerVersion}}']);
  for (const image of ['mysql:8.0', 'minio/minio:latest', 'axllent/mailpit:v1.27.4']) docker(['image', 'inspect', image]);
  const dbName = `${owner}-db-${runId}`, storageName = `${owner}-storage-${runId}`;
  const labels = ['--label', `vietsign.e2e.owner=${owner}`, '--label', `vietsign.e2e.run=${runId}`];
  docker(['run', '-d', '--name', dbName, ...labels, '--tmpfs', '/var/lib/mysql:rw',
    '-p', `127.0.0.1:${ports.db}:3306`, '-e', 'MYSQL_ROOT_PASSWORD', '-e', 'MYSQL_DATABASE', 'mysql:8.0'],
    { ...process.env, MYSQL_ROOT_PASSWORD: config.dbPassword, MYSQL_DATABASE: config.database });
  containers.push(dbName);
  docker(['run', '-d', '--name', storageName, ...labels, '--tmpfs', '/data:rw',
    '-p', `127.0.0.1:${ports.storage}:9000`, '-e', 'MINIO_ROOT_USER', '-e', 'MINIO_ROOT_PASSWORD',
    'minio/minio:latest', 'server', '/data'],
    { ...process.env, MINIO_ROOT_USER: owner, MINIO_ROOT_PASSWORD: config.storagePassword });
  containers.push(storageName);
  const mailName = `${owner}-mail-${runId}`;
  docker(['run', '-d', '--name', mailName, ...labels,
    '-p', `127.0.0.1:${ports.smtp}:1025`, '-p', `127.0.0.1:${ports.mail}:8025`,
    'axllent/mailpit:v1.27.4']);
  containers.push(mailName);
  await waitHTTP(`${config.mailURL}/api/v1/messages`, 200, { exitCode: null });
  config.containers = [...containers];
  saveConfig();
  await seed();
  console.log(`E1: disposable schema and users ready (${runId}).`);
  const env = {
    ...process.env, NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1',
    DB_HOST: '127.0.0.1', DB_PORT: String(ports.db), DB_USER: 'root', DB_PASSWORD: config.dbPassword, DB_NAME: config.database,
    PORT: String(ports.api), JWT_SECRET: config.jwtSecret, JWT_EXPIRES_IN: '1h',
    MINIO_ENDPOINT: '127.0.0.1', MINIO_PORT: String(ports.storageProxy), MINIO_ACCESS_KEY: owner,
    MINIO_SECRET_KEY: config.storagePassword, MINIO_USE_SSL: 'false', MINIO_BUCKET_NAME: 'e2e-public',
    MINIO_PRACTICE_BUCKET_NAME: 'e2e-private', CURRICULUM_AI_WORKER_ENABLED: 'false',
    MINIO_PUBLIC_URL: `http://127.0.0.1:${ports.storage}`, APP_API_URL: config.apiURL,
    AI_MODEL_BASE_URL: `http://127.0.0.1:${ports.ai}/model1`, AI_MODEL3_BASE_URL: `http://127.0.0.1:${ports.ai}/model3`,
    PRACTICE_AI_WORKER_ENABLED: 'false', PRACTICE_AI_GRADING_TIMEOUT_MS: '3000', PRACTICE_AI_MAX_ATTEMPTS: '3', PRACTICE_AI_RETRY_DELAY_MS: '100', PRACTICE_AI_POLL_MS: '100',
    PRACTICE_UPLOAD_TMP_DIR: config.uploadTemp,
    FFPROBE_PATH: process.env.FFPROBE_PATH || (fs.existsSync(path.join(root,'.local-backups/tools/ffmpeg/bin/ffprobe.exe')) ? path.join(root,'.local-backups/tools/ffmpeg/bin/ffprobe.exe') : 'ffprobe'),
    FFMPEG_PATH: process.env.FFMPEG_PATH || (fs.existsSync(path.join(root,'.local-backups/tools/ffmpeg/bin/ffmpeg.exe')) ? path.join(root,'.local-backups/tools/ffmpeg/bin/ffmpeg.exe') : 'ffmpeg'),
    NEXT_DIST_DIR: '.next-g2-check', NEXT_PUBLIC_API_ROOT: config.apiURL, NEXT_PUBLIC_API_ROOT_NODE: config.apiURL,
    NEXT_PUBLIC_SUPABASE_URL: 'https://your-project.supabase.co', NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY: 'your-anon-key',
    E2E_WEB_FIXTURE: configFile, E2E_REPORT_DIR: reportDir,
    SMTP_HOST: '127.0.0.1', SMTP_PORT: String(ports.smtp), SMTP_SECURE: 'false',
    SMTP_USER: '', SMTP_PASS: '', SMTP_REQUIRE_TLS: 'false',
    MAIL_FROM: 'VietSign <noreply@example.invalid>', APP_WEB_URL: config.baseURL,
  };
  const mediaTools = Object.fromEntries(['FFPROBE_PATH','FFMPEG_PATH'].map(key => [key,execFileSync(env[key],['-version'],{windowsHide:true,encoding:'utf8'}).split(/\r?\n/)[0]]));
  const dev = process.argv.includes('--dev');
  const webpack = process.argv.includes('--webpack');
  config.mode = dev ? 'development' : 'production';
  config.bundler = webpack ? 'webpack' : 'turbopack';
  saveConfig();
  const nextCLI = path.join(root, 'frontend/node_modules/next/dist/bin/next');
  if (!dev) {
    console.log('E1: building frontend; log in the private run directory.');
    const build = child(process.execPath, [nextCLI, 'build', ...(webpack ? ['--webpack'] : [])], { cwd: path.join(root, 'frontend'), env }, 'build.log');
    assert.equal(await completed(build), 0, `Frontend build failed; inspect ${path.join(directory, 'build.log')}`);
  }
  fs.mkdirSync(config.uploadTemp,{ recursive:true });
  const faults=child(process.execPath,[path.join(root,'scripts/e2e/practice-fault-server.cjs')],{ cwd:root,env },'practice-faults.log');
  await waitHTTP(`http://127.0.0.1:${ports.ai}/health`,200,faults);
  const api = child(process.execPath, [path.join(root, 'backend/src/index.js')],
    { cwd: path.join(root, 'backend'), env }, 'backend.log');
  await waitHTTP(`${config.apiURL}/me`, 401, api);
  // Confirm app identity and real DB credentials through its auth/profile routes.
  const auth = await fetch(`${config.apiURL}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: config.users.admin.email, password: config.users.admin.password }) });
  assert.equal(auth.status, 200, 'Real backend cannot authenticate the isolated fixture');
  const token = (await auth.json()).accessToken;
  const profile = await fetch(`${config.apiURL}/users/profile`, { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(profile.status, 200);
  assert.equal((await profile.json()).user.email, config.users.admin.email);
  const frontend = child(process.execPath, [nextCLI, dev ? 'dev' : 'start', ...(dev && webpack ? ['--webpack'] : []), '-H', '127.0.0.1', '-p', String(ports.web)],
    { cwd: path.join(root, 'frontend'), env: { ...env, NODE_ENV: dev ? 'development' : 'production' } }, 'frontend.log');
  await waitHTTP(`${config.baseURL}/login`, 200, frontend);
  const sourcePaths = execFileSync('rg', ['--files', 'backend/src', 'frontend/src', 'frontend/e2e/web', 'scripts/e2e',
    'database/migrations/20261202_add_lesson_view.sql','database/migrations/20261202_add_auth_session_version.sql','database/migrations/20261203_add_exam_submission_request.sql','database/migrations/20261203_add_exam_practice_media.sql',
    'frontend/e2e/fixtures/technical-sample.webm',
    'backend/package.json','backend/package-lock.json','frontend/package.json','frontend/package-lock.json',
    'backend/tests/curriculum-editor-http.test.js','frontend/playwright.web.config.ts'],
    { cwd: root, encoding: 'utf8' }).trim().split(/\r?\n/).filter(p => /\.(c?js|tsx?|json|sql|webm)$/.test(p)).sort();
  const sourceManifest = sourcePaths.map(file => ({ path: file.replaceAll('\\', '/'), sha256: sha(fs.readFileSync(path.join(root, file))) }));
  fs.writeFileSync(path.join(reportDir, 'source-manifest.json'), JSON.stringify(sourceManifest, null, 2));
  const baseline = {
    owner, runId, mode: config.mode, bundler: config.bundler, createdAt: new Date().toISOString(),
    commit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
    trackedDiffSha256: sha(execFileSync('git', ['diff', '--binary', 'HEAD'], { cwd: root, maxBuffer: 20 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })),
    sourceManifestSha256: sha(JSON.stringify(sourceManifest)), schema: config.schema, ports, database: config.database, dbUUID: config.dbUUID,
    storage: { publicBucket: env.MINIO_BUCKET_NAME, privateBucket: env.MINIO_PRACTICE_BUCKET_NAME },
    containers: [...containers], mail: 'local SMTP capture only; no relay',
    auth: 'real login/profile against isolated DB', externalProviders: 'not exercised',
    practiceAI: 'local HTTP contract stub; standalone restartable worker; model accuracy not evaluated', mediaTools,
  };
  fs.writeFileSync(path.join(reportDir, 'environment.json'), JSON.stringify(baseline, null, 2));
  console.log('E2: running browser journeys and separately labelled API security checks.');
  const args = process.argv.slice(2).filter(a => a !== '--dev' && a !== '--webpack');
  const test = spawn(process.execPath, [path.join(root, 'frontend/node_modules/@playwright/test/cli.js'),
    'test', '-c', 'playwright.web.config.ts', ...args],
    { cwd: path.join(root, 'frontend'), env, windowsHide: true, stdio: 'inherit' });
  children.push(test);
  process.exitCode = await completed(test);
  console.log(`Report: frontend/test-results/web/${runId}`);
}

process.once('SIGINT', () => { process.exitCode = 130; void cleanup(); });
process.once('SIGTERM', () => { process.exitCode = 143; void cleanup(); });
main().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(cleanup);
