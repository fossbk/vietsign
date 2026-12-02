import { test, expect, fixture, login, apiToken } from './support';
import type { APIRequestContext } from '@playwright/test';
const base = `${fixture.apiURL}/users`;
async function account(request: APIRequestContext, key: string, code = 'STUDENT') {
  const item = { name:`E2E ${key}`,email:`${key}.${fixture.runId}@example.invalid`,password:`E2e!${fixture.runId}`,code,organization_id:fixture.organizations.A };
  const headers = { Authorization:`Bearer ${await apiToken(request,'admin')}` };
  const response = await request.post(base, { headers,data:item });
  expect(response.status()).toBe(201);
  const id = (await response.json()).userId;
  fixture.users[key] = { ...item,id };
  return { ...item,id,headers };
}

test('ADMIN-UI-01 @ui authorized password reset supports new login and rejects old password', async ({ page,request }) => {
  const user = await account(request,'ui-reset');
  await login(page,'schoolAdmin');
  await page.goto(`/users-management/${user.id}`);
  await page.getByRole('button',{name:'Reset Password',exact:true}).click();
  const form = page.locator('form').filter({has:page.getByPlaceholder('Nhập mật khẩu mới')});
  const newPassword = 'New!Browser123';
  await form.getByPlaceholder('Nhập mật khẩu mới').fill(newPassword);
  const saved = page.waitForResponse(r=>r.url()===`${base}/${user.id}/reset-password` && r.request().method()==='PUT');
  const alert = page.waitForEvent('dialog').then(async dialog=>{ const message=dialog.message(); await dialog.accept(); return message; });
  await form.getByRole('button',{name:'Lưu',exact:true}).click();
  expect((await saved).status()).toBe(200);
  expect(await alert).toContain('thành công');
  await expect(form).toHaveCount(0);
  expect((await request.post(`${fixture.apiURL}/auth/login`,{data:{email:user.email,password:user.password}})).status()).toBe(401);
  fixture.users['ui-reset'].password = newPassword;
  await login(page,'ui-reset');
  await page.reload();
  await expect(page).toHaveURL(/\/home$/);
});

test('ADMIN-UI-02 @ui reset denied after account moves out of scope shows an error', async ({page,request}) => {
  const user = await account(request,'ui-reset-denied');
  await login(page,'schoolAdmin');
  await page.goto(`/users-management/${user.id}`);
  await page.getByRole('button',{name:'Reset Password',exact:true}).click();
  await page.getByPlaceholder('Nhập mật khẩu mới').fill('Denied!Password123');
  expect((await request.put(`${base}/${user.id}`,{headers:user.headers,data:{organization_id:fixture.organizations.B}})).status()).toBe(200);
  const rejected = page.waitForResponse(r=>r.url()===`${base}/${user.id}/reset-password` && r.request().method()==='PUT');
  await page.locator('form').filter({has:page.getByPlaceholder('Nhập mật khẩu mới')}).getByRole('button',{name:'Lưu',exact:true}).click();
  expect((await rejected).status()).toBe(403);
  await expect(page.getByRole('alert').filter({hasText:'Không thể đặt lại mật khẩu'})).toBeVisible();
  await expect(page.getByPlaceholder('Nhập mật khẩu mới')).toHaveValue('Denied!Password123');
  expect((await request.post(`${fixture.apiURL}/auth/login`,{data:{email:user.email,password:user.password}})).status()).toBe(200);
});

test('ADMIN-UI-03 @ui role demotion persists and old token loses teacher permission', async ({page,request}) => {
  const user = await account(request,'ui-role','TEACHER');
  const token = await apiToken(request,'ui-role');
  await login(page,'admin');
  await page.goto(`/users-management/${user.id}`);
  await page.getByRole('button',{name:'Chỉnh sửa',exact:true}).click();
  await page.locator('select').filter({has:page.locator('option[value="TEACHER"]')}).selectOption('STUDENT');
  const saved = page.waitForResponse(r=>r.url()===`${base}/${user.id}/change-role` && r.request().method()==='PUT');
  await page.getByRole('button',{name:'Lưu thay đổi',exact:true}).click();
  expect((await saved).status()).toBe(200);
  await expect(page.getByRole('button',{name:'Chỉnh sửa',exact:true})).toBeVisible();
  await page.reload();
  await expect(page.getByText('Học sinh',{exact:true}).first()).toBeVisible();
  const response = await request.post(`${fixture.apiURL}/teaching-management/topics`,{headers:{Authorization:`Bearer ${token}`},data:{name:'forbidden after demotion'}});
  expect([400,403]).toContain(response.status());
});

test('ADMIN-UI-04 @ui Excel import reports per-row outcome and persists only valid student', async ({page,request}) => {
  const XLSX = require('xlsx');
  const email = `excel.${fixture.runId}@example.invalid`;
  const rows = [{ name:'E2E Excel student',email,password:'Excel!123456',grade:2 },{name:'Duplicate student',email:fixture.users.student.email,password:'Excel!123456',grade:2}];
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book,XLSX.utils.json_to_sheet(rows),'Students');
  const buffer = XLSX.write(book,{bookType:'xlsx',type:'buffer'});
  await login(page,'teacher');
  await page.goto(`/classes-management/${fixture.classes.A}`);
  await page.getByRole('button',{name:'Import Excel',exact:true}).click();
  await page.locator('input[type="file"]').setInputFiles({name:'students.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer});
  await expect(page.getByText(/San sang import 2 hoc sinh/)).toBeVisible();
  const imported = page.waitForResponse(r=>r.url()===`${base}/students/bulk` && r.request().method()==='POST');
  await page.getByRole('button',{name:'Import',exact:true}).click();
  const response = await imported;
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({successCount:1,failureCount:1});
  await expect(page.getByText(/Import xong: 1 thành công,\s*1 loi/)).toBeVisible();
  await page.reload();
  await expect(page.getByText('E2E Excel student',{exact:true})).toBeVisible();
  const signed = await request.post(`${fixture.apiURL}/auth/login`,{data:{email,password:'Excel!123456'}});
  expect(signed.status()).toBe(200);
});
