const crypto=require('crypto');
const db=require('../../../db');
const { minioClient,bucketName,practiceBucketName }=require('../../../utils/minio');
const { ensureSchema }=require('./practiceSchema.service');
const { legacyKey,hash,transaction,removeStaged }=require('./practiceMedia.service');

async function read(bucket,key) {
  const source=await minioClient.getObject(bucket,key), chunks=[]; let size=0;
  try {
    for await (const chunk of source) { size+=chunk.length; if (size>50*1024*1024) throw new Error('Legacy video exceeds migration limit'); chunks.push(chunk); }
    return Buffer.concat(chunks);
  } finally { source.destroy(); }
}

async function denyLegacy(keys,remove=false) {
  const policy=JSON.parse(await minioClient.getBucketPolicy(bucketName).catch(error => {
    if (error.code==='NoSuchBucketPolicy') return '{"Version":"2012-10-17","Statement":[]}'; throw error;
  }));
  const sid='ExamLegacyPrivate';
  const resources=new Set((policy.Statement || []).find(s => s.Sid===sid)?.Resource || []);
  for (const key of keys) {
    const arn=`arn:aws:s3:::${bucketName}/${key}`;
    if (remove) resources.delete(arn); else resources.add(arn);
  }
  policy.Statement=(policy.Statement || []).filter(s => s.Sid!==sid);
  if (resources.size) policy.Statement.push({ Sid:sid,Effect:'Deny',Principal:{ AWS:['*'] },Action:['s3:GetObject'],Resource:[...resources] });
  await minioClient.setBucketPolicy(bucketName,JSON.stringify(policy));
}

async function migrate({ apply=false }={}) {
  if (apply) await ensureSchema();
  const [[schema]]=await db.query("SELECT COUNT(*) n FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='exam_practice_video'");
  const [rows]=await db.query(schema.n ? `SELECT q.question_exam_user_id id,q.minio_path,v.video_id,v.object_key,v.legacy_key FROM question_exam_user_mapping q
    LEFT JOIN exam_practice_video v ON v.mapping_id=q.question_exam_user_id WHERE q.minio_path IS NOT NULL AND (v.video_id IS NULL OR v.legacy_key IS NOT NULL)` : 'SELECT question_exam_user_id id,minio_path FROM question_exam_user_mapping WHERE minio_path IS NOT NULL');
  const result={ scanned:rows.length,eligible:0,migrated:0,blocked:0,cleanupPending:0 };
  const cleanupKeys=new Set();
  for (const row of rows) {
    const key=row.legacy_key || legacyKey(row.minio_path);
    // Policy wildcards cannot safely represent these literal object keys.
    if (!key || /[*?]/.test(key)) { result.blocked++; continue; }
    result.eligible++;
    if (!apply) continue;
    let stagedId;
    try {
      if (!row.video_id) {
        const buffer=await read(bucketName,key), digest=hash(buffer);
        const videoId=crypto.randomUUID(), objectKey=`exam-practice/${videoId}.${buffer.subarray(4,8).toString()==='ftyp' ? 'mp4':'webm'}`;
        const mime=objectKey.endsWith('.mp4') ? 'video/mp4':'video/webm';
        await db.query(`INSERT INTO exam_practice_video (video_id,object_key,mime_type,byte_size,sha256,expires_at)
          VALUES (?,?,?,?,?,DATE_ADD(NOW(),INTERVAL 1 HOUR))`,[videoId,objectKey,mime,buffer.length,digest]);
        stagedId=videoId;
        await minioClient.putObject(practiceBucketName,objectKey,buffer,buffer.length,{'Content-Type':mime,'X-Amz-Meta-Sha256':digest});
        if (hash(await read(practiceBucketName,objectKey))!==digest) throw new Error('Copy verification failed');
        await transaction(async connection => {
          const [[current]]=await connection.query('SELECT minio_path FROM question_exam_user_mapping WHERE question_exam_user_id=? FOR UPDATE',[row.id]);
          if (current?.minio_path!==row.minio_path) throw new Error('Mapping changed during migration');
          await connection.query("UPDATE exam_practice_video SET mapping_id=?,state='READY',legacy_key=?,legacy_key_hash=? WHERE video_id=?",[row.id,key,hash(key),videoId]);
          await connection.query('UPDATE question_exam_user_mapping SET minio_path=? WHERE question_exam_user_id=?',[`/${practiceBucketName}/${objectKey}`,row.id]);
        });
        result.migrated++;
      } else {
        // A resumed migration only retires the old object after verifying the private copy still exists.
        await minioClient.statObject(practiceBucketName,row.object_key);
      }
      cleanupKeys.add(key);
    } catch { result.blocked++; if (stagedId) await removeStaged(stagedId).catch(() => {}); }
  }
  if (apply) for (const key of cleanupKeys) {
    // Shared old keys must be copied for every mapping before the public object is retired.
    const [unmigrated]=await db.query(`SELECT q.minio_path FROM question_exam_user_mapping q LEFT JOIN exam_practice_video v ON v.mapping_id=q.question_exam_user_id WHERE q.minio_path IS NOT NULL AND v.video_id IS NULL`);
    if (unmigrated.some(row => legacyKey(row.minio_path)===key)) { result.cleanupPending++; continue; }
    try {
      // Deny reads first: a failed deletion must not leave the historical URL public.
      await denyLegacy([key]);
      await minioClient.removeObject(bucketName,key);
      await denyLegacy([key],true);
    } catch { result.cleanupPending++; }
  }
  return result;
}
module.exports={ migrate };
