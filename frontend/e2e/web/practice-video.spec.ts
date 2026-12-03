import { test, expect, fixture, login } from './support';
import { base, examFixture } from './exam.support';
import { control, query, submitted, upload } from './practice-video.support';

test.use({ launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] }, permissions: ['camera'] });
test.afterEach(async ({ request }) => { await control(request); });

test('VIDEO-UI-01 recording survives failed upload; retry, private playback, AI polling and grading persist', async ({ page, request }) => {
  test.setTimeout(120000);
  const exam = await examFixture('browser-video', 'A', true);
  await control(request, { worker: 'stop', failPutAfter: 0 });
  await login(page, 'student');
  await page.goto(`/take-exam/${exam.id}`);
  await expect(page.getByRole('button', { name: 'Nộp bài', exact: true })).toBeDisabled();
  await expect.poll(() => page.locator('video').first().evaluate((node: HTMLVideoElement) => node.readyState)).toBeGreaterThanOrEqual(2);
  await page.getByRole('button', { name: 'Bắt đầu quay', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Nộp bài', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Xem lại file', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Xem lại file', exact: true }).click();
  await expect.poll(() => page.getByRole('dialog').locator('video').evaluate((node: HTMLVideoElement) => node.readyState)).toBeGreaterThanOrEqual(2);
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  const send = async () => {
    await page.getByRole('button', { name: 'Nộp bài', exact: true }).click();
    const pending = page.waitForResponse(r => r.url() === `${base}/practice/submit`);
    await page.getByRole('dialog').getByRole('button', { name: 'Nộp bài', exact: true }).click();
    return pending;
  };
  const failed = await send(); expect(failed.status()).toBe(503);
  await expect(page.getByText('Chưa nộp được bài. Video vẫn được giữ tại trang này, bạn có thể thử lại.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Xem lại file', exact: true })).toBeEnabled();
  const getId = (body: string) => body.match(/name="requestId"\r\n\r\n([^\r]+)/)?.[1];
  const firstId = getId(failed.request().postData() || ''); expect(firstId).toMatch(/^[a-f0-9-]{36}$/);
  await control(request, { worker: 'stop' });
  const success = await send(); expect(success.status()).toBe(200);
  expect(getId(success.request().postData() || '')).toBe(firstId);
  const attemptId = (await success.json()).attemptId;
  await expect(page).toHaveURL(/\/take-exam$/);
  expect((await query('SELECT COUNT(*) n FROM exam_attempt WHERE exam_id=?', [exam.id]))[0].n).toBe(1);

  await page.evaluate(() => localStorage.clear());
  await login(page, 'teacher');
  await page.goto(`/grading/${exam.id}/${fixture.users.student.id}`);
  await expect(page.getByText('Đang chấm AI...')).toHaveCount(2);
  await page.getByRole('checkbox', { name: 'Đúng', exact: true }).check();
  await page.getByRole('button', { name: 'Xem video', exact: true }).click();
  const video = page.getByRole('dialog').locator('video');
  await expect.poll(() => video.evaluate((node: HTMLVideoElement) => node.readyState)).toBeGreaterThanOrEqual(2);
  expect(await video.evaluate((node: HTMLVideoElement) => node.videoWidth)).toBeGreaterThan(0);
  expect(await video.getAttribute('src')).toContain('/video?ticket=');
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await control(request);
  await expect(page.getByText('Độ tin cậy: 92%')).toBeVisible({ timeout: 20000 });
  await expect(page.getByRole('checkbox', { name: 'Đúng', exact: true })).toBeChecked();
  const saved = page.waitForResponse(r => r.url() === `${base}/mark-practice`);
  await page.getByRole('button', { name: 'Lưu kết quả', exact: true }).click();
  expect((await saved).status()).toBe(200);
  await expect(page).toHaveURL(/\/grading$/);
  await page.goto(`/grading/${exam.id}/${fixture.users.student.id}`);
  await expect(page.getByRole('checkbox', { name: 'Đúng', exact: true })).toBeChecked();
  expect((await query('SELECT score FROM exam_attempt WHERE attempt_id=?', [attemptId]))[0].score).toBe(10);
});

test('VIDEO-UI-02 failed AI remains visible while teacher can watch and save a grade', async ({ page, request }) => {
  await control(request, { model1: 'malformed', model3: 'error' });
  const item = await submitted(request, 'browser-ai-failed');
  await login(page, 'teacher');
  await page.goto(`/grading/${item.id}/${fixture.users.student.id}`);
  await expect(page.getByText('model1: Lỗi AI', { exact: true })).toBeVisible({ timeout: 20000 });
  await expect(page.getByText('model3: Lỗi AI', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Xem video', exact: true }).click();
  await expect.poll(() => page.getByRole('dialog').locator('video').evaluate((node: HTMLVideoElement) => node.readyState)).toBeGreaterThanOrEqual(2);
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await page.getByRole('checkbox', { name: 'Sai', exact: true }).check();
  await page.getByRole('button', { name: 'Lưu kết quả', exact: true }).click();
  await expect(page).toHaveURL(/\/grading$/);
  expect((await query('SELECT score FROM exam_attempt WHERE attempt_id=?', [item.attemptId]))[0].score).toBe(0);
});

test('VIDEO-UI-03 a newer submission requires teacher reload and preserves the unsaved choice', async ({ page, request }) => {
  await control(request, { worker: 'stop' });
  const item = await submitted(request, 'browser-new-attempt');
  await login(page, 'teacher');
  await page.goto(`/grading/${item.id}/${fixture.users.student.id}`);
  await page.getByRole('checkbox', { name: 'Đúng', exact: true }).check();
  const newer = await upload(request, item.id, { requestId: 'redo' }); expect(newer.ok()).toBe(true);
  await expect(page.getByRole('alert').filter({ hasText: 'Học sinh đã nộp bài mới.' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Lưu kết quả', exact: true })).toBeDisabled();
  await expect(page.getByRole('checkbox', { name: 'Đúng', exact: true })).toBeChecked();
  await page.getByRole('button', { name: 'Tải lại bài', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Đúng', exact: true })).not.toBeChecked();
  await expect(page.getByRole('button', { name: 'Lưu kết quả', exact: true })).toBeEnabled();
});
