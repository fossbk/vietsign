import { test, expect, fixture, login } from './support';

for (const key of ['admin', 'teacher', 'student']) {
  test(`AUTH-01 @ui ${key}: real login, profile and reload`, async ({ page }) => {
    const user = await login(page, key);
    await page.reload();
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('user') || 'null')?.code)).toBe(user.code);
    await page.goto('/settings/account');
    await expect(page.getByText(user.email, { exact: true })).toBeVisible();
  });
}

test('AUTH-02 @ui wrong password is rejected without a session', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Tài khoản / Email').fill(fixture.users.student.email);
  await page.getByLabel('Mật khẩu', { exact: true }).fill('wrong-password');
  const response = page.waitForResponse(r => r.url().endsWith('/auth/login'));
  await page.locator('#login_form').getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  expect((await response).status()).toBe(401);
  await expect(page.getByText('Đăng nhập thất bại', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('access_token'))).toBeNull();
});

test('AUTH-03 @ui logout revokes the actual token and clears browser session', async ({ page, request }) => {
  await login(page, 'logoutUser');
  const token = await page.evaluate(() => localStorage.getItem('access_token'));
  // Existing header avatar is a clickable div without an accessible name.
  await page.locator('header .cursor-pointer').filter({ hasText: /^E$/ }).click();
  const response = page.waitForResponse(r => r.url().endsWith('/auth/logout'));
  await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
  expect((await response).status()).toBe(200);
  await expect(page).toHaveURL(fixture.baseURL + '/');
  expect(await page.evaluate(() => localStorage.getItem('access_token'))).toBeNull();
  const replay = await request.get(`${fixture.apiURL}/users/profile`, { headers: { Authorization: `Bearer ${token}` } });
  expect(replay.status()).toBe(401);
});

test('AUTH-05 @ui registration persists and can log in', async ({ page }) => {
  const email = `registered.${fixture.runId}@example.invalid`;
  const password = `Test-${fixture.runId}!`;
  await page.goto('/register');
  await page.getByLabel('Họ và tên').fill('E2E Registered');
  await page.getByLabel('Địa chỉ Email').fill(email);
  await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
  const saved = page.waitForResponse(r => r.url().endsWith('/auth/register'));
  await page.locator('#register_form').getByRole('button', { name: 'Đăng ký', exact: true }).click();
  expect((await saved).status()).toBe(201);
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel('Tài khoản / Email').fill(email);
  await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
  await page.locator('#login_form').getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('user') || 'null')?.code)).toBe('STUDENT');
});

test('AUTH-06 @ui forgot-password reaches an implemented backend flow', async ({ page }) => {
  await page.goto('/forgot-password');
  await page.getByLabel(/Email/).fill(fixture.users.student.email);
  const response = page.waitForResponse(r => r.url().endsWith('/auth/forgot-password'));
  await page.getByRole('button', { name: /Gửi/ }).click();
  expect((await response).status(), 'The visible forgot-password form must have a backend handler').toBe(200);
});
