import { test, expect, fixture, apiToken } from './support';
import type { APIRequestContext } from '@playwright/test';

const base = `${fixture.apiURL}/teaching-management`;
async function auth(request: APIRequestContext, key = 'student') {
  return { Authorization: `Bearer ${await apiToken(request, key)}` };
}
const ids = (body: any) => body.data.map((row: any) => Number(row.id));

for (const key of ['student', 'teacher', 'peerTeacher', 'leftStudent']) {
  test(`READ-01 @api ${key}: list and count cannot expose another classroom`, async ({ request }) => {
    const headers = await auth(request, key);
    const response = await request.get(`${base}/classrooms`, { headers });
    expect(response.status()).toBe(200);
    const body = await response.json();
    const expected = ['student', 'teacher'].includes(key) ? [fixture.classes.A] : [];
    expect(ids(body).filter((id: number) => [fixture.classes.A, fixture.classes.B].includes(id))).toEqual(expected);
    expect(body.total).toBe(body.data.length);
    for (const query of [`teacherId=${fixture.users.otherTeacher.id}`, `studentId=${fixture.users.otherStudent.id}`, `organizationIds=${fixture.organizations.B}`, 'limit=1&page=2']) {
      const filtered = await request.get(`${base}/classrooms?${query}`, { headers });
      expect(filtered.status()).toBe(200);
      expect(ids(await filtered.json())).not.toContain(fixture.classes.B);
    }
    expect((await request.get(`${base}/classrooms/${fixture.classes.B}`, { headers })).status()).toBe(403);
  });
}

test('READ-02 @api active member and school admin can read their class; former member cannot', async ({ request }) => {
  for (const [key, expected] of [['student', 200], ['teacher', 200], ['schoolAdmin', 200], ['leftStudent', 403]] as const) {
    const headers = await auth(request, key);
    expect((await request.get(`${base}/classrooms/${fixture.classes.A}`, { headers })).status()).toBe(expected);
  }
});

for (const path of [
  () => `/topics/${fixture.topics.B}`, () => `/topics/${fixture.topics.B}/vocabularies`,
  () => `/topics/classroom/${fixture.classes.B}`, () => `/lessons/${fixture.lessons.B}`,
  () => `/lessons/topic/${fixture.topics.B}`, () => `/lessons/classroom/${fixture.classes.B}`,
  () => `/lessons/statistics?classroom_id=${fixture.classes.B}`,
]) {
  test(`READ-03 @api forbidden resource ${path.toString()}`, async ({ request }) => {
    const headers = await auth(request);
    expect((await request.get(base + path(), { headers })).status()).toBe(403);
  });
}

test('READ-04 @api topic lists, search, creator filters and totals respect private sharing', async ({ request }) => {
  const headers = await auth(request);
  for (const path of ['/topics', '/topics/search/by-name?name=E2E', `/topics/creator/${fixture.users.otherTeacher.id}`]) {
    const response = await request.get(base + path, { headers });
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(ids(body)).not.toContain(fixture.topics.B);
    expect(ids(body)).toContain(fixture.topics.common);
    expect(body.total).toBe(body.data.length);
  }
});

test('READ-05 @api public and assigned topic lessons are visible without exposing private lessons', async ({ request }) => {
  const headers = await auth(request);
  const response = await request.get(`${base}/lessons`, { headers });
  expect(response.status()).toBe(200);
  const visible = ids(await response.json());
  expect(visible).toContain(fixture.lessons.A);
  expect(visible).toContain(fixture.lessons.common);
  expect(visible).not.toContain(fixture.lessons.B);
  const filtered = await request.get(`${base}/lessons?topic_id=${fixture.topics.common}`, { headers });
  expect(ids(await filtered.json())).toEqual([fixture.lessons.common]);
  for (const id of [fixture.lessons.A, fixture.lessons.common]) {
    expect((await request.get(`${base}/lessons/${id}`, { headers })).status()).toBe(200);
  }
});

test('WRITE-01 @api teacher cannot create, edit or reorder lessons outside their scope', async ({ request }) => {
  const headers = await auth(request, 'teacher');
  expect((await request.post(`${base}/lessons`, { headers, data: { name: 'forbidden', classroom_id: fixture.classes.B, topic_id: fixture.topics.B } })).status()).toBe(403);
  expect((await request.put(`${base}/lessons/${fixture.lessons.B}`, { headers, data: { name: 'forbidden', classroom_id: fixture.classes.A } })).status()).toBe(403);
  expect((await request.put(`${base}/lessons/${fixture.lessons.A}`, { headers, data: { classroom_id: fixture.classes.B } })).status()).toBe(403);
  expect((await request.put(`${base}/lessons/topic/${fixture.topics.B}/reorder`, { headers, data: { lessons: [{ lesson_id: fixture.lessons.B, order_number: 7 }] } })).status()).toBe(403);
});

