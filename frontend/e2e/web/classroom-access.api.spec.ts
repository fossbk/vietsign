import { APIRequestContext } from '@playwright/test';
import { test, expect, fixture, apiToken } from './support';

const base = `${fixture.apiURL}/teaching-management/classrooms`;
async function headers(request: APIRequestContext, key: string) {
  return { Authorization: `Bearer ${await apiToken(request, key)}` };
}
async function read(request: APIRequestContext, id: number, auth: Record<string, string>) {
  const response = await request.get(`${base}/${id}`, { headers: auth });
  expect(response.status()).toBe(200);
  return response.json();
}
async function create(request: APIRequestContext, auth: Record<string, string>, organizationId: number, teacherId: number) {
  const response = await request.post(base, { headers: auth, data: {
    name: 'E2E access fixture', organizationId, teacherId, classLevel: '1',
    classCode: `ACL-${fixture.runId}-${Math.random().toString(16).slice(2)}`,
  } });
  expect(response.status()).toBe(201);
  return (await response.json()).id as number;
}

test('ACL-03 @api assigned teacher can update a class without changing ownership', async ({ request }) => {
  const auth = await headers(request, 'teacher');
  const description = `owner-${fixture.runId}`;
  const response = await request.put(`${base}/${fixture.classes.A}`, { headers: auth, data: { description } });
  expect(response.status()).toBe(200);
  expect(await read(request, fixture.classes.A, auth)).toMatchObject({ description, teacherId: fixture.users.teacher.id });
});

for (const key of ['teacher', 'schoolAdmin']) {
  test(`ACL-04 @api ${key} cannot spoof the organization of another class`, async ({ request }) => {
    const auth = await headers(request, key);
    const admin = await headers(request, 'admin');
    const before = await read(request, fixture.classes.B, admin);
    const response = await request.put(`${base}/${fixture.classes.B}?organization_id=${fixture.organizations.A}`, {
      headers: auth, data: { organizationId: fixture.organizations.A, organization_id: fixture.organizations.A, description: 'forbidden' },
    });
    expect(response.status()).toBe(403);
    expect(await read(request, fixture.classes.B, admin)).toEqual(before);
  });
}

test('ACL-05 @api another teacher in the same school cannot edit an unassigned class', async ({ request }) => {
  const auth = await headers(request, 'peerTeacher');
  const response = await request.put(`${base}/${fixture.classes.A}`, { headers: auth, data: { description: 'forbidden' } });
  expect(response.status()).toBe(403);
});

for (const data of [
  { organizationId: () => fixture.organizations.B },
  { teacherId: () => fixture.users.otherTeacher.id },
]) {
  const field = Object.keys(data)[0];
  test(`ACL-06 @api assigned teacher cannot transfer ${field}`, async ({ request }) => {
    const auth = await headers(request, 'teacher');
    const before = await read(request, fixture.classes.A, auth);
    const payload = Object.fromEntries(Object.entries(data).map(([key, value]) => [key, value!()]));
    expect((await request.put(`${base}/${fixture.classes.A}`, { headers: auth, data: payload })).status()).toBe(403);
    expect(await read(request, fixture.classes.A, auth)).toEqual(before);
  });
}

for (const key of ['teacher', 'schoolAdmin', 'unaffiliatedTeacher']) {
  test(`ACL-07 @api ${key} cannot create a class in an unrelated organization`, async ({ request }) => {
    const auth = await headers(request, key);
    expect((await request.post(base, { headers: auth, data: {
      name: 'Forbidden class', organizationId: fixture.organizations.B, classLevel: '1',
    } })).status()).toBe(403);
  });
}

