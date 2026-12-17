import { test, expect, fixture, apiToken } from './support';
import type { APIRequestContext } from '@playwright/test';

const base = `${fixture.apiURL}/users`;
const auth = async (request: APIRequestContext, key = 'schoolAdmin') => ({ Authorization: `Bearer ${await apiToken(request, key)}` });
const records = (body: any) => body.users || body.students || body.teachers;
const safe = (value: any) => {
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    expect(key.toLowerCase()).not.toMatch(/password|token|secret/);
    safe(child);
  }
};
async function database() {
  const mysql = require('../../../backend/node_modules/mysql2/promise');
  return mysql.createConnection({ host: '127.0.0.1', port: fixture.ports.db, user: 'root', password: fixture.dbPassword, database: fixture.database });
}
const payload = (label: string, role = 'STUDENT') => ({ name: `E2E user ${label}`, email: `user.${label}.${fixture.runId}@example.invalid`, password: `E2e!${fixture.runId}`, code: role, organization_id: fixture.organizations.A });

for (const path of ['', '/students', '/teachers']) {
  test(`USER-01 @api scoped list ${path || '/users'} and totals ignore forged filters`, async ({ request }) => {
    const headers = await auth(request);
    const response = await request.get(`${base}${path}?limit=1000`, { headers });
    expect(response.status()).toBe(200);
    const body = await response.json();
    const rows = records(body);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row: any) => row.organization_id === fixture.organizations.A || row.organization_id === fixture.organizations.childA)).toBe(true);
    expect(body.meta.total).toBe(rows.length);
    expect(new Set(rows.map((r: any) => r.user_id)).size).toBe(rows.length);
    safe(body);
    for (const filter of [`organization_id=${fixture.organizations.B}`, `school_id=${fixture.organizations.B}`, `q=${fixture.users.otherStudent.email}`]) {
      const result = await request.get(`${base}${path}?${filter}`, { headers });
      expect(result.status()).toBe(200);
      expect(records(await result.json())).toEqual([]);
      expect((await result.json()).meta.total).toBe(0);
    }
  });
}

for (const [path, key] of [['', 'otherStudent'], ['/students', 'otherStudent'], ['/teachers', 'otherTeacher']]) {
  test(`USER-02 @api detail ${path || '/users'} denies cross-organization IDs`, async ({ request }) => {
    const response = await request.get(`${base}${path}/${fixture.users[key].id}?organization_id=${fixture.organizations.A}`, { headers: await auth(request) });
    expect(response.status()).toBe(403);
  });
}

test('USER-03 @api student sees self; teacher sees assigned students with minimal fields', async ({ request }) => {
  for (const key of ['student', 'teacher', 'peerTeacher']) {
    const headers = await auth(request, key);
    const response = await request.get(`${base}?limit=1000`, { headers });
    expect(response.status()).toBe(200);
    const rows = records(await response.json());
    const visible = rows.map((r: any) => r.user_id);
    expect(visible).toContain(fixture.users[key].id);
    expect(visible).not.toContain(fixture.users.otherStudent.id);
    if (key === 'teacher') {
      expect(visible).toContain(fixture.users.student.id);
      const student = rows.find((r: any) => r.user_id === fixture.users.student.id);
      expect(student).not.toHaveProperty('email');
      expect(student).not.toHaveProperty('address');
    } else expect(visible).toEqual([fixture.users[key].id]);
    safe(rows);
  }
});

test('USER-04 @api global admin responses omit credentials across all aliases', async ({ request }) => {
  const headers = await auth(request, 'admin');
  for (const path of ['', '/students', '/teachers', `/${fixture.users.student.id}`, `/students/${fixture.users.student.id}`, `/teachers/${fixture.users.teacher.id}`]) {
    const response = await request.get(base + path, { headers });
    expect(response.status()).toBe(200);
    safe(await response.json());
  }
});

