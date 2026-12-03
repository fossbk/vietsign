import { test,expect,fixture,apiToken } from './support';
import { account,signIn,bearer,db,authURL,usersURL,resetLink } from './auth-lifecycle.support';

async function recovery(request:any,user:any) {
  expect((await request.post(`${authURL}/forgot-password`,{data:{email:user.email}})).status()).toBe(200);
  return (await resetLink(request,user.email)).searchParams.get('token');
}
const useLink = (request:any,token:any,password='Recovered!123456') => request.post(`${authURL}/reset-password`,{data:{token,password}});

test('LIFE-01 @api inactive status blocks login and an existing session',async({request})=>{
  const user=await account(request,'life-inactive'); const headers=bearer(await signIn(request,user));
  const connection=await db();
  try {
    await connection.query("UPDATE user SET status='inactive' WHERE user_id=?",[user.id]);
    expect((await request.get(`${usersURL}/profile`,{headers})).status()).toBe(401);
    expect((await request.post(`${authURL}/login`,{data:user})).status()).toBe(401);
    expect((await request.put(`${usersURL}/profile`,{headers,data:{status:'active'}})).status()).toBe(401);
  } finally {await connection.end();}
});

test('LIFE-02 @api separate logins have independent tokens; logout revokes only one',async({request})=>{
  const user=await account(request,'life-sessions');
  const tokens=await Promise.all([signIn(request,user),signIn(request,user)]);
  expect(new Set(tokens).size).toBe(2);
  expect((await request.post(`${authURL}/logout`,{headers:bearer(tokens[0])})).status()).toBe(200);
  expect((await request.get(`${usersURL}/profile`,{headers:bearer(tokens[0])})).status()).toBe(401);
  expect((await request.get(`${usersURL}/profile`,{headers:bearer(tokens[1])})).status()).toBe(200);
});

test('LIFE-03 @api password change hashes new password and revokes all old sessions',async({request})=>{
  const user=await account(request,'life-change');
  const tokens=await Promise.all([signIn(request,user),signIn(request,user)]);
  const password='Changed!123456';
  expect((await request.put(`${usersURL}/change-password`,{headers:bearer(tokens[0]),data:{currentPassword:user.password,newPassword:password}})).status()).toBe(200);
  for(const token of tokens) expect((await request.get(`${usersURL}/profile`,{headers:bearer(token)})).status()).toBe(401);
  expect((await request.post(`${authURL}/login`,{data:user})).status()).toBe(401);
  const fresh=await signIn(request,{...user,password});
  expect((await request.get(`${usersURL}/profile`,{headers:bearer(fresh)})).status()).toBe(200);
  const connection=await db();
  try {const [[row]]=await connection.query('SELECT password FROM user WHERE user_id=?',[user.id]);expect(row.password).toMatch(/^\$2[aby]\$/);}
  finally {await connection.end();}
});

test('LIFE-04 @api wrong current password and invalid new passwords leave credentials intact',async({request})=>{
  const user=await account(request,'life-invalid'); const headers=bearer(await signIn(request,user));
  expect((await request.put(`${usersURL}/change-password`,{headers,data:{currentPassword:'wrong',newPassword:'Valid!123456'}})).status()).toBe(400);
  for(const newPassword of [123456789,['Password123'],{},null,'short','x'.repeat(73),'界'.repeat(25),user.password]) {
    expect((await request.put(`${usersURL}/change-password`,{headers,data:{currentPassword:user.password,newPassword}})).status()).toBe(400);
  }
  await signIn(request,user);
});

test('LIFE-05 @api concurrent password changes cannot both accept the old password',async({request})=>{
  const user=await account(request,'life-change-race'); const headers=bearer(await signIn(request,user));
  const passwords=['First!123456','Second!123456'];
  const responses=await Promise.all(passwords.map(newPassword=>request.put(`${usersURL}/change-password`,{headers,data:{currentPassword:user.password,newPassword}})));
  expect(responses.filter(r=>r.status()===200)).toHaveLength(1);
  expect(responses.every(r=>[200,400,401].includes(r.status()))).toBe(true);
  await signIn(request,{...user,password:passwords[responses.findIndex(r=>r.status()===200)]});
});

