import { test, expect, fixture } from './support';
import { auth, base, db, examFixture } from './exam.support';
import { clip, upload, storageURL, storage, objects, control, query, submitted, videoTicket, jobs } from './practice-video.support';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import http from 'node:http';

test.afterEach(async ({ request }) => { await control(request); });

test('VIDEO-01 @api upload requires explicit vocabulary IDs belonging to the practical exam', async ({ request }) => {
  const exam = await examFixture('video-validation', 'A', true);
  for (const vocabularyIds of [null, String(fixture.vocabularies.B), `${fixture.vocabularies.A}junk`, `${fixture.vocabularies.A},${fixture.vocabularies.A}`]) {
    expect((await upload(request, exam.id, { vocabularyIds })).status()).toBe(400);
  }
  const connection = await db();
  try { const [[row]] = await connection.query('SELECT COUNT(*) n FROM exam_attempt WHERE exam_id=?', [exam.id]); expect(row.n).toBe(0); }
  finally { await connection.end(); }
});

test('VIDEO-02 @api disguised or truncated video bytes are rejected before persistence', async ({ request }) => {
  const exam = await examFixture('video-content', 'A', true);
  for (const file of [{ buffer: Buffer.from('<html>not a video</html>'), mimeType: 'video/webm' }, { buffer: clip.subarray(0, 16), mimeType: 'video/webm' }, { buffer: clip, mimeType: 'text/html' }]) {
    expect((await upload(request, exam.id, { files: [file] })).status()).toBe(415);
  }
  const connection = await db();
  try { const [[row]] = await connection.query('SELECT COUNT(*) n FROM exam_attempt WHERE exam_id=?', [exam.id]); expect(row.n).toBe(0); }
  finally { await connection.end(); }
});

test('VIDEO-03 @api successful clips cannot be fetched anonymously from MinIO', async ({ request }) => {
  const exam = await examFixture('video-private', 'A', true);
  const response = await upload(request, exam.id); expect(response.ok()).toBe(true);
  const connection = await db();
  try {
    const [[row]] = await connection.query('SELECT minio_path FROM question_exam_user_mapping WHERE exam_id=?', [exam.id]);
    const objectPath = new URL(row.minio_path, storageURL).pathname;
    const anonymous = await request.get(`${storageURL}${objectPath}`);
    expect([403, 404]).toContain(anonymous.status());
  } finally { await connection.end(); }
  const detail = await request.get(`${base}/practice-submission/${exam.id}/${fixture.users.student.id}`, { headers: await auth(request) });
  const rows = (await detail.json()).data;
  expect(rows[0].studentVideoUrl).toBeNull();
  expect(rows[0].videoTicketEndpoint).toContain('/video-ticket');
});

test('VIDEO-04 @api retrying one upload request creates only one attempt and clip mapping', async ({ request }) => {
  const exam = await examFixture('video-retry', 'A', true);
  const responses = await Promise.all([upload(request, exam.id, { requestId: 'same-upload' }), upload(request, exam.id, { requestId: 'same-upload' })]);
  for (const response of responses) expect(response.ok()).toBe(true);
  const bodies = await Promise.all(responses.map(r => r.json()));
  expect(bodies[0].attemptId).toBe(bodies[1].attemptId);
  const connection = await db();
  try { const [[row]] = await connection.query('SELECT COUNT(*) n FROM exam_attempt WHERE exam_id=?', [exam.id]); expect(row.n).toBe(1); }
  finally { await connection.end(); }
});

test('VIDEO-05 @api new attempts retain previous clip mappings and decisions', async ({ request }) => {
  const exam = await examFixture('video-history', 'A', true);
  const first = await upload(request, exam.id, { requestId: 'first' }); expect(first.ok()).toBe(true);
  const attemptId = (await first.json()).attemptId;
  const second = await upload(request, exam.id, { requestId: 'second' }); expect(second.ok()).toBe(true);
  const connection = await db();
  try { const [[row]] = await connection.query('SELECT COUNT(*) n FROM question_exam_user_mapping WHERE exam_id=? AND attempt_id=?', [exam.id, attemptId]); expect(row.n).toBe(1); }
  finally { await connection.end(); }
});

