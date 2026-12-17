import { test, expect, fixture, login, apiToken } from './support';

const base = `${fixture.apiURL}/teaching-management`;

test('JOURNEY-01 @ui teacher creates lesson; student reads saved content and persists vocabulary progress', async ({ page, request }) => {
  await login(page, 'teacher');
  await page.goto(`/classes-management/${fixture.classes.A}`);
  await page.getByRole('button', { name: 'Tạo Bài Học', exact: true }).first().click();
  const form = page.locator('form').filter({ has: page.getByPlaceholder('Ví dụ: Bài 01: Chào hỏi cơ bản') });
  const name = `E2E browser lesson ${fixture.runId}`;
  const content = `Nội dung giáo viên đã lưu ${fixture.runId}\nThực hành chào hỏi bằng ký hiệu.`;
  await form.getByPlaceholder('Ví dụ: Bài 01: Chào hỏi cơ bản').fill(name);
  await form.locator('select').selectOption(String(fixture.topics.A));
  await form.getByPlaceholder('Mô tả ngắn về nội dung bài học').fill('Bài học tạo từ trình duyệt');
  await form.getByPlaceholder('Nhập hướng dẫn, mục tiêu hoặc nội dung chính của bài học').fill(content);
  const created = page.waitForResponse(r => r.url() === `${base}/lessons` && r.request().method() === 'POST');
  await form.getByRole('button', { name: 'Tạo bài học', exact: true }).click();
  const response = await created;
  expect(response.status()).toBe(201);
  const id = (await response.json()).data.id;
  await expect(form).toHaveCount(0);
  await page.reload();
  await expect(page.getByText(name, { exact: true })).toBeVisible();

  await login(page, 'student');
  await page.goto(`/study/${fixture.classes.A}`);
  await page.getByRole('link').filter({ hasText: name }).click();
  await expect(page).toHaveURL(new RegExp(`/study/${fixture.classes.A}/${id}$`));
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  await expect(page.getByText(content, { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText(content, { exact: true })).toBeVisible();
  await expect(page.getByText('Tiến độ bài học', { exact: true })).toHaveCount(0);
  await page.getByRole('link', { name: 'Học theo chủ đề', exact: true }).click();
  await expect(page.getByText('E2E word A', { exact: true })).toBeVisible();
  const saved = page.waitForResponse(r => r.url() === `${fixture.apiURL}/learn/vocabulary/learned` && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Đánh dấu đã học', exact: true }).click();
  expect((await saved).status()).toBe(200);
  await expect(page.getByRole('button', { name: 'Đã học', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Đã học', exact: true })).toBeVisible();
  await expect(page.getByText('100%', { exact: true })).toBeVisible();
  const token = await page.evaluate(() => localStorage.getItem('access_token'));
  const progress = await request.get(`${fixture.apiURL}/learn/vocabulary/progress?topic_id=${fixture.topics.A}`, { headers: { Authorization: `Bearer ${token}` } });
  expect((await progress.json()).data.summary.learned).toBe(1);
});

test('JOURNEY-02 @ui direct URLs cannot display another class, lesson or private topic', async ({ page }) => {
  await login(page, 'student');
  for (const [path, message, protectedText] of [
    [`/study/${fixture.classes.B}`, 'Không tìm thấy lớp học', 'E2E class B'],
    [`/study/${fixture.classes.A}/${fixture.lessons.B}`, 'Không tìm thấy bài học', 'E2E lesson B'],
    [`/study/${fixture.classes.A}/topics/${fixture.topics.B}`, 'Không tìm thấy chủ đề', 'E2E word B'],
  ]) {
    await page.goto(path);
    await expect(page.getByText(message, { exact: true })).toBeVisible();
    await expect(page.getByText(protectedText, { exact: true })).toHaveCount(0);
  }
});

test('JOURNEY-03 @ui removing a private topic revokes student access on reload', async ({ page, request }) => {
  const headers = { Authorization: `Bearer ${await apiToken(request, 'teacher')}` };
  const name = `E2E removable topic ${fixture.runId}`;
  const created = await request.post(`${base}/topics`, { headers, data: { name, is_common: false } });
  expect(created.status()).toBe(201);
  const id = (await created.json()).data.id;
  expect((await request.post(`${base}/topics/classroom/${fixture.classes.A}/assign`, { headers, data: { topic_ids: [id] } })).status()).toBe(201);
  await login(page, 'student');
  await page.goto(`/study/${fixture.classes.A}/topics/${id}`);
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  expect((await request.delete(`${base}/topics/classroom/${fixture.classes.A}/${id}`, { headers })).status()).toBe(200);
  await page.reload();
  await expect(page.getByText('Không tìm thấy chủ đề', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name, exact: true })).toHaveCount(0);
});