test('LIFE-06 @api admin reset revokes the target previous session',async({request})=>{
  const user=await account(request,'life-admin-reset');const token=await signIn(request,user);
  expect((await request.put(`${usersURL}/${user.id}/reset-password`,{headers:bearer(await apiToken(request,'schoolAdmin')),data:{newPassword:'Admin!123456'}})).status()).toBe(200);
  expect((await request.get(`${usersURL}/profile`,{headers:bearer(token)})).status()).toBe(401);
  await signIn(request,{...user,password:'Admin!123456'});
});

test('LIFE-07 @api forgot-password has identical responses for known, unknown and disabled accounts',async({request})=>{
  const user=await account(request,'life-generic');const bodies: unknown[]=[];
  for(const email of [user.email,`unknown.${fixture.runId}@example.invalid`,fixture.users.inactive.email,fixture.users.deleted.email]) {
    const response=await request.post(`${authURL}/forgot-password`,{data:{email}});expect(response.status()).toBe(200);bodies.push(await response.json());
  }
  expect(bodies.every(body=>JSON.stringify(body)===JSON.stringify(bodies[0]))).toBe(true);
});

test('LIFE-08 @api forgot-password sends a trusted-origin link and stores only a token hash',async({request})=>{
  const user=await account(request,'life-mail');
  const response=await request.post(`${authURL}/forgot-password`,{headers:{Host:'attacker.invalid',Origin:'https://attacker.invalid'},data:{email:user.email}});
  expect(response.status()).toBe(200);
  const link=await resetLink(request,user.email);expect(link.origin).toBe(fixture.baseURL);
  const token=link.searchParams.get('token');const connection=await db();
  try {const [[row]]=await connection.query('SELECT token FROM password_reset_tokens WHERE user_id=? AND used=0',[user.id]);expect(row.token).toBe(require('crypto').createHash('sha256').update(token).digest('hex'));expect(row.token).not.toBe(token);}
  finally{await connection.end();}
  expect(JSON.stringify(await response.json())).not.toContain(token);
});

test('LIFE-09 @api recovery changes password, revokes sessions and consumes the link once',async({request})=>{
  const user=await account(request,'life-reset');const oldSession=await signIn(request,user);const token=await recovery(request,user);
  expect((await useLink(request,token)).status()).toBe(200);
  expect((await useLink(request,token,'Other!123456')).status()).toBe(400);
  expect((await request.get(`${usersURL}/profile`,{headers:bearer(oldSession)})).status()).toBe(401);
  expect((await request.post(`${authURL}/login`,{data:user})).status()).toBe(401);
  await signIn(request,{...user,password:'Recovered!123456'});
});

test('LIFE-10 @api expired recovery link cannot change the password',async({request})=>{
  const user=await account(request,'life-expired');const token=await recovery(request,user);const connection=await db();
  try {await connection.query('UPDATE password_reset_tokens SET expires_at=DATE_SUB(NOW(),INTERVAL 1 SECOND) WHERE user_id=?',[user.id]);}
  finally {await connection.end();}
  expect((await useLink(request,token)).status()).toBe(400);await signIn(request,user);
});

test('LIFE-11 @api concurrent recovery attempts consume the token only once',async({request})=>{
  const user=await account(request,'life-reset-race');const token=await recovery(request,user);const passwords=['RaceOne!123456','RaceTwo!123456'];
  const results=await Promise.all(passwords.map(password=>useLink(request,token,password)));
  expect(results.map(r=>r.status()).sort()).toEqual([200,400]);
  await signIn(request,{...user,password:passwords[results.findIndex(r=>r.status()===200)]});
});