test('VIDEO-06 @api foreign and former class members cannot upload clips', async ({ request }) => {
  const exam = await examFixture('video-membership', 'A', true);
  for (const key of ['otherStudent', 'otherTeacher', 'leftStudent']) expect((await upload(request, exam.id, { key })).status()).toBe(403);
});

test('VIDEO-07 @api tickets stream exact bytes with seeking and safe headers', async ({ request }) => {
  const item = await submitted(request, 'ranges');
  for (const key of ['student', 'teacher', 'schoolAdmin', 'admin']) {
    const url = await videoTicket(request, item.mappingId, key);
    const response = await request.get(url);
    expect(response.status()).toBe(200); expect(await response.body()).toEqual(clip);
    expect(response.headers()['cache-control']).toContain('no-store');
    expect(response.headers()['x-content-type-options']).toBe('nosniff');
    expect(response.headers()['content-type']).toContain('video/webm');
    const range = await request.get(url, { headers: { Range: 'bytes=2-19' } });
    expect(range.status()).toBe(206); expect(await range.body()).toEqual(clip.subarray(2, 20));
    const suffix = await request.get(url, { headers: { Range: 'bytes=-8' } });
    expect(await suffix.body()).toEqual(clip.subarray(-8));
    for (const Range of ['bytes=999999999-', 'bytes=0-2,8-9', 'bytes=-0']) expect((await request.get(url, { headers: { Range } })).status()).toBe(416);
  }
});

test('VIDEO-08 @api peers and unassigned teachers cannot obtain video tickets or use upload aliases', async ({ request }) => {
  const item = await submitted(request, 'ticket-access');
  for (const key of ['peerStudent', 'otherStudent', 'peerTeacher', 'otherTeacher', 'leftStudent']) {
    expect((await request.get(`${base}/practice-videos/${item.mappingId}/video-ticket`, { headers: await auth(request, key) })).status()).toBe(403);
  }
  expect((await request.get(`${base}/practice-videos/${item.mappingId}/video-ticket`)).status()).toBe(401);
  const key = item.objectPath.replace('/e2e-private/', '');
  for (const prefix of ['/uploads/', '/upload/e2e-public/', '/e2e-public/']) expect((await request.get(`${fixture.apiURL}${prefix}${key}`)).status()).toBe(403);
});

test('VIDEO-09 @api tickets reject tampering, expiry, wrong purpose and another mapping', async ({ request }) => {
  const item = await submitted(request, 'ticket-binding');
  const url = await videoTicket(request, item.mappingId);
  const jwt = require('../../../backend/node_modules/jsonwebtoken');
  const token = new URL(url).searchParams.get('ticket')!;
  const payload = jwt.verify(token, fixture.jwtSecret); delete payload.iat; delete payload.exp;
  for (const invalid of ['broken', `${token}x`, jwt.sign({ ...payload, purpose: 'access' }, fixture.jwtSecret, { expiresIn: 60 }), jwt.sign(payload, fixture.jwtSecret, { expiresIn: -1 })]) {
    expect((await request.get(`${base}/practice-videos/${item.mappingId}/video?ticket=${invalid}`)).status()).toBe(401);
  }
  expect((await request.get(url.replace(`/${item.mappingId}/video?`, `/${item.mappingId + 1}/video?`))).status()).toBe(401);
  expect((await request.get(`${fixture.apiURL}/users/profile`, { headers: { Authorization: `Bearer ${token}` } })).status()).toBe(401);
});