test('WRITE-02 @api teacher can create and edit an owned lesson; invalid reorder is atomic', async ({ request }) => {
  const headers = await auth(request, 'teacher');
  const created = await request.post(`${base}/lessons`, { headers, data: {
    name: 'E2E editable lesson', classroom_id: fixture.classes.A, topic_id: fixture.topics.A, order_number: 4,
  } });
  expect(created.status()).toBe(201);
  const id = (await created.json()).data.id;
  expect((await request.put(`${base}/lessons/${id}`, { headers, data: { description: 'saved' } })).status()).toBe(200);
  expect((await (await request.get(`${base}/lessons/${id}`, { headers })).json()).data.description).toBe('saved');
  const reordered = await request.put(`${base}/lessons/topic/${fixture.topics.A}/reorder`, { headers, data: {
    lessons: [{ lesson_id: id, order_number: 99 }, { lesson_id: fixture.lessons.B, order_number: 100 }],
  } });
  expect([400, 403]).toContain(reordered.status());
  expect((await (await request.get(`${base}/lessons/${id}`, { headers })).json()).data.order_number).toBe(4);
});

test('TOPIC-01 @api assignment with one forbidden topic does not partially assign the allowed one', async ({ request }) => {
  const headers = await auth(request, 'teacher');
  const created = await request.post(`${base}/topics`, { headers, data: { name: 'E2E unassigned', is_common: false } });
  expect(created.status()).toBe(201);
  const id = (await created.json()).data.id;
  const response = await request.post(`${base}/topics/classroom/${fixture.classes.A}/assign`, { headers, data: { topic_ids: [id, fixture.topics.B] } });
  expect(response.status()).toBe(403);
  const list = await request.get(`${base}/topics/classroom/${fixture.classes.A}`, { headers });
  expect(ids(await list.json())).not.toContain(id);
});

test('TOPIC-02 @api shared topic is readable and assignable but cannot be edited by another teacher', async ({ request }) => {
  const headers = await auth(request, 'teacher');
  expect((await request.get(`${base}/topics/${fixture.topics.common}`, { headers })).status()).toBe(200);
  expect((await request.put(`${base}/topics/${fixture.topics.common}`, { headers, data: { name: 'forbidden' } })).status()).toBe(403);
  expect((await request.post(`${base}/topics/classroom/${fixture.classes.A}/assign`, { headers, data: { topic_ids: [fixture.topics.common] } })).status()).toBe(201);
  expect((await request.delete(`${base}/topics/classroom/${fixture.classes.A}/${fixture.topics.common}`, { headers })).status()).toBe(200);
});

for (const path of [
  () => `/learn/topics/${fixture.topics.B}`, () => `/learn/topics/${fixture.topics.B}/steps`,
  () => `/learn/vocabulary/progress?topic_id=${fixture.topics.B}`,
]) {
  test(`LEARN-01 @api private topic is denied through learner endpoint ${path.toString()}`, async ({ request }) => {
    expect((await request.get(fixture.apiURL + path(), { headers: await auth(request) })).status()).toBe(403);
  });
}

test('LEARN-02 @api progress belongs to authenticated student and rejects an inaccessible vocabulary', async ({ request }) => {
  const otherHeaders = await auth(request);
  const progressURL = `${fixture.apiURL}/learn/vocabulary/progress?topic_id=${fixture.topics.A}`;
  const before = (await (await request.get(progressURL, { headers: otherHeaders })).json()).data.summary;
  const headers = await auth(request, 'peerStudent');
  const saved = await request.post(`${fixture.apiURL}/learn/vocabulary/learned`, { headers, data: {
    vocabularyId: fixture.vocabularies.A, userId: fixture.users.student.id,
  } });
  expect(saved.status()).toBe(200);
  expect((await saved.json()).data.userId).toBe(fixture.users.peerStudent.id);
  const forbidden = await request.post(`${fixture.apiURL}/learn/vocabulary/learned`, { headers, data: { vocabularyId: fixture.vocabularies.B } });
  expect(forbidden.status()).toBe(403);
  const other = await request.get(progressURL, { headers: otherHeaders });
  expect((await other.json()).data.summary).toEqual(before);
});