test('LIFE-12 @api resending a recovery email supersedes the previous link',async({request})=>{
  const user=await account(request,'life-resend');const first=await recovery(request,user);
  expect((await request.post(`${authURL}/forgot-password`,{data:{email:user.email}})).status()).toBe(200);
  let second:string|null=null;
  await expect.poll(async()=>{second=(await resetLink(request,user.email)).searchParams.get('token');return second!==first;}).toBe(true);
  expect((await useLink(request,first)).status()).toBe(400);
  expect((await useLink(request,second)).status()).toBe(200);
});

for(const mode of ['self','admin']) {
  test(`LIFE-13 @api ${mode} password change invalidates outstanding recovery links`,async({request})=>{
    const user=await account(request,`life-link-${mode}`);const token=await recovery(request,user);
    const response=mode==='self'
      ?await request.put(`${usersURL}/change-password`,{headers:bearer(await signIn(request,user)),data:{currentPassword:user.password,newPassword:'Changed!123456'}})
      :await request.put(`${usersURL}/${user.id}/reset-password`,{headers:bearer(await apiToken(request,'schoolAdmin')),data:{newPassword:'Changed!123456'}});
    expect(response.status()).toBe(200);expect((await useLink(request,token)).status()).toBe(400);
    await signIn(request,{...user,password:'Changed!123456'});
  });
}

test('LIFE-14 @api a link sent to an old email cannot reset after profile email changes',async({request})=>{
  const user=await account(request,'life-email-change');const token=await recovery(request,user);
  const email=`new.${user.email}`;
  expect((await request.put(`${usersURL}/profile`,{headers:bearer(await signIn(request,user)),data:{email}})).status()).toBe(200);
  expect((await useLink(request,token)).status()).toBe(400);await signIn(request,{...user,email});
});

test('LIFE-15 @api invalid reset input does not consume a valid recovery link',async({request})=>{
  const user=await account(request,'life-reset-input');const token=await recovery(request,user);
  for(const invalid of [null,{},'wrong','a'.repeat(64)]) expect((await useLink(request,invalid)).status()).toBe(400);
  for(const password of [123456789,null,'short','界'.repeat(25)]) expect((await useLink(request,token,password as any)).status()).toBe(400);
  expect((await useLink(request,token)).status()).toBe(200);
  for(const email of [null,123,{},'not-email']) expect((await request.post(`${authURL}/forgot-password`,{data:{email}})).status()).toBe(400);
});

test('LIFE-16 @api recovery rate limits unknown emails too and ignores spoofed forwarding headers',async({request})=>{
  const email=`limited.${fixture.runId}@example.invalid`;
  for(let i=0;i<5;i++) expect((await request.post(`${authURL}/forgot-password`,{data:{email},headers:{'X-Forwarded-For':`192.0.2.${i+1}`}})).status()).toBe(200);
  expect((await request.post(`${authURL}/forgot-password`,{data:{email},headers:{'X-Forwarded-For':'192.0.2.99'}})).status()).toBe(429);
});

test('LIFE-17 @api SMTP failure rolls back new token and preserves the previous valid link',async({request})=>{
  const user=await account(request,'life-mail-fail');const token=await recovery(request,user);
  const fs=require('fs'),path=require('path');const {execFileSync}=require('child_process');
  const name=`vietsign-web-e2e-mail-${fixture.runId}`;
  const docker=(args:string[])=>execFileSync('docker',args,{encoding:'utf8',windowsHide:true});
  const info=JSON.parse(docker(['inspect',name]))[0];
  expect(info.Config.Labels['vietsign.e2e.run']).toBe(fixture.runId);
  expect(info.Config.Labels['vietsign.e2e.owner']).toBe('vietsign-web-e2e');
  const log=path.resolve(__dirname,`../../../.local-backups/web-e2e/${fixture.runId}/backend.log`);
  const offset=fs.readFileSync(log,'utf8').length;
  try {
    docker(['stop','--time','1',name]);
    const response=await request.post(`${authURL}/forgot-password`,{data:{email:user.email}});expect(response.status()).toBe(200);
    await expect.poll(()=>fs.readFileSync(log,'utf8').slice(offset).includes('PASSWORD_RESET_DELIVERY_FAILED')).toBe(true);
    await signIn(request,user);
  } finally {docker(['start',name]);await expect.poll(async()=>(await request.get(`${fixture.mailURL}/api/v1/messages`)).status()).toBe(200);}
  expect((await useLink(request,token)).status()).toBe(200);
});