test('VIDEO-10 @api logout and credential rotation invalidate already-issued tickets', async ({ request }) => {
  const item = await submitted(request, 'ticket-session');
  const headers = await auth(request);
  const issued = await request.get(`${base}/practice-videos/${item.mappingId}/video-ticket`, { headers });
  const url = fixture.apiURL + (await issued.json()).data.url;
  expect((await request.post(`${fixture.apiURL}/auth/logout`, { headers })).status()).toBe(200);
  expect((await request.get(url)).status()).toBe(401);
  const rotated = await videoTicket(request, item.mappingId);
  await query('INSERT INTO auth_user_session (user_id,credential_version) VALUES (?,1) ON DUPLICATE KEY UPDATE credential_version=credential_version+1', [fixture.users.student.id]);
  expect((await request.get(rotated)).status()).toBe(401);
});

test('VIDEO-11 @api issued tickets recheck enrollment and account status', async ({ request }) => {
  const item = await submitted(request, 'ticket-current-access');
  const url = await videoTicket(request, item.mappingId);
  try {
    await query("UPDATE class_student SET status='LEFT' WHERE user_id=? AND class_room_id=?", [fixture.users.student.id, fixture.classes.A]);
    expect((await request.get(url)).status()).toBe(403);
    await query("UPDATE class_student SET status='ACTIVE' WHERE user_id=? AND class_room_id=?", [fixture.users.student.id, fixture.classes.A]);
    await query("UPDATE user SET status='inactive' WHERE user_id=?", [fixture.users.student.id]);
    expect((await request.get(url)).status()).toBe(401);
  } finally {
    await query("UPDATE class_student SET status='ACTIVE' WHERE user_id=? AND class_room_id=?", [fixture.users.student.id, fixture.classes.A]);
    await query("UPDATE user SET status='active' WHERE user_id=?", [fixture.users.student.id]);
  }
});

test('VIDEO-12 @api a request ID cannot silently replace different video bytes', async ({ request }) => {
  const item = await submitted(request, 'request-conflict');
  // A trailing WebM Void element remains parseable, while its content hash differs.
  const changed = Buffer.concat([clip, Buffer.from([0xec, 0x81, 0x00])]);
  expect((await upload(request, item.id, { requestId: 'upload', files: [{ buffer: changed, mimeType: 'video/webm' }] })).status()).toBe(409);
  expect((await query('SELECT COUNT(*) n FROM exam_attempt WHERE exam_id=?', [item.id]))[0].n).toBe(1);
});

test('VIDEO-13 @api oversize, excess count and rejected uploads leave no temporary files', async ({ request }) => {
  const exam = await examFixture('limits', 'A', true);
  expect((await upload(request, exam.id, { files: [{ buffer: Buffer.alloc(10 * 1024 * 1024 + 1), mimeType: 'video/webm' }] })).status()).toBe(413);
  expect((await upload(request, exam.id, { files: Array.from({ length: 51 }, () => ({ buffer: clip, mimeType: 'video/webm' })) })).status()).toBe(413);
  expect((await upload(request, exam.id, { vocabularyIds: null })).status()).toBe(400);
  expect((await upload(request, exam.id, { key: 'otherStudent' })).status()).toBe(403);
  await expect.poll(() => fs.readdirSync(fixture.uploadTemp)).toEqual([]);
  expect((await query('SELECT COUNT(*) n FROM exam_attempt WHERE exam_id=?', [exam.id]))[0].n).toBe(0);
});

test('VIDEO-14 @api storage failure after the first clip rolls back the entire batch', async ({ request }) => {
  const exam = await examFixture('storage-rollback', 'A', true);
  await query('INSERT INTO vocabulary_exam_mapping (exam_id,vocabulary_id,content) VALUES (?,?,?)', [exam.id, fixture.vocabularies.B, 'Second clip']);
  const before = await objects();
  await control(request, { failPutAfter: 1 });
  const response = await upload(request, exam.id, { requestId: 'batch', vocabularyIds: [fixture.vocabularies.A, fixture.vocabularies.B], files: [{ buffer: clip, mimeType: 'video/webm' }, { buffer: clip, mimeType: 'video/webm' }] });
  expect(response.status()).toBe(503);
  expect((await query('SELECT COUNT(*) n FROM exam_attempt WHERE exam_id=?', [exam.id]))[0].n).toBe(0);
  expect((await query('SELECT COUNT(*) n FROM question_exam_user_mapping WHERE exam_id=?', [exam.id]))[0].n).toBe(0);
  expect(await objects()).toEqual(before);
  await control(request);
  expect((await upload(request, exam.id, { requestId: 'batch' })).status()).toBe(200);
});

