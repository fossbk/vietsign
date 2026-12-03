const crypto = require('crypto');
const fs = require('fs');
const { execFile } = require('child_process');
const jwt = require('jsonwebtoken');
const db = require('../../../db');
const access = require('./examAccess.service');
const { ensureSchema } = require('./practiceSchema.service');
const { minioClient, bucketName, practiceBucketName } = require('../../../utils/minio');
const { sessionIsCurrent } = require('../../../services/accountSecurity.service');
const { stream, safeKey } = require('../../curriculum/services/curriculumVideo.service');
const { id, fail } = access;
const hash = value => crypto.createHash('sha256').update(value).digest('hex');

async function transaction(work) {
  const connection = await db.getConnection();
  try { await connection.beginTransaction(); const result = await work(connection); await connection.commit(); return result; }
  catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
}

async function inspectVideo(file) {
  const buffer = await fs.promises.readFile(file.path);
  const webm = buffer.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3]));
  const mp4 = buffer.subarray(4,8).toString() === 'ftyp';
  const mime = webm ? 'video/webm' : mp4 ? 'video/mp4' : null;
  if (!mime || ![mime,'application/octet-stream'].includes(String(file.mimetype).split(';')[0])) fail(415, 'Only valid WebM or MP4 video is accepted');
  let output;
  try {
    output = await new Promise((resolve,reject) => execFile(process.env.FFPROBE_PATH || 'ffprobe', [
      '-v','error','-protocol_whitelist','file,pipe','-select_streams','v:0','-count_packets',
      '-show_entries','packet=pts_time,duration_time:stream=codec_type,width,height,nb_read_packets:format=format_name,duration','-of','json',file.path,
    ], { timeout:15000, maxBuffer:2*1024*1024, windowsHide:true }, (error,stdout) => error ? reject(error) : resolve(stdout)));
  } catch (error) {
    if (error.code === 'ENOENT') fail(503, 'Video validation is unavailable');
    fail(415, 'Video is corrupt or cannot be decoded');
  }
  let metadata;
  try { metadata = JSON.parse(output); } catch { fail(415, 'Invalid video metadata'); }
  const video = metadata.streams?.[0], formatDuration = Number(metadata.format?.duration);
  // Browser WebM often has no format duration. Use packet timestamps as well as container metadata.
  const packets=(metadata.packets || []).filter(packet => Number.isFinite(Number(packet.pts_time)));
  const first=packets.reduce((value,packet) => Math.min(value,Number(packet.pts_time)),Infinity);
  const last=packets.reduce((value,packet) => Math.max(value,Number(packet.pts_time)+(Number(packet.duration_time) || 0)),-Infinity);
  const duration=Math.max(Number.isFinite(formatDuration) ? formatDuration:0,packets.length ? last-first:0);
  if (!video || video.codec_type !== 'video' || !(video.width > 0 && video.width <= 4096 && video.height > 0 && video.height <= 4096) || !(Number(video.nb_read_packets) > 0) || !(duration>0 && duration<=60)) fail(415, 'Video must contain frames and be at most 60 seconds');
  return { mime, size:buffer.length, digest:hash(buffer), extension:webm ? 'webm' : 'mp4' };
}

async function validateExam(connection, actor, examId, vocabularyIds) {
  await access.assertResource(actor,examId,false,false,connection);
  const [questions] = await connection.query(`SELECT m.vocabulary_id,COALESCE(v.content,m.content) target_text
    FROM vocabulary_exam_mapping m JOIN vocabulary v ON v.vocabulary_id=m.vocabulary_id WHERE m.exam_id=?`, [examId]);
  if (!questions.length || vocabularyIds.some(value => !questions.some(q => q.vocabulary_id === value))) fail(400, 'Videos must reference vocabulary in this practical exam');
  return questions;
}

async function removeStaged(videoId) {
  // Lock and recheck: a committed mapping must never be removed after an ambiguous SQL commit.
  return transaction(async connection => {
    const [[video]] = await connection.query('SELECT * FROM exam_practice_video WHERE video_id=? FOR UPDATE', [videoId]);
    if (!video || video.state === 'READY' || video.mapping_id != null) return;
    await minioClient.removeObject(practiceBucketName,video.object_key);
    await connection.query('DELETE FROM exam_practice_video WHERE video_id=?', [videoId]);
  });
}

async function cleanupStaged() {
  await ensureSchema();
  const [rows] = await db.query("SELECT video_id FROM exam_practice_video WHERE state IN ('STAGED','DELETE_PENDING') AND expires_at < NOW() LIMIT 50");
  for (const row of rows) {
    try { await removeStaged(row.video_id); } catch { break; } // Retry on the next sweep after storage recovers.
  }
}

