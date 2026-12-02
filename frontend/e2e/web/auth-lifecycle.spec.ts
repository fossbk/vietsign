import { test,expect,fixture,login } from './support';
import { account,signIn,bearer,authURL,usersURL,resetLink } from './auth-lifecycle.support';

test('LIFE-UI-01 @ui forgot-password email leads to reset and a real login; reused link is rejected',async({page,request})=>{
  const user=await account(request,'life-ui-recovery');const oldToken=await signIn(request,user);
  await page.goto('/forgot-password');await page.getByLabel('Email').fill(user.email);
  const sent=page.waitForResponse(r=>r.url()===`${authURL}/forgot-password`);
  await page.getByRole('button',{name:/Gửi/}).click();expect((await sent).status()).toBe(200);
  await expect(page.getByRole('heading',{name:'Kiểm tra email'})).toBeVisible();
  const link=await resetLink(request,user.email);await page.goto(link.href);
  await page.getByLabel('Mật khẩu mới',{exact:true}).fill('Browser!123456');
  await page.getByLabel('Xác nhận mật khẩu',{exact:true}).fill('Mismatch!123456');
  await page.getByRole('button',{name:'Đặt lại mật khẩu',exact:true}).click();
  await expect(page.getByText('Mật khẩu xác nhận không khớp!',{exact:true})).toBeVisible();
  await page.getByLabel('Xác nhận mật khẩu',{exact:true}).fill('Browser!123456');
  const reset=page.waitForResponse(r=>r.url()===`${authURL}/reset-password`);
  await page.getByRole('button',{name:'Đặt lại mật khẩu',exact:true}).click();expect((await reset).status()).toBe(200);
  await expect(page.getByRole('heading',{name:'Thành công!'})).toBeVisible();
  expect((await request.get(`${usersURL}/profile`,{headers:bearer(oldToken)})).status()).toBe(401);
  expect((await request.post(`${authURL}/login`,{data:user})).status()).toBe(401);
  await page.goto(link.href);
  await page.getByLabel('Mật khẩu mới',{exact:true}).fill('Retry!123456');await page.getByLabel('Xác nhận mật khẩu',{exact:true}).fill('Retry!123456');
  await page.getByRole('button',{name:'Đặt lại mật khẩu',exact:true}).click();
  await expect(page.getByRole('alert').filter({hasText:'Link đặt lại mật khẩu không hợp lệ'})).toBeVisible();
  fixture.users['life-ui-recovery'].password='Browser!123456';await login(page,'life-ui-recovery');await page.reload();await expect(page).toHaveURL(/\/home$/);
});

test('LIFE-UI-02 @ui self password change clears browser session and supports new login',async({page,request})=>{
  const user=await account(request,'life-ui-change');await login(page,'life-ui-change');
  await page.goto('/settings/account');await page.getByRole('button',{name:'Đổi mật khẩu',exact:true}).click();
  const form=page.locator('form').filter({has:page.locator('input[type="password"]')});
  await form.locator('input').nth(0).fill(user.password);await form.locator('input').nth(1).fill('Settings!123456');await form.locator('input').nth(2).fill('Settings!123456');
  await form.getByRole('button',{name:'Lưu thay đổi',exact:true}).click();await expect(page).toHaveURL(/\/login$/);
  expect(await page.evaluate(()=>localStorage.getItem('access_token'))).toBeNull();expect(await page.evaluate(()=>localStorage.getItem('user'))).toBeNull();
  expect((await request.post(`${authURL}/login`,{data:user})).status()).toBe(401);
  fixture.users['life-ui-change'].password='Settings!123456';await login(page,'life-ui-change');
});

test('LIFE-UI-03 @ui wrong current password is shown inside the modal and keeps the draft',async({page,request})=>{
  await account(request,'life-ui-wrong');await login(page,'life-ui-wrong');
  await page.goto('/settings/account');await page.getByRole('button',{name:'Đổi mật khẩu',exact:true}).click();
  const form=page.locator('form').filter({has:page.locator('input[type="password"]')});
  await form.locator('input').nth(0).fill('Wrong!123456');await form.locator('input').nth(1).fill('Draft!123456');await form.locator('input').nth(2).fill('Draft!123456');
  const rejected=page.waitForResponse(r=>r.url()===`${usersURL}/change-password`);
  await form.getByRole('button',{name:'Lưu thay đổi',exact:true}).click();expect((await rejected).status()).toBe(400);
  await expect(form.getByText('Mật khẩu hiện tại không đúng',{exact:true})).toBeVisible();
  await expect(form.locator('input').nth(1)).toHaveValue('Draft!123456');
});

test('LIFE-UI-04 @ui inactive account cannot enter the application',async({page})=>{
  await page.goto('/login');await page.getByLabel('Tài khoản / Email').fill(fixture.users.inactive.email);await page.getByLabel('Mật khẩu',{exact:true}).fill(fixture.users.inactive.password);
  const denied=page.waitForResponse(r=>r.url()===`${authURL}/login`);
  await page.locator('#login_form').getByRole('button',{name:'Đăng nhập',exact:true}).click();expect((await denied).status()).toBe(401);
  await expect(page.getByText('Invalid email or password',{exact:true})).toBeVisible();await expect(page).toHaveURL(/\/login$/);
  expect(await page.evaluate(()=>localStorage.getItem('access_token'))).toBeNull();
});

test('LIFE-UI-05 @ui missing recovery token shows a new-link action instead of a reset form',async({page})=>{
  await page.goto('/reset-password');await expect(page.getByRole('heading',{name:'Link không hợp lệ'})).toBeVisible();
  await expect(page.locator('#reset_password_form')).toHaveCount(0);
  await page.getByRole('link',{name:'Yêu cầu đặt lại mật khẩu'}).click();await expect(page).toHaveURL(/\/forgot-password$/);
});