test('LIFE-18 @api legacy access tokens work until password rotation but purpose-specific tickets never authenticate',async({request})=>{
  const user=await account(request,'life-legacy');const jwt=require('../../../backend/node_modules/jsonwebtoken');
  const token=jwt.sign({user_id:user.id,email:user.email},fixture.jwtSecret,{expiresIn:'1h'});
  expect((await request.get(`${usersURL}/profile`,{headers:bearer(token)})).status()).toBe(200);
  const ticket=jwt.sign({user_id:user.id,purpose:'curriculum-video'},fixture.jwtSecret,{expiresIn:'1h'});
  expect((await request.get(`${usersURL}/profile`,{headers:bearer(ticket)})).status()).toBe(401);
  expect((await request.put(`${usersURL}/change-password`,{headers:bearer(token),data:{currentPassword:user.password,newPassword:'Rotated!123456'}})).status()).toBe(200);
  expect((await request.get(`${usersURL}/profile`,{headers:bearer(token)})).status()).toBe(401);
});

test('LIFE-19 @api malformed login inputs return validation errors',async({request})=>{
  for(const data of [{},{email:{},password:'password'},{email:'x@example.invalid',password:12345678}]) expect((await request.post(`${authURL}/login`,{data})).status()).toBe(400);
});

test('LIFE-20 @api password change ignores a forged target user ID',async({request})=>{
  const user=await account(request,'life-spoof');const other=await account(request,'life-spoof-other');
  expect((await request.put(`${usersURL}/change-password`,{headers:bearer(await signIn(request,user)),data:{currentPassword:user.password,newPassword:'Own!123456',userId:other.id,user_id:other.id}})).status()).toBe(200);
  await signIn(request,other);await signIn(request,{...user,password:'Own!123456'});
});

for(const state of ['inactive','deleted']) {
  test(`LIFE-21 @api recovery link cannot reactivate a now ${state} account`,async({request})=>{
    const user=await account(request,`life-reset-${state}`);const token=await recovery(request,user);const connection=await db();
    try {await connection.query(state==='inactive'?"UPDATE user SET status='inactive' WHERE user_id=?":'UPDATE user SET is_deleted=1 WHERE user_id=?',[user.id]);}
    finally{await connection.end();}
    expect((await useLink(request,token)).status()).toBe(400);
    expect((await request.post(`${authURL}/login`,{data:user})).status()).toBe(401);
  });
}

test('LIFE-22 @api session migration is repeatable and does not restore revoked sessions',async({request})=>{
  const user=await account(request,'life-schema');const token=await signIn(request,user);
  expect((await request.put(`${usersURL}/change-password`,{headers:bearer(token),data:{currentPassword:user.password,newPassword:'Schema!123456'}})).status()).toBe(200);
  const connection=await db();
  try {const sql=require('fs').readFileSync(require('path').resolve(__dirname,'../../../database/migrations/20261202_add_auth_session_version.sql'),'utf8');await connection.query(sql);await connection.query(sql);}
  finally{await connection.end();}
  expect((await request.get(`${usersURL}/profile`,{headers:bearer(token)})).status()).toBe(401);
  await signIn(request,{...user,password:'Schema!123456'});
});