for (const [path, role] of [['', 'STUDENT'], ['/students', 'STUDENT'], ['/teachers', 'TEACHER']]) {
  test(`USER-05 @api create ${path || '/users'} hashes password and supports login`, async ({ request }) => {
    const data = payload(`create-${role}-${path || 'generic'}`.replaceAll('/', ''), role);
    const response = await request.post(base + path, { headers: await auth(request), data });
    expect(response.status()).toBe(201);
    const body = await response.json();
    safe(body);
    const db = await database();
    try {
      const [[saved]] = await db.query('SELECT password,code FROM user WHERE user_id = ?', [body.userId]);
      expect(saved.password).toMatch(/^\$2[aby]\$/);
      expect(saved.code).toBe(role);
      const login = await request.post(`${fixture.apiURL}/auth/login`, { data: { email: data.email, password: data.password } });
      expect(login.status()).toBe(200);
    } finally { await db.end(); }
  });
}

for (const path of ['', '/students', '/teachers']) {
  test(`USER-06 @api ${path || '/users'} refuses create outside org and privileged roles without writes`, async ({ request }) => {
    const headers = await auth(request);
    const label = path.replace('/', '') || 'generic';
    for (const [suffix, extra] of [['org', { organization_id: fixture.organizations.B }], ['role', { code: 'ADMIN', role: 'ADMIN' }]] as const) {
      const data = { ...payload(`${label}-${suffix}`, path === '/teachers' ? 'TEACHER' : 'STUDENT'), ...extra };
      const response = await request.post(base + path, { headers, data });
      expect([400, 403]).toContain(response.status());
      const db = await database();
      try { const [rows] = await db.query('SELECT user_id FROM user WHERE email = ?', [data.email]); expect(rows).toHaveLength(0); }
      finally { await db.end(); }
    }
  });
}

for (const [path, key] of [['', 'otherStudent'], ['/students', 'otherStudent'], ['/teachers', 'otherTeacher']]) {
  test(`USER-07 @api ${path || '/users'} cannot edit or delete another org user`, async ({ request }) => {
    const headers = await auth(request);
    const url = `${base}${path}/${fixture.users[key].id}`;
    const db = await database();
    try {
      const [before] = await db.query('SELECT * FROM user WHERE user_id = ?', [fixture.users[key].id]);
      expect((await request.put(url, { headers, data: { name: 'forbidden', organization_id: fixture.organizations.A } })).status()).toBe(403);
      expect((await request.delete(url, { headers })).status()).toBe(403);
      const [after] = await db.query('SELECT * FROM user WHERE user_id = ?', [fixture.users[key].id]);
      expect(after).toEqual(before);
    } finally { await db.end(); }
  });
}

test('USER-08 @api admin edits and deletes own-org student, revoking previous session', async ({ request }) => {
  const headers = await auth(request);
  const data = payload('lifecycle');
  const created = await request.post(`${base}/students`, { headers, data });
  expect(created.status()).toBe(201);
  const id = (await created.json()).userId;
  const logged = await request.post(`${fixture.apiURL}/auth/login`, { data: { email: data.email, password: data.password } });
  expect(logged.status()).toBe(200);
  const session = { Authorization: `Bearer ${(await logged.json()).accessToken}` };
  const response = await request.put(`${base}/${id}`, { headers, data: { name: 'E2E saved student' } });
  expect(response.status()).toBe(200);
  safe(await response.json());
  expect((await (await request.get(`${base}/${id}`, { headers })).json()).user.name).toBe('E2E saved student');
  expect((await request.delete(`${base}/${id}`, { headers })).status()).toBe(200);
  expect((await request.get(`${base}/profile`, { headers: session })).status()).toBe(401);
  expect((await request.post(`${fixture.apiURL}/auth/login`, { data: { email: data.email, password: data.password } })).status()).toBe(401);
});

test('USER-09 @api edit rejects role escalation, destination spoofing and wrong typed alias atomically', async ({ request }) => {
  const headers = await auth(request);
  const db = await database();
  try {
    const [before] = await db.query('SELECT * FROM user WHERE user_id = ?', [fixture.users.teacher.id]);
    for (const data of [{ code: 'ADMIN' }, { role: 'SUPER_ADMIN' }, { organization_id: fixture.organizations.B }]) {
      const response = await request.put(`${base}/teachers/${fixture.users.teacher.id}`, { headers, data: { ...data, name: 'forbidden' } });
      expect([400, 403]).toContain(response.status());
    }
    expect((await request.delete(`${base}/teachers/${fixture.users.student.id}`, { headers })).status()).toBe(404);
    const [after] = await db.query('SELECT * FROM user WHERE user_id = ?', [fixture.users.teacher.id]);
    expect(after).toEqual(before);
  } finally { await db.end(); }
});

