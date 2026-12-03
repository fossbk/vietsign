import { expect, fixture, apiToken } from './support';
import type { APIRequestContext } from '@playwright/test';

export const authURL = `${fixture.apiURL}/auth`;
export const usersURL = `${fixture.apiURL}/users`;
export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
export async function db() {
  return require('../../../backend/node_modules/mysql2/promise').createConnection({
    host:'127.0.0.1',port:fixture.ports.db,user:'root',password:fixture.dbPassword,database:fixture.database,
  });
}
export async function account(request: APIRequestContext, key: string) {
  const item = {name:`E2E ${key}`,email:`${key}.${fixture.runId}@example.invalid`,password:`E2e!${fixture.runId}`,code:'STUDENT',organization_id:fixture.organizations.A};
  const response = await request.post(usersURL,{headers:bearer(await apiToken(request,'admin')),data:item});
  expect(response.status()).toBe(201);
  const user = {...item,id:(await response.json()).userId};
  fixture.users[key] = user;
  return user;
}
export async function signIn(request: APIRequestContext, user: any) {
  const response = await request.post(`${authURL}/login`,{data:{email:user.email,password:user.password}});
  expect(response.status()).toBe(200);
  return (await response.json()).accessToken as string;
}
export async function mail(request: APIRequestContext, email: string) {
  let found: any;
  await expect.poll(async () => {
    const response = await request.get(`${fixture.mailURL}/api/v1/messages?limit=200`);
    expect(response.status()).toBe(200);
    found = (await response.json()).messages.find((m:any)=>m.To.some((to:any)=>to.Address===email));
    return !!found;
  }).toBe(true);
  return (await request.get(`${fixture.mailURL}/api/v1/message/${found.ID}`)).json();
}
export async function resetLink(request: APIRequestContext, email: string) {
  const message = await mail(request,email);
  const link = message.Text.match(/https?:\/\/[^\s]+\/reset-password\?token=[a-f0-9]{64}/)?.[0];
  expect(link).toBeTruthy();
  return new URL(link);
}