test('VIDEO-15 @api failed object deletion is persisted and cleaned after storage recovery', async ({ request }) => {
  const exam = await examFixture('cleanup-recovery', 'A', true);
  await query('INSERT INTO vocabulary_exam_mapping (exam_id,vocabulary_id,content) VALUES (?,?,?)', [exam.id, fixture.vocabularies.B, 'Second clip']);
  const before = await objects();
  await control(request, { failPutAfter: 1, failDelete: true, worker: 'stop' });
  expect((await upload(request, exam.id, { vocabularyIds: [fixture.vocabularies.A, fixture.vocabularies.B], files: [{ buffer: clip, mimeType: 'video/webm' }, { buffer: clip, mimeType: 'video/webm' }] })).status()).toBe(503);
  expect((await query("SELECT COUNT(*) n FROM exam_practice_video WHERE state='DELETE_PENDING'"))[0].n).toBeGreaterThan(0);
  await control(request);
  await expect.poll(objects, { timeout: 20000 }).toEqual(before);
  await expect.poll(async () => (await query("SELECT COUNT(*) n FROM exam_practice_video WHERE state='DELETE_PENDING'"))[0].n).toBe(0);
});

test('VIDEO-16 @api both AI models finish without changing the teacher grade', async ({ request }) => {
  const item = await submitted(request, 'ai-success');
  expect((await request.post(`${base}/mark-practice`, { headers: await auth(request, 'teacher'), data: { examId: item.id, userId: fixture.users.student.id, attemptId: item.attemptId, score: 0, details: [{ id: item.mappingId, isCorrect: true }] } })).status()).toBe(200);
  await expect.poll(async () => (await jobs(item.mappingId)).map((job: any) => job.status), { timeout: 20000 }).toEqual(['DONE', 'DONE']);
  expect((await query('SELECT score FROM exam_attempt WHERE attempt_id=?', [item.attemptId]))[0].score).toBe(10);
  const rows = (await (await request.get(`${base}/practice-submission/${item.id}/${fixture.users.student.id}`, { headers: await auth(request, 'teacher') })).json()).data;
  expect(rows[0].aiResults.map((ai: any) => ai.status)).toEqual(['SUCCESS', 'SUCCESS']);
  expect(rows[0].aiResults[0].confidence).toBe(0.92);
});

for (const mode of ['error', 'malformed', 'hang']) test(`VIDEO-17-${mode} @api AI ${mode} retries finitely while the other model and manual grading remain usable`, async ({ request }) => {
  await control(request, { model1: mode });
  const item = await submitted(request, `ai-${mode}`);
  await expect.poll(async () => (await jobs(item.mappingId)).map((job: any) => job.status), { timeout: 30000 }).toEqual(['FAILED', 'DONE']);
  const records = await jobs(item.mappingId); expect(records[0].attempts).toBe(3);
  const rows = (await (await request.get(`${base}/practice-submission/${item.id}/${fixture.users.student.id}`, { headers: await auth(request) })).json()).data;
  expect(rows[0].aiResults[0].status).toBe('FAILED');
  expect(JSON.stringify(rows)).not.toContain('upstream-private-diagnostic');
  expect((await request.post(`${base}/mark-practice`, { headers: await auth(request, 'teacher'), data: { examId: item.id, userId: fixture.users.student.id, attemptId: item.attemptId, score: 0, details: [{ id: item.mappingId, isCorrect: false }] } })).status()).toBe(200);
});

