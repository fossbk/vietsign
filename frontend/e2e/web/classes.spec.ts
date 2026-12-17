import { test, expect, fixture, login, apiToken } from './support';

test('CLASS-01 @ui student sees the enrolled class after reload', async ({ page }) => {
  await login(page, 'student');
  await page.goto('/study');
  await expect(page.getByText('E2E class A', { exact: true })).toBeVisible();
  await expect(page.getByText('E2E class B', { exact: true })).toHaveCount(0);
  await page.reload();
  await expect(page.getByText('E2E class A', { exact: true })).toBeVisible();
});

test('CLASS-01 @ui teacher sees only assigned classes on the management list', async ({ page }) => {
  await login(page, 'teacher');
  await page.goto('/classes-management');
  await expect(page.getByText('E2E class A', { exact: true })).toBeVisible();
  await expect(page.getByText('E2E class B', { exact: true })).toHaveCount(0);
});

test('CLASS-01 @ui teacher creates a class and it persists on reload', async ({ page, request }) => {
  await login(page, 'teacher');
  await page.goto('/classes-management');
  await page.getByRole('button', { name: 'Tạo lớp học mới', exact: true }).click();
  const form = page.locator('form').filter({ has: page.getByPlaceholder('Ví dụ: Lớp 10A1') });
  const name = `E2E created ${fixture.runId}`;
  await form.getByPlaceholder('Ví dụ: Lớp 10A1').fill(name);
  await form.getByPlaceholder('Ví dụ: CLASS001').fill(`NEW-${fixture.runId}`);
  // These existing selects have visible labels without htmlFor; scope by option.
  const organization = form.locator('select').filter({ has: page.locator(`option[value="${fixture.organizations.A}"]`, { hasText: `E2E ${fixture.runId} A` }) });
  if (await organization.isEnabled()) await organization.selectOption(String(fixture.organizations.A));
  const created = page.waitForResponse(r => r.url() === `${fixture.apiURL}/teaching-management/classrooms` && r.request().method() === 'POST');
  const accepted = page.waitForEvent('dialog').then(async dialog => {
    const message = dialog.message();
    await dialog.accept();
    return message;
  });
  await form.getByRole('button', { name: 'Tạo lớp học', exact: true }).click();
  const response = await created;
  expect(response.status()).toBe(201);
  const body = await response.json();
  expect(await accepted).toBe('Tạo lớp học thành công!');
  await expect(form).toHaveCount(0);
  await page.reload();
  await expect(page.getByText(name, { exact: true })).toBeVisible();
  const token = await page.evaluate(() => localStorage.getItem('access_token'));
  const saved = await request.get(`${fixture.apiURL}/teaching-management/classrooms/${body.id}`, { headers: { Authorization: `Bearer ${token}` } });
  expect(saved.status()).toBe(200);
  expect((await saved.json()).teacherId).toBe(fixture.users.teacher.id);
});

test('CLASS-02 @ui assigned teacher saves class details and the change survives reload', async ({ page }) => {
  await login(page, 'teacher');
  await page.goto(`/classes-management/${fixture.classes.A}`);
  await page.getByRole('button', { name: 'Chỉnh sửa', exact: true }).click();
  const description = `E2E edited in browser ${fixture.runId}`;
  await page.locator('textarea').fill(description);
  const saved = page.waitForResponse(r => new URL(r.url()).pathname === `/teaching-management/classrooms/${fixture.classes.A}` && r.request().method() === 'PUT');
  await page.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click();
  expect((await saved).status()).toBe(200);
  await expect(page.getByRole('button', { name: 'Chỉnh sửa', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText(description, { exact: true })).toBeVisible();
});

test('CLASS-03 @ui permission revoked during edit shows an error and retains the draft', async ({ page, request }) => {
  await login(page, 'teacher');
  const token = await page.evaluate(() => localStorage.getItem('access_token'));
  const headers = { Authorization: 'Bearer ' + token };
  const admin = { Authorization: 'Bearer ' + await apiToken(request, 'admin') };
  const created = await request.post(fixture.apiURL + '/teaching-management/classrooms', { headers, data: {
    name: 'E2E revoked while editing', organizationId: fixture.organizations.A, teacherId: fixture.users.teacher.id, classLevel: '1',
  } });
  expect(created.status()).toBe(201);
  const id = (await created.json()).id;
  const url = fixture.apiURL + '/teaching-management/classrooms/' + id;
  await page.goto('/classes-management/' + id);
  await page.getByRole('button', { name: 'Chỉnh sửa', exact: true }).click();
  const description = 'E2E forbidden browser edit ' + fixture.runId;
  await page.locator('textarea').fill(description);
  expect((await request.put(url, { headers: admin, data: { teacherId: fixture.users.peerTeacher.id } })).status()).toBe(200);
  const previous = await (await request.get(url, { headers: admin })).json();
  const rejected = page.waitForResponse(r => new URL(r.url()).pathname === new URL(url).pathname && r.request().method() === 'PUT');
  await page.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click();
  expect((await rejected).status()).toBe(403);
  await expect(page.getByRole('alert').filter({ hasText: 'Không thể lưu thay đổi' })).toBeVisible();
  await expect(page.locator('textarea')).toHaveValue(description);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Chỉnh sửa', exact: true })).toHaveCount(0);
  const after = await request.get(url, { headers: admin });
  expect(after.status()).toBe(200);
  expect(await after.json()).toEqual(previous);
});
