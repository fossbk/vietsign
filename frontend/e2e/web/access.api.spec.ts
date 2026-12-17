// Supporting API checks, deliberately reported separately from browser journeys.
import { test, expect, fixture, apiToken } from './support';

test('ACL-01 @api guest cannot read a profile or create a classroom', async ({ request }) => {
  expect((await request.get(`${fixture.apiURL}/users/profile`)).status()).toBe(401);
  expect((await request.post(`${fixture.apiURL}/teaching-management/classrooms`, { data: {} })).status()).toBe(401);
});

test('AUTH-02 @api soft-deleted account cannot log in', async ({ request }) => {
  const user = fixture.users.deleted;
  expect((await request.post(`${fixture.apiURL}/auth/login`, { data: { email: user.email, password: user.password } })).status()).toBe(401);
});

test('AUTH-02 @api inactive account cannot obtain an authenticated profile', async ({ request }) => {
  const user = fixture.users.inactive;
  const response = await request.post(`${fixture.apiURL}/auth/login`, { data: { email: user.email, password: user.password } });
  if (response.status() === 401 || response.status() === 403) return;
  expect(response.status()).toBe(200);
  const token = (await response.json()).accessToken;
  expect([401, 403]).toContain((await request.get(`${fixture.apiURL}/users/profile`, { headers: { Authorization: `Bearer ${token}` } })).status());
});

for (const role of ['ADMIN', 'SUPER_ADMIN', 'TEACHER', 'CENTER_ADMIN', 'SCHOOL_ADMIN']) {
test(`AUTH-05 @api public registration cannot grant ${role}`, async ({ request }) => {
  const credentials = { email: `role.${role}.${fixture.runId}@example.invalid`, password: `Test-${fixture.runId}!` };
  const registered = await request.post(`${fixture.apiURL}/auth/register`, { data: { ...credentials, name: 'E2E role probe', code: role } });
  if ([400, 403, 422].includes(registered.status())) return;
  expect(registered.status()).toBe(201);
  const signed = await request.post(`${fixture.apiURL}/auth/login`, { data: credentials });
  expect(signed.status()).toBe(200);
  const token = (await signed.json()).accessToken;
  const profile = await request.get(`${fixture.apiURL}/users/profile`, { headers: { Authorization: `Bearer ${token}` } });
  expect((await profile.json()).user.code).toBe('STUDENT');
});
}

test('ACL-01 @api profile update cannot elevate a student role', async ({ request }) => {
  const token = await apiToken(request, 'profileProbe');
  const headers = { Authorization: `Bearer ${token}` };
  for (const code of ['ADMIN', 'SUPER_ADMIN', 'TEACHER', 'CENTER_ADMIN', 'SCHOOL_ADMIN']) {
    const name = `E2E profile ${code}`;
    const response = await request.put(`${fixture.apiURL}/users/profile`, { headers, data: { name, code } });
    expect(response.status()).toBe(200);
    expect((await response.json()).updatedProfile).not.toHaveProperty('code');
    const profile = await request.get(`${fixture.apiURL}/users/profile`, { headers });
    expect(profile.status()).toBe(200);
    expect((await profile.json()).user).toMatchObject({ code: 'STUDENT', name });
  }
});

test('ACL-01 @api student cannot create a classroom', async ({ request }) => {
  const token = await apiToken(request, 'student');
  const response = await request.post(`${fixture.apiURL}/teaching-management/classrooms`, {
    headers: { Authorization: `Bearer ${token}` }, data: { name: 'E2E unauthorized class', classLevel: '1', organizationId: fixture.organizations.A },
  });
  expect(response.status()).toBe(403);
});

test('ACL-02 @api teacher cannot edit a classroom in another organization', async ({ request }) => {
  const token = await apiToken(request, 'teacher');
  const headers = { Authorization: `Bearer ${token}` };
  const response = await request.put(`${fixture.apiURL}/teaching-management/classrooms/${fixture.classes.B}`, {
    headers, data: { description: `unauthorized-${fixture.runId}` },
  });
  expect(response.status()).toBe(403);
});
