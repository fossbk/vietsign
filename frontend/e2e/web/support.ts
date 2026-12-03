import { test as base, expect, Page, APIRequestContext } from '@playwright/test';
import fs from 'node:fs';

export const fixture = JSON.parse(fs.readFileSync(process.env.E2E_WEB_FIXTURE!, 'utf8'));
export const test = base.extend({
  page: async ({ page }, use, testInfo) => {
    const errors: string[] = [];
    const unexpectedRequests: string[] = [];
    const allowedOrigins = new Set([fixture.baseURL, fixture.apiURL, fixture.mailURL,
      `http://127.0.0.1:${fixture.ports.storage}`].filter(Boolean).map(url => new URL(url).origin));
    await page.route('**/*', route => {
      const request = route.request();
      const url = new URL(request.url());
      if (['xhr', 'fetch'].includes(request.resourceType()) && /^https?:$/.test(url.protocol) && !allowedOrigins.has(url.origin)) {
        unexpectedRequests.push(`${request.method()} ${url.origin}${url.pathname}`);
        return route.abort('blockedbyclient');
      }
      return route.continue();
    });
    const failedResponses: Array<{ method: string; path: string; status: number }> = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => {
      if (response.url().startsWith(fixture.apiURL) && response.status() >= 400) {
        failedResponses.push({ method: response.request().method(), path: new URL(response.url()).pathname, status: response.status() });
      }
    });
    // Runtime configuration only. All application API calls reach real Express/MySQL.
    await page.route('**/config.js', route => route.fulfill({ contentType: 'application/javascript', body:
      `window.ENV=${JSON.stringify({ NEXT_PUBLIC_API_ROOT: fixture.apiURL, NEXT_PUBLIC_API_ROOT_NODE: fixture.apiURL,
        NEXT_PUBLIC_SUPABASE_URL: 'https://your-project.supabase.co', NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY: 'your-anon-key' })};` }));
    await use(page);
    await testInfo.attach('browser-observations', { body: JSON.stringify({ pageErrors: errors, apiErrors: failedResponses, unexpectedRequests }, null, 2), contentType: 'application/json' });
    expect(errors, 'Unhandled browser errors').toEqual([]);
    expect(unexpectedRequests, 'API requests must stay inside the disposable environment').toEqual([]);
  },
});
export { expect };

export async function login(page: Page, key: string) {
  const user = fixture.users[key];
  await page.goto('/login');
  await page.getByLabel('Tài khoản / Email').fill(user.email);
  await page.getByLabel('Mật khẩu', { exact: true }).fill(user.password);
  const [profile] = await Promise.all([
    page.waitForResponse(r => r.url().startsWith(fixture.apiURL) && new URL(r.url()).pathname === '/users/profile', { timeout: 15000 }),
    page.locator('#login_form').getByRole('button', { name: 'Đăng nhập', exact: true }).click(),
  ]);
  expect(profile.status()).toBe(200);
  await expect(page).toHaveURL(/\/home$/);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('user') || 'null')?.email)).toBe(user.email);
  return user;
}

export async function apiToken(request: APIRequestContext, key: string) {
  const user = fixture.users[key];
  const response = await request.post(`${fixture.apiURL}/auth/login`, { data: { email: user.email, password: user.password } });
  expect(response.status()).toBe(200);
  return (await response.json()).accessToken as string;
}