test('ACL-08 @api teacher creation assigns the creator and stores the correct user foreign key', async ({ request }) => {
  const auth = await headers(request, 'teacher');
  // Deliberately make class_teacher IDs exceed all user IDs. Using insertId as
  // teacher_id would now violate the FK instead of silently selecting another user.
  const mysql = require('../../../backend/node_modules/mysql2/promise');
  const db = await mysql.createConnection({ host: '127.0.0.1', port: fixture.ports.db,
    user: 'root', password: fixture.dbPassword, database: fixture.database });
  try {
    await db.query('ALTER TABLE class_teacher AUTO_INCREMENT = 1000');
    const response = await request.post(base, { headers: auth, data: {
      name: 'E2E automatically assigned', organizationId: fixture.organizations.A, classLevel: '1',
    } });
    expect(response.status()).toBe(201);
    const id = (await response.json()).id;
    expect(await read(request, id, auth)).toMatchObject({ teacherId: fixture.users.teacher.id });
    const [[row]] = await db.query('SELECT teacher_id FROM class_room WHERE class_room_id = ?', [id]);
    expect(row.teacher_id).toBe(fixture.users.teacher.id);
    expect((await request.put(`${base}/${id}`, { headers: auth, data: { description: 'owner edit' } })).status()).toBe(200);
    const manager = await headers(request, 'schoolAdmin');
    expect((await request.put(`${base}/${id}`, { headers: manager, data: { teacherId: fixture.users.peerTeacher.id } })).status()).toBe(200);
    const [[reassigned]] = await db.query('SELECT teacher_id FROM class_room WHERE class_room_id = ?', [id]);
    expect(reassigned.teacher_id).toBe(fixture.users.peerTeacher.id);
    expect((await request.put(`${base}/${id}`, { headers: auth, data: { description: 'old owner' } })).status()).toBe(403);
    const newOwner = await headers(request, 'peerTeacher');
    expect((await request.put(`${base}/${id}`, { headers: newOwner, data: { description: 'new owner' } })).status()).toBe(200);
  } finally { await db.end(); }
});

test('ACL-09 @api school admin can manage its hierarchy but cannot move a class outside it', async ({ request }) => {
  const auth = await headers(request, 'schoolAdmin');
  const id = await create(request, auth, fixture.organizations.childA, fixture.users.teacher.id);
  expect((await request.put(`${base}/${id}`, { headers: auth, data: { description: 'managed child' } })).status()).toBe(200);
  const before = await read(request, id, auth);
  expect((await request.put(`${base}/${id}`, { headers: auth, data: { organizationId: fixture.organizations.B } })).status()).toBe(403);
  expect(await read(request, id, auth)).toEqual(before);
  expect((await request.put(`${base}/${id}`, { headers: auth, data: { organizationId: fixture.organizations.A } })).status()).toBe(200);
  expect((await request.delete(`${base}/${id}`, { headers: auth })).status()).toBe(200);
});

test('ACL-10 @api global admin retains cross-organization classroom management', async ({ request }) => {
  const auth = await headers(request, 'admin');
  const id = await create(request, auth, fixture.organizations.B, fixture.users.otherTeacher.id);
  expect((await request.put(`${base}/${id}`, { headers: auth, data: { description: 'admin edit' } })).status()).toBe(200);
  expect((await request.delete(`${base}/${id}`, { headers: auth })).status()).toBe(200);
});

test('ACL-11 @api student roster access follows classroom assignment', async ({ request }) => {
  const owner = await headers(request, 'teacher');
  const stranger = await headers(request, 'otherTeacher');
  const id = await create(request, owner, fixture.organizations.A, fixture.users.teacher.id);
  expect((await request.post(`${base}/${id}/students`, { headers: owner, data: { studentId: fixture.users.profileProbe.id } })).status()).toBe(201);
  const roster = await request.get(`${base}/${id}/students`, { headers: owner });
  expect(roster.status()).toBe(200);
  const members = (await roster.json()).data;
  expect(members).toHaveLength(1);
  expect(members[0]).toMatchObject({ user_id: fixture.users.profileProbe.id, email: fixture.users.profileProbe.email });
  expect(members[0]).not.toHaveProperty('password');
  expect(members[0]).toHaveProperty('enrollment_id');
  expect((await request.get(`${base}/${id}/students`, { headers: stranger })).status()).toBe(403);
  expect((await request.post(`${base}/${id}/students`, { headers: stranger, data: { studentId: fixture.users.otherStudent.id } })).status()).toBe(403);
  expect((await request.delete(`${base}/${id}/students`, { headers: stranger, data: { studentId: fixture.users.profileProbe.id } })).status()).toBe(403);
  expect((await request.delete(`${base}/${id}/students`, { headers: owner, data: { studentId: fixture.users.profileProbe.id } })).status()).toBe(200);
  expect((await request.delete(`${base}/${id}`, { headers: owner })).status()).toBe(403);
});

test('ACL-12 @api missing and malformed classroom IDs do not authorize writes', async ({ request }) => {
  const auth = await headers(request, 'teacher');
  expect((await request.put(`${base}/99999999`, { headers: auth, data: { description: 'missing' } })).status()).toBe(404);
  expect((await request.put(`${base}/invalid`, { headers: auth, data: { description: 'invalid' } })).status()).toBe(400);
});
