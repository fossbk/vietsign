const crypto = require('crypto');
const db = require('../../../db');
const { minioClient, practiceBucketName } = require('../../../utils/minio');
const { convertToMp4 } = require('../../../utils/videoConverter');
const { normalizeSignIdentity } = require('../../../utils/signIdentity');
const { ensureSchema } = require('./practiceSchema.service');
const { transaction, cleanupStaged } = require('./practiceMedia.service');

const maxAttempts = () => Math.max(1, Number(process.env.PRACTICE_AI_MAX_ATTEMPTS || 3));
const timeout = () => Math.max(100, Number(process.env.PRACTICE_AI_GRADING_TIMEOUT_MS || 45000));
const failure = code => Object.assign(new Error(code), { code });

async function claim() {
  await ensureSchema();
  return transaction(async connection => {
    // An expired last lease must become terminal even if the process died before saving its error.
    await connection.query(`UPDATE exam_practice_ai_job SET status='FAILED',error_code='AI_TIMEOUT',lease_token=NULL,locked_until=NULL
      WHERE status='RUNNING' AND locked_until<NOW(3) AND attempts>=?`, [maxAttempts()]);
    const [[job]] = await connection.query(`SELECT j.*,v.object_key,v.mime_type FROM exam_practice_ai_job j
      JOIN exam_practice_video v ON v.mapping_id=j.mapping_id AND v.state='READY'
      WHERE ((j.status IN ('PENDING','RETRY') AND j.available_at<=NOW(3)) OR (j.status='RUNNING' AND j.locked_until<NOW(3)))
        AND j.attempts<? ORDER BY j.available_at,j.job_id LIMIT 1 FOR UPDATE SKIP LOCKED`, [maxAttempts()]);
    if (!job) return null;
    job.lease_token = crypto.randomUUID(); job.attempts++;
    await connection.query(`UPDATE exam_practice_ai_job SET status='RUNNING',attempts=?,lease_token=?,locked_until=TIMESTAMPADD(MICROSECOND,?,NOW(3)) WHERE job_id=?`,
      [job.attempts,job.lease_token,(timeout()+15000)*1000,job.job_id]);
    return job;
  });
}

async function readVideo(key, signal) {
  signal.throwIfAborted();
  const source = await minioClient.getObject(practiceBucketName,key);
  const abort = () => source.destroy(failure('AI_TIMEOUT'));
  signal.addEventListener('abort',abort,{ once:true });
  try {
    signal.throwIfAborted();
    const chunks=[]; let size=0;
    for await (const chunk of source) {
      size+=chunk.length;
      if (size>10*1024*1024) throw failure('VIDEO_SIZE');
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  } finally { signal.removeEventListener('abort',abort); source.destroy(); }
}

function normalize(payload, job) {
  const source=payload?.data && typeof payload.data==='object' ? payload.data : payload;
  const top=job.model_code==='model3' ? source?.top_k?.[0] : source;
  const label=job.model_code==='model3' ? top?.label : top?.label_name ?? top?.labelName ?? top?.recognized ?? top?.word ?? top?.action_name ?? top?.actionName;
  const confidence=job.model_code==='model3' ? top?.probability : top?.confidence ?? top?.score ?? top?.probability;
  if (typeof label!=='string' || !label.trim() || label.length>255 || typeof confidence!=='number' || !Number.isFinite(confidence) || confidence<0 || confidence>1) throw failure('AI_INVALID_RESPONSE');
  const labelId=top?.class_id ?? top?.label_id ?? top?.predicted_label ?? null;
  const normalizeText = value => normalizeSignIdentity(value || '').replace(/^(?:chữ|ký hiệu)\s+/u,'').trim();
  return { model_code:job.model_code,target_text:job.target_text,label_name:label,action_name:label,
    predicted_label: typeof labelId==='string' || typeof labelId==='number' ? String(labelId).slice(0,255) : null,
    confidence,is_match:job.target_text ? normalizeText(label)===normalizeText(job.target_text) : null };
}

async function predict(job, signal) {
  let buffer=await readVideo(job.object_key,signal);
  let mime=job.mime_type, name=job.object_key.split('/').pop();
  if (job.model_code==='model3') {
    buffer=await convertToMp4(buffer,name,{ signal }); mime='video/mp4'; name='practice.mp4';
  }
  signal.throwIfAborted();
  const base=job.model_code==='model3' ? process.env.AI_MODEL3_BASE_URL || 'http://localhost:30081' : process.env.AI_MODEL_BASE_URL || 'https://vietsign.ibme.edu.vn/vsl-api';
  const form=new FormData(); form.append('file',new Blob([buffer],{ type:mime }),name);
  const response=await fetch(`${base.replace(/\/$/,'')}/predict${job.model_code==='model3' ? '?top_k=5':''}`,{ method:'POST',body:form,signal });
  if (!response.ok) { await response.body?.cancel(); throw failure('AI_UPSTREAM_ERROR'); }
  // Reject huge/invalid success payloads; never store arbitrary upstream text or credentials.
  const chunks=[]; let size=0;
  for await (const chunk of response.body) {
    size+=chunk.length;
    if (size>64*1024) throw failure('AI_INVALID_RESPONSE');
    chunks.push(chunk);
  }
  let payload;
  try { payload=JSON.parse(Buffer.concat(chunks).toString()); } catch { throw failure('AI_INVALID_RESPONSE'); }
  return normalize(payload,job);
}

async function finish(job, result, errorCode) {
  const status=errorCode ? (job.attempts>=maxAttempts() ? 'FAILED':'RETRY') : 'DONE';
  const backoff=Math.min(60000,Number(process.env.PRACTICE_AI_RETRY_DELAY_MS || 2000)*2**(job.attempts-1));
  // Fencing prevents a delayed response from overwriting a newer lease. AI never writes teacher scores.
  await db.query(`UPDATE exam_practice_ai_job SET status=?,result_json=?,error_code=?,lease_token=NULL,locked_until=NULL,
    available_at=TIMESTAMPADD(MICROSECOND,?,NOW(3)) WHERE job_id=? AND lease_token=? AND status='RUNNING'`,
    [status,result ? JSON.stringify(result):null,errorCode || null,backoff*1000,job.job_id,job.lease_token]);
}

async function runOnce() {
  const job=await claim(); if (!job) return false;
  const controller=new AbortController(), timer=setTimeout(() => controller.abort(),timeout());
  try { await finish(job,await predict(job,controller.signal)); }
  catch (error) {
    const code=controller.signal.aborted ? 'AI_TIMEOUT' : ['AI_INVALID_RESPONSE','AI_UPSTREAM_ERROR','VIDEO_SIZE'].includes(error.code) ? error.code : 'AI_UNAVAILABLE';
    await finish(job,null,code);
  } finally { clearTimeout(timer); }
  return true;
}

let running=false;
function start() {
  if (running) return; running=true;
  const loop=async () => {
    try {
      await require('./practiceUpload.service').cleanupTempFiles(); await cleanupStaged();
      for (let count=0; count<10 && await runOnce(); count++) {}
    }
    catch { console.error('[practice-ai] Processing interrupted; persisted jobs will be retried.'); }
    setTimeout(loop,Number(process.env.PRACTICE_AI_POLL_MS || 1000)).unref();
  };
  void loop();
}
module.exports={ claim, finish, runOnce, start };