test('VIDEO-18 @api a restarted worker recovers its persisted lease and fences late results', async ({ request }) => {
  await control(request, { worker: 'stop' });
  const item = await submitted(request, 'worker-restart');
  expect((await jobs(item.mappingId)).map((job: any) => job.status)).toEqual(['PENDING', 'PENDING']);
  await control(request, { model1: 'hang' });
  await expect.poll(async () => (await jobs(item.mappingId))[0].status).toBe('RUNNING');
  const oldJob = (await jobs(item.mappingId))[0];
  await control(request, { worker: 'stop' });
  // Advance the persisted lease deadline rather than waiting the production lease duration.
  await query('UPDATE exam_practice_ai_job SET locked_until=DATE_SUB(NOW(3),INTERVAL 1 SECOND) WHERE job_id=?', [oldJob.job_id]);
  await control(request);
  await expect.poll(async () => (await jobs(item.mappingId)).map((job: any) => job.status), { timeout: 20000 }).toEqual(['DONE', 'DONE']);
  const root = path.resolve(__dirname, '../../..');
  await promisify(execFile)(process.execPath, ['-e', `require('./backend/src/features/teaching-management/services/practiceAi.service').finish(${JSON.stringify(oldJob)},{label_name:'stale'},null).finally(()=>require('./backend/src/db').end())`], { cwd: root, env: process.env, windowsHide: true });
  const recovered = (await jobs(item.mappingId))[0];
  expect(recovered.attempts).toBe(2);
  expect(JSON.stringify(recovered.result_json)).not.toContain('stale');
});

test('VIDEO-19 @api legacy migration is repeatable, protects old URLs and preserves public samples', async ({ request }) => {
  const exam = await examFixture('legacy-migration', 'A', true);
  const key = `old-${fixture.runId}.webm`, sample = `sample-${fixture.runId}.webm`;
  await storage().putObject('e2e-public', key, clip, clip.length, { 'Content-Type': 'video/webm' });
  await storage().putObject('e2e-public', sample, clip, clip.length, { 'Content-Type': 'video/webm' });
  const attempt = await query('INSERT INTO exam_attempt (exam_id,user_id,finished_at) VALUES (?,?,NOW())', [exam.id, fixture.users.student.id]);
  const mapping = await query('INSERT INTO question_exam_user_mapping (exam_id,user_id,attempt_id,question_id,minio_path) VALUES (?,?,?,?,?)', [exam.id, fixture.users.student.id, attempt.insertId, fixture.vocabularies.A, `${storageURL}/e2e-public/${key}`]);
  for (const prefix of ['/uploads/', '/upload/e2e-public/', '/e2e-public/']) expect((await request.get(`${fixture.apiURL}${prefix}${key}`)).status()).toBe(403);
  const run = (args: string[]) => promisify(execFile)(process.execPath, ['backend/src/scripts/migratePracticeVideos.js', ...args], { cwd: path.resolve(__dirname, '../../..'), env: process.env, windowsHide: true });
  await run([]); expect((await request.get(`${storageURL}/e2e-public/${key}`)).status()).toBe(200);
  await run(['--apply']); await run(['--apply']);
  expect([403, 404]).toContain((await request.get(`${storageURL}/e2e-public/${key}`)).status());
  expect((await request.get(`${storageURL}/e2e-public/${sample}`)).status()).toBe(200);
  expect(await (await request.get(await videoTicket(request, mapping.insertId))).body()).toEqual(clip);
  expect((await query('SELECT COUNT(*) n FROM exam_practice_video WHERE mapping_id=?', [mapping.insertId]))[0].n).toBe(1);
});

test('VIDEO-20 @api a corrupt second clip or duplicated mapping cannot partially persist a batch', async ({ request }) => {
  const exam = await examFixture('batch-validation', 'A', true);
  await query('INSERT INTO vocabulary_exam_mapping (exam_id,vocabulary_id,content) VALUES (?,?,?)', [exam.id, fixture.vocabularies.B, 'Second clip']);
  const before = await objects();
  expect((await upload(request, exam.id, { vocabularyIds: [fixture.vocabularies.A, fixture.vocabularies.B], files: [{ buffer: clip, mimeType: 'video/webm' }, { buffer: clip.subarray(0, 16), mimeType: 'video/webm' }] })).status()).toBe(415);
  expect((await upload(request, exam.id, { vocabularyIds: [fixture.vocabularies.A, fixture.vocabularies.A], files: [{ buffer: clip, mimeType: 'video/webm' }, { buffer: clip, mimeType: 'video/webm' }] })).status()).toBe(400);
  expect(await objects()).toEqual(before);
  expect((await query('SELECT COUNT(*) n FROM exam_attempt WHERE exam_id=?', [exam.id]))[0].n).toBe(0);
});