test('USER-10 @api multi-org account is unique, hides outside membership and denies global-profile writes', async ({ request }) => {
  const headers = await auth(request);
  const data = payload('multi');
  const created = await request.post(base, { headers, data });
  expect(created.status()).toBe(201);
  const id = (await created.json()).userId;
  const db = await database();
  try {
    await db.query('INSERT INTO organization_manager (user_id,organization_id,role_in_org,is_primary) VALUES (?,?,?,1)', [id,fixture.organizations.B,'STUDENT']);
    const list = await request.get(`${base}?q=${data.email}`, { headers });
    expect(list.status()).toBe(200);
    const body = await list.json();
    expect(body.meta.total).toBe(1);
    expect(body.users).toHaveLength(1);
    expect(body.users[0].organization_id).toBe(fixture.organizations.A);
    expect((await request.put(`${base}/${id}`, { headers, data: { name: 'forbidden' } })).status()).toBe(403);
    expect((await request.delete(`${base}/${id}`, { headers })).status()).toBe(403);
  } finally { await db.end(); }
});

test('USER-11 @api organization transfer is atomic on duplicate email and allows managed descendant', async ({ request }) => {
  const headers = await auth(request);
  const created = await request.post(base, { headers, data: payload('transfer') });
  expect(created.status()).toBe(201);
  const id = (await created.json()).userId;
  expect((await request.put(`${base}/${id}`, { headers, data: { organization_id: fixture.organizations.childA, email: fixture.users.teacher.email } })).status()).toBe(409);
  const after = await request.get(`${base}/${id}`, { headers });
  expect((await after.json()).user.organization_id).toBe(fixture.organizations.A);
  expect((await request.put(`${base}/${id}`, { headers, data: { organization_id: fixture.organizations.childA } })).status()).toBe(200);
  expect((await (await request.get(`${base}/${id}`, { headers })).json()).user.organization_id).toBe(fixture.organizations.childA);
});

test('USER-12 @api teacher creates a student only in assigned class with matching organization', async ({ request }) => {
  const headers = await auth(request, 'teacher');
  for (const extra of [{ classroomId: fixture.classes.B }, { classroomId: fixture.classes.A, organization_id: fixture.organizations.B }]) {
    expect((await request.post(`${base}/students`, { headers, data: { ...payload('teacher-denied'), ...extra } })).status()).toBe(403);
  }
  const created = await request.post(`${base}/students`, { headers, data: { ...payload('teacher-owned'), classroomId: fixture.classes.A } });
  expect(created.status()).toBe(201);
  const id = (await created.json()).userId;
  const db = await database();
  try {
    const [rows] = await db.query("SELECT class_room_id FROM class_student WHERE user_id = ? AND status = 'ACTIVE'", [id]);
    expect(rows).toEqual([{ class_room_id: fixture.classes.A }]);
  } finally { await db.end(); }
});

test('USER-13 @api invalid IDs and conflicting organization aliases never authorize writes', async ({ request }) => {
  const headers = await auth(request);
  for (const id of ['bad', '0', '999999999']) {
    expect([400,404]).toContain((await request.delete(`${base}/${id}`, { headers })).status());
  }
  expect((await request.post(base, { headers, data: { ...payload('alias'), organizationId: fixture.organizations.B } })).status()).toBe(400);
});

test('USER-14 @api self-account deletion still verifies password and revokes the session', async ({ request }) => {
  const data = payload('self-delete');
  expect((await request.post(base, { headers: await auth(request), data })).status()).toBe(201);
  const signed = await request.post(`${fixture.apiURL}/auth/login`, { data: { email: data.email, password: data.password } });
  const headers = { Authorization: `Bearer ${(await signed.json()).accessToken}` };
  expect((await request.delete(`${base}/account`, { headers, data: { password: 'wrong' } })).status()).toBe(400);
  expect((await request.delete(`${base}/account`, { headers, data: { password: data.password } })).status()).toBe(200);
  expect((await request.get(`${base}/profile`, { headers })).status()).toBe(401);
});