async function submit(userId, body, files) {
  await ensureSchema();
  const actor = await access.actorFor(userId), examId = id(body.examId);
  await access.assertResource(actor,examId);
  if (body.userId !== undefined && id(body.userId) !== actor.id) fail(403, 'Submission identity must match the session');
  if (!Array.isArray(files) || !files.length) fail(400, 'At least one video is required');
  if (files.reduce((total,file) => total+file.size,0) > 50*1024*1024) fail(413, 'Combined videos exceed 50 MB');
  if (!body.vocabularyIds) fail(400, 'Explicit vocabulary IDs are required');
  const vocabularyIds = (Array.isArray(body.vocabularyIds) ? body.vocabularyIds : String(body.vocabularyIds).split(',')).map(id);
  if (vocabularyIds.length !== files.length || new Set(vocabularyIds).size !== vocabularyIds.length) fail(400, 'Each video must have one distinct vocabulary ID');
  await validateExam(db,actor,examId,vocabularyIds);
  const requestId = body.requestId ?? crypto.randomUUID();
  if (typeof requestId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(requestId)) fail(400, 'Invalid request ID');
  // Validate every file before writing any object or attempt.
  const media = [];
  for (let index=0; index<files.length; index++) media.push({ ...await inspectVideo(files[index]), vocabularyId:vocabularyIds[index], file:files[index] });
  const payloadHash = hash(JSON.stringify([...media].sort((a,b) => a.vocabularyId-b.vocabularyId).map(v => [v.vocabularyId,v.digest,v.mime])));
  const staged = [];
  try {
    // Persist intents before reserving a transaction connection. Nested pool acquisition can deadlock under concurrent uploads.
    for (const video of media) {
      video.videoId = crypto.randomUUID(); video.objectKey = `exam-practice/${video.videoId}.${video.extension}`;
      await db.query(`INSERT INTO exam_practice_video (video_id,object_key,mime_type,byte_size,sha256,expires_at)
        VALUES (?,?,?,?,?,DATE_ADD(NOW(),INTERVAL 1 HOUR))`, [video.videoId,video.objectKey,video.mime,video.size,video.digest]);
      staged.push(video.videoId);
    }
    const result = await transaction(async connection => {
      await connection.query('SELECT exam_id FROM exam WHERE exam_id=? FOR UPDATE', [examId]);
      const questions = await validateExam(connection,actor,examId,vocabularyIds);
      const [[prior]] = await connection.query('SELECT * FROM exam_practice_request WHERE user_id=? AND exam_id=? AND request_id=?', [actor.id,examId,requestId]);
      if (prior) {
        if (prior.payload_hash !== payloadHash) fail(409, 'Request ID already used for different videos');
        return { success:true, attemptId:prior.attempt_id, requestId, replayed:true };
      }
      const [attempt] = await connection.query('INSERT INTO exam_attempt (exam_id,user_id,score,started_at,finished_at) VALUES (?,?,NULL,NOW(),NOW())', [examId,actor.id]);
      const videos = [];
      for (const video of media) {
        const { videoId, objectKey } = video;
        await minioClient.putObject(practiceBucketName,objectKey,fs.createReadStream(video.file.path),video.size,{'Content-Type':video.mime,'X-Amz-Meta-Sha256':video.digest});
        const [mapping] = await connection.query('INSERT INTO question_exam_user_mapping (exam_id,question_id,user_id,attempt_id,minio_path) VALUES (?,?,?,?,?)', [examId,video.vocabularyId,actor.id,attempt.insertId,`/${practiceBucketName}/${objectKey}`]);
        await connection.query("UPDATE exam_practice_video SET state='READY',mapping_id=? WHERE video_id=?", [mapping.insertId,videoId]);
        for (const model of ['model1','model3']) await connection.query('INSERT INTO exam_practice_ai_job (mapping_id,model_code,target_text) VALUES (?,?,?)', [mapping.insertId,model,questions.find(q => q.vocabulary_id===video.vocabularyId).target_text]);
        videos.push({ id:mapping.insertId, videoTicketEndpoint:`/teaching-management/exams/practice-videos/${mapping.insertId}/video-ticket` });
      }
      await connection.query('INSERT INTO exam_practice_request (user_id,exam_id,request_id,payload_hash,attempt_id) VALUES (?,?,?,?,?)', [actor.id,examId,requestId,payloadHash,attempt.insertId]);
      return { success:true, attemptId:attempt.insertId, requestId, videos };
    });
    if (result.replayed) for (const videoId of staged) await removeStaged(videoId).catch(() => {});
    return result;
  } catch (error) {
    for (const videoId of staged) {
      // If DB is temporarily unavailable, leave the existing intent for the recovery worker.
      await db.query("UPDATE exam_practice_video SET state='DELETE_PENDING',expires_at=NOW() WHERE video_id=? AND state='STAGED' AND mapping_id IS NULL", [videoId]).catch(() => {});
      await removeStaged(videoId).catch(() => {});
    }
    if (error.status) throw error;
    fail(503,'Video storage is unavailable; retry with the same request ID');
  }
}

