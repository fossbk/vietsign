import { test, expect, fixture, login, apiToken } from './support';

const base = `${fixture.apiURL}/users`;

test('USER-UI-01 @ui create student, login, edit and delete with persistence', async ({ page }) => {
  await login(page, 'schoolAdmin');
  await page.goto('/users-management');
  await page.getByRole('button', { name: 'Thêm người dùng', exact: true }).click();
  const form = page.locator('form').filter({ has: page.getByPlaceholder('Nhập họ và tên') });
  const name = `E2E browser student ${fixture.runId}`;
  const email = `browser.student.${fixture.runId}@example.invalid`;
  const password = `E2e!${fixture.runId}`;
  await form.getByPlaceholder('Nhập họ và tên').fill(name);
  await form.getByPlaceholder('email@vietsign.edu.vn').fill(email);
  await form.locator('input[name="password"]').fill(password);
  await form.locator('select[name="role"]').selectOption('STUDENT');
  await form.locator('select[name="grade"]').selectOption('2');
  await form.getByPlaceholder('Nhập tên trường (tìm tất cả)...').fill(`E2E ${fixture.runId} A`);
  await form.getByText(`E2E ${fixture.runId} A`, { exact: true }).click();
  const created = page.waitForResponse(r => r.url() === `${base}/students` && r.request().method() === 'POST');
  await form.getByRole('button', { name: 'Thêm', exact: true }).click();
  const response = await created;
  expect(response.status()).toBe(201);
  const id = (await response.json()).userId;
  await expect(form).toHaveCount(0);
  await page.reload();
  await expect(page.getByText(email, { exact: true })).toBeVisible();
  fixture.users.browserStudent = { id, email, password };
  await login(page, 'browserStudent');
  await page.reload();
  await expect(page).toHaveURL(/\/home$/);
  await login(page, 'schoolAdmin');
  await page.goto(`/users-management/${id}`);
  await page.getByRole('button', { name: 'Chỉnh sửa', exact: true }).click();
  await page.locator(`input[value="${name}"]`).fill(name + ' edited');
  const saved = page.waitForResponse(r => r.url() === `${base}/${id}` && r.request().method() === 'PUT');
  await page.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click();
  expect((await saved).status()).toBe(200);
  await expect(page.getByRole('button', { name: 'Chỉnh sửa', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: name + ' edited', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Xóa', exact: true }).click();
  const deleted = page.waitForResponse(r => r.url() === `${base}/${id}` && r.request().method() === 'DELETE');
  await page.getByRole('button', { name: 'Xóa', exact: true }).last().click();
  expect((await deleted).status()).toBe(200);
  await expect(page).toHaveURL(/\/users-management$/);
  await page.reload();
  await expect(page.getByText(email, { exact: true })).toHaveCount(0);
});

test('USER-UI-02 @ui cross-organization detail does not reveal user data', async ({ page }) => {
  await login(page, 'schoolAdmin');
  await page.goto(`/users-management/${fixture.users.otherStudent.id}`);
  await expect(page.getByText('Không tìm thấy người dùng', { exact: true })).toBeVisible();
  await expect(page.getByText(fixture.users.otherStudent.email, { exact: true })).toHaveCount(0);
});

test('USER-UI-03 @ui permission lost during editing retains draft and shows error', async ({ page, request }) => {
  const admin = { Authorization: `Bearer ${await apiToken(request, 'admin')}` };
  const name = `E2E moving student ${fixture.runId}`;
  const created = await request.post(base, { headers: admin, data: { name, email: `moving.${fixture.runId}@example.invalid`, code: 'STUDENT', organization_id: fixture.organizations.A } });
  expect(created.status()).toBe(201);
  const id = (await created.json()).userId;
  await login(page, 'schoolAdmin');
  await page.goto(`/users-management/${id}`);
  await page.getByRole('button', { name: 'Chỉnh sửa', exact: true }).click();
  await page.locator(`input[value="${name}"]`).fill(name + ' draft');
  expect((await request.put(`${base}/${id}`, { headers: admin, data: { organization_id: fixture.organizations.B } })).status()).toBe(200);
  const rejected = page.waitForResponse(r => r.url() === `${base}/${id}` && r.request().method() === 'PUT');
  await page.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click();
  expect((await rejected).status()).toBe(403);
  await expect(page.getByRole('alert').filter({ hasText: 'Không thể lưu thay đổi' })).toBeVisible();
  await expect(page.locator(`input[value="${name} draft"]`)).toBeVisible();
  await page.reload();
  await expect(page.getByText('Không tìm thấy người dùng', { exact: true })).toBeVisible();
  const saved = await request.get(`${base}/${id}`, { headers: admin });
  expect((await saved.json()).user.name).toBe(name);
});