test('VIDEO-21 @api disconnecting mid-upload removes the open temporary file', async ({ request }) => {
  const exam = await examFixture('aborted-upload', 'A', true), headers = await auth(request);
  const boundary = 'e2e-aborted-upload';
  const body = `--${boundary}\r\nContent-Disposition: form-data; name="examId"\r\n\r\n${exam.id}\r\n--${boundary}\r\nContent-Disposition: form-data; name="videos"; filename="clip.webm"\r\nContent-Type: video/webm\r\n\r\n`;
  const pending = http.request(`${base}/practice/submit`, { method: 'POST', headers: { ...headers, 'Content-Type': `multipart/form-data; boundary=${boundary}`, 'Content-Length': 1000000 } });
  pending.on('error', () => {}); pending.write(body); pending.write(clip);
  try { await expect.poll(() => fs.readdirSync(fixture.uploadTemp).length).toBeGreaterThan(0); }
  finally { pending.destroy(); }
  await expect.poll(() => fs.readdirSync(fixture.uploadTemp)).toEqual([]);
  expect((await query('SELECT COUNT(*) n FROM exam_attempt WHERE exam_id=?', [exam.id]))[0].n).toBe(0);
});

test('VIDEO-22 @api old AI jobs retain their attempt and exhausted leases become terminal after restart', async ({ request }) => {
  await control(request, { worker: 'stop' });
  const item = await submitted(request, 'old-ai-attempt');
  await query("UPDATE exam_practice_ai_job SET status='RUNNING',attempts=3,lease_token='expired',locked_until=DATE_SUB(NOW(3),INTERVAL 1 SECOND) WHERE mapping_id=? AND model_code='model1'", [item.mappingId]);
  const second = await upload(request, item.id, { requestId: 'redo' }); expect(second.ok()).toBe(true);
  const nextAttempt = (await second.json()).attemptId;
  const [next] = await query('SELECT question_exam_user_id id FROM question_exam_user_mapping WHERE attempt_id=?', [nextAttempt]);
  await control(request);
  await expect.poll(async () => (await jobs(item.mappingId)).map((job: any) => job.status)).toEqual(['FAILED', 'DONE']);
  await expect.poll(async () => (await jobs(next.id)).map((job: any) => job.status)).toEqual(['DONE', 'DONE']);
  const rows = (await (await request.get(`${base}/practice-submission/${item.id}/${fixture.users.student.id}`, { headers: await auth(request) })).json()).data;
  expect(rows).toHaveLength(1); expect(rows[0].attemptId).toBe(nextAttempt);
  expect(rows[0].aiResults.map((ai: any) => ai.status)).toEqual(['SUCCESS', 'SUCCESS']);
});