function legacyKey(value) {
  if (typeof value !== 'string' || !value) return null;
  let pathname = value;
  if (/^https?:\/\//i.test(value)) {
    let url;
    try { url = new URL(value); } catch { return null; }
    const configured = [process.env.MINIO_PUBLIC_URL,`${process.env.MINIO_USE_SSL === 'true' ? 'https':'http'}://${process.env.MINIO_ENDPOINT || 'localhost'}:${process.env.MINIO_PORT || 9000}`,process.env.APP_API_URL].filter(Boolean);
    if (!configured.some(origin => { try { return new URL(origin).origin === url.origin; } catch { return false; } })) return null;
    pathname = url.pathname;
  }
  for (const prefix of [`/${bucketName}/`,`/upload/${bucketName}/`,'/uploads/']) {
    if (!pathname.startsWith(prefix)) continue;
    let key;
    try { key = decodeURIComponent(pathname.slice(prefix.length)); } catch { return null; }
    return safeKey(key) && !key.includes('%') ? key : null;
  }
  return null;
}

async function videoFor(mappingId, userId) {
  await ensureSchema();
  const [[row]] = await db.query(`SELECT q.*,v.object_key,v.state FROM question_exam_user_mapping q
    LEFT JOIN exam_practice_video v ON v.mapping_id=q.question_exam_user_id WHERE q.question_exam_user_id=?`, [id(mappingId)]);
  if (!row || !row.minio_path) fail(404,'Video not found');
  await access.resultActor(row.exam_id,row.user_id,userId);
  if (row.object_key && row.state === 'READY') return { key:row.object_key, bucket:practiceBucketName };
  const key = legacyKey(row.minio_path);
  if (!key) fail(404,'Video requires storage migration');
  return { key, bucket:bucketName };
}

async function ticket(mappingId, user, authToken) {
  await videoFor(mappingId,user.user_id);
  const lifetime = Math.min(300,Number(user.exp)-Math.floor(Date.now()/1000));
  if (!(lifetime>0)) fail(401,'Session expired');
  const token = jwt.sign({ purpose:'exam-practice-video',user_id:user.user_id,mappingId:id(mappingId),credentialVersion:user.credentialVersion ?? 0,sessionHash:hash(authToken) }, process.env.JWT_SECRET,{ expiresIn:lifetime });
  return { url:`/teaching-management/exams/practice-videos/${id(mappingId)}/video?ticket=${token}`, expiresIn:lifetime };
}

async function video(req,res) {
  try {
    let payload;
    try { payload=jwt.verify(String(req.query.ticket || ''),process.env.JWT_SECRET); } catch { fail(401,'Invalid or expired video ticket'); }
    if (payload.purpose!=='exam-practice-video' || payload.mappingId!==id(req.params.mappingId) || !/^[a-f0-9]{64}$/.test(payload.sessionHash || '') || !await sessionIsCurrent({ ...payload,purpose:'access' })) fail(401,'Invalid video session');
    const [[revoked]] = await db.query('SELECT 1 FROM auth_revoked_token WHERE token_hash=? AND expires_at>NOW()', [payload.sessionHash]);
    if (revoked) fail(401,'Session revoked');
    const ref=await videoFor(payload.mappingId,payload.user_id);
    res.setHeader('Referrer-Policy','no-referrer');
    await stream(req,res,ref.key,ref.bucket);
  } catch (error) {
    if (!res.headersSent) res.status(error.status || (['NoSuchKey','NotFound'].includes(error.code) ? 404:503)).json({ message:error.status ? error.message:'Video is unavailable' });
  }
}

async function guardLegacy(req,res,key) {
  if (key.toLowerCase().startsWith('exam-practice/')) fail(403,'Use an authorized video ticket');
  await ensureSchema();
  const [[migrated]] = await db.query('SELECT 1 FROM exam_practice_video WHERE legacy_key_hash=? LIMIT 1', [hash(key)]);
  if (migrated) fail(403,'Use an authorized video ticket');
  const [candidates] = await db.query('SELECT minio_path FROM question_exam_user_mapping WHERE minio_path IS NOT NULL AND minio_path LIKE ?', [`%/${key.replace(/[\\%_]/g,'\\$&')}`]);
  if (candidates.some(row => legacyKey(row.minio_path)===key)) fail(403,'Use an authorized video ticket');
}

async function decorate(rows) {
  await ensureSchema();
  const result=[];
  for (const row of rows) {
    const [jobs] = await db.query('SELECT model_code,status,attempts,result_json,error_code FROM exam_practice_ai_job WHERE mapping_id=? ORDER BY model_code', [row.id]);
    const aiResults=jobs.length ? jobs.map(job => ({
      ...(typeof job.result_json==='string' ? JSON.parse(job.result_json):job.result_json || {}),
      model_code:job.model_code,status:job.status==='DONE' ? 'SUCCESS':job.status==='FAILED' ? 'FAILED':'PENDING',
      attempts:job.attempts,error_message:job.error_code ? 'AI chưa xử lý được video. Giáo viên vẫn có thể chấm bài.':null,
    })) : row.aiResults;
    const { aiResultJson, ...safe }=row;
    result.push({ ...safe, studentVideoUrl:null, videoTicketEndpoint:row.studentVideoUrl ? `/teaching-management/exams/practice-videos/${row.id}/video-ticket`:null, aiResults });
  }
  return result;
}

module.exports = { submit, inspectVideo, cleanupStaged, removeStaged, videoFor, ticket, video, guardLegacy, legacyKey, decorate, transaction, hash };
