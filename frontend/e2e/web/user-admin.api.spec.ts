import { test, expect, fixture, apiToken } from './support';
import type { APIRequestContext } from '@playwright/test';
const base = `${fixture.apiURL}/users`;
const auth = async (r: APIRequestContext, key = 'admin') => ({ Authorization: `Bearer ${await apiToken(r, key)}` });
const data = (name: string, org = fixture.organizations.A, code = 'STUDENT') => ({ name: `E2E ${name}`, email: `${name}.${fixture.runId}@example.invalid`, password: `E2e!${fixture.runId}`, organization_id: org, code });
async function db() { return require('../../../backend/node_modules/mysql2/promise').createConnection({ host: '127.0.0.1', port: fixture.ports.db, user: 'root', password: fixture.dbPassword, database: fixture.database }); }
async function create(r: APIRequestContext, item: any) {
  const response = await r.post(base, { headers: await auth(r), data: item });
  expect(response.status()).toBe(201);
  return (await response.json()).userId;
}

test('ADMIN-ROLE-01 @api center admin cannot change another org or grant global role', async ({ request }) => {
  const headers = await auth(request, 'centerAdmin');
  for (const [label,org,role] of [['outside',fixture.organizations.B,'TEACHER'], ['escalate',fixture.organizations.A,'ADMIN']]) {
    const id = await create(request, data(`role-${label}`, Number(org)));
    const response = await request.put(`${base}/${id}/change-role`, { headers, data: { role, organization_id: fixture.organizations.A } });
    expect(response.status()).toBe(403);
    const check = await request.get(`${base}/${id}`, { headers: await auth(request) });
    expect((await check.json()).user.code).toBe('STUDENT');
  }
});

test('ADMIN-ROLE-02 @api changing a multi-org user cannot overwrite outside membership', async ({ request }) => {
  const id = await create(request, data('role-multi'));
  const connection = await db();
  try {
    await connection.query('INSERT INTO organization_manager (user_id,organization_id,role_in_org,is_primary) VALUES (?,?,?,0)', [id,fixture.organizations.B,'STUDENT']);
    expect((await request.put(`${base}/${id}/change-role`, { headers: await auth(request, 'centerAdmin'), data: { role: 'TEACHER' } })).status()).toBe(403);
    const [rows] = await connection.query('SELECT role_in_org FROM organization_manager WHERE user_id = ?', [id]);
    expect(rows.every((r: any) => r.role_in_org === 'STUDENT')).toBe(true);
  } finally { await connection.end(); }
});

test('ADMIN-ROLE-03 @api allowed role changes persist; demotion removes permissions with existing token', async ({ request }) => {
  const item = data('role-demotion', fixture.organizations.childA, 'TEACHER');
  const id = await create(request, item);
  const signed = await request.post(`${fixture.apiURL}/auth/login`, { data: item });
  const oldHeaders = { Authorization: `Bearer ${(await signed.json()).accessToken}` };
  expect((await request.post(`${fixture.apiURL}/teaching-management/topics`, { headers: oldHeaders, data: { name: 'E2E before demotion' } })).status()).toBe(201);
  expect((await request.put(`${base}/${id}/change-role`, { headers: await auth(request, 'centerAdmin'), data: { role: 'STUDENT' } })).status()).toBe(200);
  const profile = await request.get(`${base}/profile`, { headers: oldHeaders });
  expect((await profile.json()).user.code).toBe('STUDENT');
  expect([400,403]).toContain((await request.post(`${fixture.apiURL}/teaching-management/topics`, { headers: oldHeaders, data: { name: 'forbidden' } })).status());
  const connection = await db();
  try { const [rows] = await connection.query('SELECT role_in_org FROM organization_manager WHERE user_id = ?', [id]); expect(rows).toEqual([{ role_in_org: 'STUDENT' }]); }
  finally { await connection.end(); }
});

test('ADMIN-ROLE-04 @api invalid role or ID leaves account unchanged', async ({ request }) => {
  const id = await create(request, data('role-invalid'));
  const headers = await auth(request);
  for (const role of ['', 'NOT_A_ROLE', { role: 'ADMIN' }]) expect((await request.put(`${base}/${id}/change-role`, { headers, data: { role } })).status()).toBe(400);
  expect((await request.put(`${base}/bad/change-role`, { headers, data: { role: 'STUDENT' } })).status()).toBe(400);
  expect((await (await request.get(`${base}/${id}`, { headers })).json()).user.code).toBe('STUDENT');
});

for (const key of ['schoolAdmin', 'centerAdmin']) {
  test(`ADMIN-RESET-01 @api ${key} cannot reset outside account or privileged admin`, async ({ request }) => {
    const item = data(`reset-outside-${key}`, fixture.organizations.B);
    const id = await create(request, item);
    const headers = await auth(request, key);
    expect((await request.put(`${base}/${id}/reset-password`, { headers, data: { newPassword: 'New!Pass123', organization_id: fixture.organizations.A } })).status()).toBe(403);
    expect((await request.post(`${fixture.apiURL}/auth/login`, { data: item })).status()).toBe(200);
    expect((await request.put(`${base}/${fixture.users.admin.id}/reset-password`, { headers, data: { newPassword: 'New!Pass123' } })).status()).toBe(403);
  });
}