test('TOPIC-03 @api removing a legacy class link revokes content and progress access', async ({ request }) => {
  const headers = await auth(request, 'peerStudent');
  const topicURL = `${fixture.apiURL}/learn/topics/${fixture.topics.legacyA}`;
  const listURL = `${fixture.apiURL}/learn/topics?classroom_id=${fixture.classes.A}`;
  const all = await request.get(`${fixture.apiURL}/learn/topics`, { headers });
  expect(all.status()).toBe(200);
  const body = await all.json();
  expect(ids(body)).not.toContain(fixture.topics.B);
  expect(body.total).toBe(body.data.length);
  const list = await request.get(listURL, { headers });
  expect(list.status()).toBe(200);
  expect(ids(await list.json())).toContain(fixture.topics.legacyA);
  expect((await request.get(`${fixture.apiURL}/learn/topics?classroom_id=${fixture.classes.B}`, { headers })).status()).toBe(403);
  expect((await request.get(topicURL, { headers })).status()).toBe(200);
  expect((await request.post(`${fixture.apiURL}/learn/vocabulary/learned`, { headers, data: { vocabularyId: fixture.vocabularies.legacyA } })).status()).toBe(200);
  expect((await request.delete(`${base}/topics/classroom/${fixture.classes.A}/${fixture.topics.legacyA}`, { headers: await auth(request, 'teacher') })).status()).toBe(200);
  expect((await request.get(topicURL, { headers })).status()).toBe(403);
  expect(ids(await (await request.get(listURL, { headers })).json())).not.toContain(fixture.topics.legacyA);
  expect((await request.get(`${fixture.apiURL}/learn/vocabulary/progress?topic_id=${fixture.topics.legacyA}`, { headers })).status()).toBe(403);
  expect((await request.post(`${fixture.apiURL}/learn/vocabulary/learned`, { headers, data: { vocabularyId: fixture.vocabularies.legacyA } })).status()).toBe(403);
  const history = await request.get(`${fixture.apiURL}/learn/vocabulary/progress`, { headers });
  expect(history.status()).toBe(200);
  expect((await history.json()).data.vocabularies.map((v: any) => v.vocabularyId)).not.toContain(fixture.vocabularies.legacyA);
});

test('TOPIC-04 @api owning a topic does not allow copying another teacher private vocabulary', async ({ request }) => {
  const headers = await auth(request, 'teacher');
  const created = await request.post(`${base}/topics`, { headers, data: { name: 'E2E vocabulary scope', is_common: false } });
  expect(created.status()).toBe(201);
  const id = (await created.json()).data.id;
  const url = `${base}/topics/${id}/vocabularies`;
  expect((await request.put(url, { headers, data: { vocabulary_ids: [fixture.vocabularies.common] } })).status()).toBe(200);
  expect((await request.put(url, { headers, data: { vocabulary_ids: [fixture.vocabularies.A, fixture.vocabularies.B] } })).status()).toBe(403);
  expect(ids(await (await request.get(url, { headers })).json())).toEqual([fixture.vocabularies.common]);
});

test('WRITE-03 @api valid lesson reorder persists and school admin deletion respects class scope', async ({ request }) => {
  const headers = await auth(request, 'teacher');
  const created = await request.post(`${base}/lessons`, { headers, data: { name: 'E2E lifecycle lesson', topic_id: fixture.topics.A, classroom_id: fixture.classes.A } });
  expect(created.status()).toBe(201);
  const id = (await created.json()).data.id;
  expect((await request.put(`${base}/lessons/topic/${fixture.topics.A}/reorder`, { headers, data: { lessons: [{ lesson_id: id, order_number: 8 }] } })).status()).toBe(200);
  expect((await (await request.get(`${base}/lessons/${id}`, { headers })).json()).data.order_number).toBe(8);
  const admin = await auth(request, 'schoolAdmin');
  expect((await request.delete(`${base}/lessons/${fixture.lessons.B}`, { headers: admin })).status()).toBe(403);
  expect((await request.delete(`${base}/lessons/${id}`, { headers: admin })).status()).toBe(200);
  expect((await request.get(`${base}/lessons/${id}`, { headers })).status()).toBe(404);
});

test('LEARN-03 @api quiz and game attempts use authenticated identity and deny private topics', async ({ request }) => {
  const headers = await auth(request, 'peerStudent');
  for (const endpoint of ['quiz-attempts', 'game-attempts']) {
    const data = { totalQuestions: 2, correctAnswers: 1, totalPairs: 2, matchedPairs: 1, score: 50, userId: fixture.users.student.id };
    expect((await request.post(`${fixture.apiURL}/learn/topics/${fixture.topics.B}/${endpoint}`, { headers, data })).status()).toBe(403);
    expect((await request.post(`${fixture.apiURL}/learn/topics/${fixture.topics.A}/${endpoint}`, { headers, data })).status()).toBe(201);
  }
  const url = `${base}/topics/classroom/${fixture.classes.A}/${fixture.topics.A}/statistics`;
  expect((await request.get(url, { headers: await auth(request, 'peerTeacher') })).status()).toBe(403);
  const stats = await request.get(url, { headers: await auth(request, 'teacher') });
  expect(stats.status()).toBe(200);
  const rows = (await stats.json()).data;
  expect(rows.find((row: any) => row.studentId === fixture.users.peerStudent.id)).toMatchObject({ quizAttempts: 1, gameAttempts: 1 });
  expect(rows.find((row: any) => row.studentId === fixture.users.student.id)).toMatchObject({ quizAttempts: 0, gameAttempts: 0 });
});
