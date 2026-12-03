import { test, expect, fixture, login } from './support';
import { base, examFixture, practiceAttempt, db } from './exam.support';

test('EXAM-UI-01 learner submits answers, sees server score and reloads review', async ({ page }) => {
  const exam = await examFixture('browser-quiz');
  await login(page, 'student');
  const detail = page.waitForResponse(r => r.url().split('?')[0] === `${base}/${exam.id}`);
  await page.goto(`/take-exam/${exam.id}`);
  const body = await (await detail).json();
  expect(body.data.questionsList[0].answerResList[0]).not.toHaveProperty('correct');
  await page.getByRole('radio', { name: 'Option 1-1' }).check();
  await page.locator('.ant-pagination-item-2').click();
  // Ant Design commits controlled checkbox state asynchronously after the click.
  await page.getByRole('checkbox', { name: 'Option 2-1' }).click();
  await expect(page.getByRole('checkbox', { name: 'Option 2-1' })).toBeChecked();
  await page.getByRole('checkbox', { name: 'Option 2-2' }).click();
  await expect(page.getByRole('checkbox', { name: 'Option 2-2' })).toBeChecked();
  await page.getByRole('button', { name: 'Nộp bài', exact: true }).click();
  const submitted = page.waitForResponse(r => r.url() === `${base}/${exam.id}/submit`);
  await page.getByRole('button', { name: 'OK', exact: true }).click();
  const response = await submitted;
  expect(response.status()).toBe(201);expect((await response.json()).data.score).toBe(10);
  expect(response.request().postDataJSON().requestId).toMatch(/^[a-f0-9-]{36}$/);
  await expect(page.getByText('Điểm của bạn: 10.0/10')).toBeVisible();
  await page.getByRole('button', { name: 'Quay lại danh sách', exact: true }).click();
  await expect(page.getByText(exam.name, { exact: true })).toBeVisible();
  await page.goto(`/take-exam/${exam.id}?review=true`);
  await expect(page.getByText('Điểm: 10.0/10', { exact: true })).toBeVisible();
  await expect(page.getByRole('radio', { name: /Option 1-1/ })).toBeChecked();
  await expect(page.getByText('(Đáp án đúng)', { exact: true })).toBeVisible();
  await page.locator('.ant-pagination-item-2').click();
  await expect(page.getByRole('checkbox', { name: /Option 2-1/ })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: /Option 2-2/ })).toBeChecked();
  await page.getByRole('button', { name: 'Quay lại danh sách', exact: true }).click();
  const row = page.getByRole('row').filter({ hasText: exam.name });
  await row.getByRole('button', { name: 'Làm lại', exact: true }).click();
  await expect(page.getByRole('radio', { name: 'Option 1-1', exact: true })).not.toBeChecked();
  await page.getByRole('button', { name: 'Nộp bài', exact: true }).click();
  await page.getByRole('button', { name: 'OK', exact: true }).click();
  await expect(page.getByText('Điểm của bạn: 0.0/10')).toBeVisible();
  await page.getByRole('button', { name: 'Quay lại danh sách', exact: true }).click();
  await row.getByRole('button', { name: 'Xem kết quả', exact: true }).click();
  await expect(page.getByText('Điểm: 0.0/10', { exact: true })).toBeVisible();
  await expect(page.getByRole('radio', { name: /Option 1-1/ })).not.toBeChecked();
});

test('EXAM-UI-02 foreign exam URL shows no question or answer', async ({ page }) => {
  const exam = await examFixture('browser-foreign','B');
  await login(page, 'student');
  const denied = page.waitForResponse(r => r.url().split('?')[0] === `${base}/${exam.id}`);
  await page.goto(`/take-exam/${exam.id}`);
  expect((await denied).status()).toBe(403);
  await expect(page.getByRole('alert').filter({ hasText: 'Lỗi tải bài kiểm tra' })).toBeVisible();
  await expect(page.getByRole('radio')).toHaveCount(0);
});

test('EXAM-UI-03 teacher saves practice decisions and reloads persisted grading', async ({ page }) => {
  const exam = await examFixture('browser-grade','A',true);
  const attemptId = await practiceAttempt(exam,fixture.users.student.id);
  await login(page, 'teacher');
  await page.goto(`/grading/${exam.id}/${fixture.users.student.id}`);
  await page.getByRole('checkbox', { name: 'Đúng', exact: true }).check();
  const saved = page.waitForResponse(r => r.url() === `${base}/mark-practice`);
  await page.getByRole('button', { name: 'Lưu kết quả', exact: true }).click();
  const response = await saved;expect(response.status()).toBe(200);
  expect(response.request().postDataJSON().attemptId).toBe(attemptId);
  await expect(page).toHaveURL(/\/grading$/);
  await page.goto(`/grading/${exam.id}/${fixture.users.student.id}`);
  await expect(page.getByRole('checkbox', { name: 'Đúng', exact: true })).toBeChecked();
  const connection = await db();try { const [[row]] = await connection.query('SELECT score FROM exam_attempt WHERE attempt_id=?',[attemptId]);expect(row.score).toBe(10); } finally { await connection.end(); }
});