test('ADMIN-RESET-02 @api legitimate reset hashes new password and rejects old password', async ({ request }) => {
  const item = data('reset-owned'); const id = await create(request, item);
  const headers = await auth(request, 'schoolAdmin'); const newPassword = 'New!Pass123';
  const response = await request.put(`${base}/${id}/reset-password`, { headers, data: { newPassword } });
  expect(response.status()).toBe(200);
  expect(JSON.stringify(await response.json())).not.toContain(newPassword);
  expect((await request.post(`${fixture.apiURL}/auth/login`, { data: item })).status()).toBe(401);
  expect((await request.post(`${fixture.apiURL}/auth/login`, { data: { ...item, password: newPassword } })).status()).toBe(200);
  const connection = await db();
  try { const [[row]] = await connection.query('SELECT password FROM user WHERE user_id = ?', [id]); expect(row.password).toMatch(/^\$2[aby]\$/); }
  finally { await connection.end(); }
});

test('ADMIN-RESET-03 @api invalid password types, deleted accounts and malformed IDs are rejected', async ({ request }) => {
  const item = data('reset-invalid'); const id = await create(request, item); const headers = await auth(request);
  for (const newPassword of [null, '', '123', 123456, ['Password123']]) expect((await request.put(`${base}/${id}/reset-password`, { headers, data: { newPassword } })).status()).toBe(400);
  expect((await request.put(`${base}/bad/reset-password`, { headers, data: { newPassword: 'New!Pass123' } })).status()).toBe(400);
  expect((await request.put(`${base}/${fixture.users.deleted.id}/reset-password`, { headers, data: { newPassword: 'New!Pass123' } })).status()).toBe(404);
  expect((await request.post(`${fixture.apiURL}/auth/login`, { data: item })).status()).toBe(200);
});

test('ADMIN-BULK-01 @api mixed import keeps valid rows and denies unauthorized rows individually', async ({ request }) => {
  const headers = await auth(request, 'teacher');
  const valid = { ...data('bulk-valid'), classroomId: fixture.classes.A };
  const students = [valid, valid, { ...data('bulk-outside',fixture.organizations.B), classroomId: fixture.classes.B }, { ...valid,email:`bulk-admin.${fixture.runId}@example.invalid`,code:'ADMIN' }, { name:'missing',classroomId:fixture.classes.A }];
  const response = await request.post(`${base}/students/bulk`, { headers, data: { students } });
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body).toMatchObject({ total:5,successCount:1,failureCount:4 });
  expect(body.results.map((r: any) => r.success)).toEqual([true,false,false,false,false]);
  expect(body.results[1].status).toBe(409); expect(body.results[2].status).toBe(403);
  const connection = await db();
  try {
    const [rows] = await connection.query("SELECT u.code,u.password,cs.class_room_id FROM user u JOIN class_student cs ON cs.user_id=u.user_id WHERE email = ?", [valid.email]);
    expect(rows).toHaveLength(1); expect(rows[0].code).toBe('STUDENT'); expect(rows[0].class_room_id).toBe(fixture.classes.A); expect(rows[0].password).toMatch(/^\$2[aby]\$/);
  } finally { await connection.end(); }
});

test('ADMIN-BULK-02 @api malformed rows and size limits return controlled errors', async ({ request }) => {
  const headers = await auth(request, 'schoolAdmin');
  for (const students of [[], null, {}, Array(501).fill({})]) expect((await request.post(`${base}/students/bulk`, { headers, data: { students } })).status()).toBe(400);
  const response = await request.post(`${base}/students/bulk`, { headers, data: { students:[null,123,'bad',[]] } });
  expect(response.status()).toBe(200);
  const body = await response.json(); expect(body.failureCount).toBe(4);
  expect(body.results.every((r: any) => r.status === 400)).toBe(true);
});

for (const path of ['statistics', 'vocabulary/recent-view', 'lesson/recent-view']) {
  test(`ADMIN-STATS-01 @api ${path} checks target user scope`, async ({ request }) => {
    for (const key of ['student','teacher','schoolAdmin']) expect((await request.get(`${base}/${path}/${fixture.users.otherStudent.id}`, { headers: await auth(request,key) })).status()).toBe(403);
    for (const key of ['student','teacher','schoolAdmin','admin']) expect((await request.get(`${base}/${path}/${fixture.users.student.id}`, { headers: await auth(request,key) })).status()).toBe(200);
  });
}