test('VIDEO-23 @api legacy deletion failure leaves the old direct URL denied and resumes safely', async ({ request }) => {
  const exam = await examFixture('legacy-delete-failed', 'A', true), key = `old-failed-${fixture.runId}.webm`;
  await storage().putObject('e2e-public', key, clip, clip.length, { 'Content-Type': 'video/webm' });
  const attempt = await query('INSERT INTO exam_attempt (exam_id,user_id,finished_at) VALUES (?,?,NOW())', [exam.id, fixture.users.student.id]);
  const mapping = await query('INSERT INTO question_exam_user_mapping (exam_id,user_id,attempt_id,question_id,minio_path) VALUES (?,?,?,?,?)', [exam.id, fixture.users.student.id, attempt.insertId, fixture.vocabularies.A, `${storageURL}/e2e-public/${key}`]);
  const run = () => promisify(execFile)(process.execPath, ['backend/src/scripts/migratePracticeVideos.js', '--apply'], { cwd: path.resolve(__dirname, '../../..'), env: process.env, windowsHide: true });
  await control(request, { failDelete: true });
  await expect(run()).rejects.toMatchObject({ code: 1 });
  expect((await request.get(`${storageURL}/e2e-public/${key}`)).status()).toBe(403);
  expect(await (await request.get(await videoTicket(request, mapping.insertId))).body()).toEqual(clip);
  await control(request); await run();
  expect([403, 404]).toContain((await request.get(`${storageURL}/e2e-public/${key}`)).status());
});

test('VIDEO-24 @api a burst exceeding the SQL pool size replays one upload without deadlocking', async ({ request }) => {
  const exam = await examFixture('concurrent-burst', 'A', true);
  const responses = await Promise.all(Array.from({ length: 12 }, () => upload(request, exam.id, { requestId: 'burst' })));
  for (const response of responses) expect(response.status()).toBe(200);
  const bodies = await Promise.all(responses.map(response => response.json()));
  expect(new Set(bodies.map(body => body.attemptId)).size).toBe(1);
  expect((await query('SELECT COUNT(*) n FROM question_exam_user_mapping WHERE exam_id=?', [exam.id]))[0].n).toBe(1);
});

test('VIDEO-25 @api the aggregate limit rejects a batch of individually permitted files', async ({ request }) => {
  const exam = await examFixture('aggregate-size', 'A', true);
  const buffer = Buffer.alloc(9 * 1024 * 1024); clip.copy(buffer);
  expect((await upload(request, exam.id, { files: Array.from({ length: 6 }, () => ({ buffer, mimeType: 'video/webm' })) })).status()).toBe(413);
  await expect.poll(() => fs.readdirSync(fixture.uploadTemp)).toEqual([]);
  expect((await query('SELECT COUNT(*) n FROM exam_attempt WHERE exam_id=?', [exam.id]))[0].n).toBe(0);
});

test('VIDEO-26 @api a small valid video exceeding sixty seconds is rejected', async ({ request }) => {
  const exam = await examFixture('video-duration', 'A', true);
  const generated = await promisify(execFile)(process.env.FFMPEG_PATH || 'ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=size=16x16:rate=1:duration=61', '-an', '-c:v', 'libvpx-vp9', '-f', 'webm', 'pipe:1'], { encoding: 'buffer', windowsHide: true, timeout: 15000, maxBuffer: 1024 * 1024 });
  expect((await upload(request, exam.id, { files: [{ buffer: generated.stdout, mimeType: 'video/webm' }] })).status()).toBe(415);
  expect((await query('SELECT COUNT(*) n FROM exam_attempt WHERE exam_id=?', [exam.id]))[0].n).toBe(0);
});

test('VIDEO-27 @api MP4 bytes with a generic MIME type are validated and served as video/mp4', async ({ request }) => {
  const exam = await examFixture('mp4-upload', 'A', true);
  const converted = await promisify(execFile)(process.env.FFMPEG_PATH || 'ffmpeg', ['-v', 'error', '-i', path.resolve(__dirname, '../fixtures/technical-sample.webm'), '-an', '-c:v', 'libx264', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', 'pipe:1'], { encoding: 'buffer', windowsHide: true, timeout: 15000, maxBuffer: 10 * 1024 * 1024 });
  const response = await upload(request, exam.id, { files: [{ buffer: converted.stdout, mimeType: 'application/octet-stream', name: 'clip.bin' }] });
  expect(response.status()).toBe(200);
  const mappingId = (await response.json()).videos[0].id;
  const video = await request.get(await videoTicket(request, mappingId));
  expect(video.status()).toBe(200); expect(video.headers()['content-type']).toContain('video/mp4');
  expect(await video.body()).toEqual(converted.stdout);
});
