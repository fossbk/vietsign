import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { APIRequestContext } from '@playwright/test';
import { fixture } from './support';
import { auth, base } from './exam.support';

export const clip = fs.readFileSync(path.resolve(__dirname, '../fixtures/technical-sample.webm'));
export const storageURL = `http://127.0.0.1:${fixture.ports.storage}`;
export function storage() {
  const { Client } = require('../../../backend/node_modules/minio');
  return new Client({ endPoint: '127.0.0.1', port: fixture.ports.storage, useSSL: false,
    accessKey: fixture.owner, secretKey: fixture.storagePassword });
}
export async function objects(bucket = 'e2e-private') {
  const result: string[] = [];
  for await (const entry of storage().listObjectsV2(bucket, '', true)) result.push(entry.name);
  return result.sort();
}
export async function upload(request: APIRequestContext, examId: number, options: {
  key?: string; requestId?: string; vocabularyIds?: string | number[] | null;
  files?: Array<{ buffer: Buffer; mimeType: string; name?: string }>;
} = {}) {
  const boundary = `e2e-${crypto.randomUUID()}`;
  const chunks: Buffer[] = [];
  const field = (name: string, value: string) => chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`));
  field('examId', String(examId));
  if (options.requestId !== undefined) field('requestId', options.requestId);
  if (options.vocabularyIds !== null) field('vocabularyIds', String(options.vocabularyIds ?? fixture.vocabularies.A));
  for (const [index, file] of (options.files || [{ buffer: clip, mimeType: 'video/webm' }]).entries()) {
    chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="videos"; filename="${file.name || `clip-${index}.webm`}"\r\nContent-Type: ${file.mimeType}\r\n\r\n`), file.buffer, Buffer.from('\r\n'));
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return request.post(`${base}/practice/submit`, { headers: { ...await auth(request, options.key), 'Content-Type': `multipart/form-data; boundary=${boundary}` }, data: Buffer.concat(chunks) });
}

export async function control(request: APIRequestContext, settings: Record<string, unknown> = {}) {
  const response = await request.post(`http://127.0.0.1:${fixture.ports.ai}/control`, {
    headers: { Authorization: `Bearer ${fixture.controlSecret}` }, data: settings,
  });
  if (!response.ok()) throw new Error('Could not configure local fault server');
}

export async function query(sql: string, params: unknown[] = []) {
  const { db } = await import('./exam.support');
  const connection = await db();
  try { return (await connection.query(sql, params))[0]; } finally { await connection.end(); }
}
export async function submitted(request: APIRequestContext, name: string) {
  const { examFixture } = await import('./exam.support');
  const exam = await examFixture(name, 'A', true);
  const response = await upload(request, exam.id, { requestId: 'upload' });
  if (!response.ok()) throw new Error(`Upload failed: ${response.status()}`);
  const body = await response.json();
  const [row] = await query('SELECT question_exam_user_id id,minio_path FROM question_exam_user_mapping WHERE attempt_id=?', [body.attemptId]);
  return { ...exam, attemptId: body.attemptId, mappingId: row.id, objectPath: row.minio_path };
}
export async function videoTicket(request: APIRequestContext, mappingId: number, key = 'student') {
  const response = await request.get(`${base}/practice-videos/${mappingId}/video-ticket`, { headers: await auth(request, key) });
  if (!response.ok()) throw new Error(`Ticket failed: ${response.status()}`);
  return `${fixture.apiURL}${(await response.json()).data.url}`;
}
export async function jobs(mappingId: number) {
  return query('SELECT * FROM exam_practice_ai_job WHERE mapping_id=? ORDER BY model_code', [mappingId]);
}