for (const type of ['lesson','vocabulary']) {
  test(`ADMIN-TRACK-01 @api ${type} tracking uses actual user and rejects inaccessible content`, async ({ request }) => {
    const headers = await auth(request,'peerStudent'); const ids = type === 'lesson' ? fixture.lessons : fixture.vocabularies;
    const url = `${base}/students/tracking/view-${type}`;
    expect((await request.post(url, { headers, data: { [`${type}Id`]:ids.B } })).status()).toBe(403);
    expect((await request.post(url, { headers, data: { [`${type}Id`]:ids.A, studentId:fixture.users.otherStudent.id,userId:fixture.users.otherStudent.id } })).status()).toBe(200);
    const result = await request.get(`${base}/students/progress/learning`, { headers }); expect(result.status()).toBe(200);
    expect((await result.json())[`${type}Views`]).toContainEqual(expect.objectContaining({ [`${type}_id`]:ids.A,view_count:1 }));
  });
}

test('ADMIN-ROLE-05 @api CENTER_ADMIN in A cannot use SCHOOL_ADMIN in B to change roles there', async ({request}) => {
  const id = await create(request,data('mixed-role-target',fixture.organizations.B));
  const connection = await db();
  try {
    await connection.query('INSERT INTO organization_manager (user_id,organization_id,role_in_org,is_primary) VALUES (?,?,?,0)',[fixture.users.centerAdmin.id,fixture.organizations.B,'SCHOOL_ADMIN']);
    expect((await request.put(`${base}/${id}/change-role`,{headers:await auth(request,'centerAdmin'),data:{role:'TEACHER',organization_id:fixture.organizations.A}})).status()).toBe(403);
  } finally { await connection.query('DELETE FROM organization_manager WHERE user_id = ? AND organization_id = ?',[fixture.users.centerAdmin.id,fixture.organizations.B]); await connection.end(); }
});

test('ADMIN-TRACK-02 @api concurrent views count once each and revocation filters history', async ({request}) => {
  const item = {...data('tracking-revoked'),classroomId:fixture.classes.A};
  const id = await create(request,item);
  const signed = await request.post(`${fixture.apiURL}/auth/login`,{data:item});
  const headers = {Authorization:`Bearer ${(await signed.json()).accessToken}`};
  for (const type of ['lesson','vocabulary']) {
    const target = type==='lesson'?fixture.lessons.A:fixture.vocabularies.A;
    const responses = await Promise.all(Array.from({length:5},()=>request.post(`${base}/students/tracking/view-${type}`,{headers,data:{[`${type}Id`]:target}})));
    expect(responses.map(r=>r.status())).toEqual(Array(5).fill(200));
  }
  const progress = await request.get(`${base}/students/progress/learning`,{headers});
  const body = await progress.json();
  expect(body.lessonViews).toContainEqual(expect.objectContaining({lesson_id:fixture.lessons.A,view_count:5}));
  expect(body.vocabularyViews).toContainEqual(expect.objectContaining({vocabulary_id:fixture.vocabularies.A,view_count:5}));
  const connection = await db();
  try { await connection.query("UPDATE class_student SET status='LEFT' WHERE user_id=?",[id]); }
  finally { await connection.end(); }
  const revoked = await request.get(`${base}/students/progress/learning`,{headers});
  expect(await revoked.json()).toMatchObject({lessonViews:[],vocabularyViews:[],lastActive:null});
  expect((await request.get(`${base}/statistics/${id}`,{headers:await auth(request,'teacher')})).status()).toBe(403);
});

test('ADMIN-AUTHZ-01 @api ordinary users cannot reset passwords or change roles in their own org', async ({request}) => {
  const item = data('ordinary-admin-target');
  const id = await create(request,item);
  for (const key of ['student','teacher']) {
    const headers = await auth(request,key);
    expect((await request.put(`${base}/${id}/reset-password`,{headers,data:{newPassword:'Forbidden!123'}})).status()).toBe(403);
    expect((await request.put(`${base}/${id}/change-role`,{headers,data:{role:'TEACHER'}})).status()).toBe(403);
  }
  expect((await request.put(`${base}/${id}/change-role`,{headers:await auth(request,'schoolAdmin'),data:{role:'TEACHER'}})).status()).toBe(403);
  expect((await request.post(`${fixture.apiURL}/auth/login`,{data:item})).status()).toBe(200);
  expect((await (await request.get(`${base}/${id}`,{headers:await auth(request)})).json()).user.code).toBe('STUDENT');
});

test('ADMIN-SCHEMA-01 @api history migration is repeatable without losing recorded views', async ({request}) => {
  const headers = await auth(request,'peerStudent');
  const url = `${base}/students/progress/learning`;
  const before = await (await request.get(url,{headers})).json();
  const connection = await db();
  try {
    const sql = require('fs').readFileSync(require('path').resolve(__dirname,'../../../database/migrations/20261202_add_lesson_view.sql'),'utf8');
    await connection.query(sql); await connection.query(sql);
    expect(await (await request.get(url,{headers})).json()).toEqual(before);
  } finally { await connection.end(); }
});
