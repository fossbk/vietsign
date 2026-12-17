// HTTP + real editor validation/permissions, with in-memory read-only DB stubs.
// Never load src/index.js, a database driver, application .env or storage startup.
const test = require('node:test'), assert = require('node:assert/strict');
const http = require('node:http'), { gzipSync } = require('node:zlib');
const express = require('express'), jwt = require('jsonwebtoken');
const { CONFIG_JSON_MAX_LENGTH, EDITOR_JSON_MAX_BYTES } = require('../src/features/curriculum/editorLimits');
const { createJsonBodyMiddleware } = require('../src/middleware/jsonBody.middleware');
const c = require('../src/features/curriculum/services/curriculumContent.service');
const validation = require('../src/features/curriculum/services/curriculumEditorialValidation.service');

function config(length, character = 'ế') {
    const value = { runtime_version: 2, game_type: 'FlipCardViewer', title: 'Nháp', instruction: 'Giữ nháp',
        sourcePackage: { phase: 'G3A', activity_code: 'L1.BT.01.T01' }, source_refs: [{cell:'F1'}],
        blocked_by_decisions: ['D07', 'D08'], asset_ids: [], rounds: [{id:'r',title:'Vòng'}],
        tasks: [{id:'r:item',roundId:'r',kind:'view',prompt:{type:'text',content:''}}],
        policy: {status:'requires_D05',completion:'viewed_all',max_retries:null,pass_score:null,star_thresholds:null} };
    const count = length - JSON.stringify(value).length;
    value.tasks[0].prompt.content = character.repeat(Math.floor(count / character.length)) + 'a'.repeat(count % character.length);
    assert.equal(JSON.stringify(value).length, length);
    return value;
}

test('F6 preserves serialized configuration limits for ASCII, Vietnamese and supplementary Unicode', async () => {
    for (const character of ['a', 'ế', '😀']) {
        for (const length of [CONFIG_JSON_MAX_LENGTH - 1, CONFIG_JSON_MAX_LENGTH]) {
            const base = config(length, character);
            const result = await validation.inspect(base, {config:base}, {items:[],assets:[]});
            assert.equal(result.validation.validDraft, true);
            assert.equal(result.candidate.publication_status, 'draft');
            assert.equal(result.candidate.policy.ai_enabled, false);
            assert.deepEqual(result.validation.openDecisions, ['D07','D08']);
        }
        const base = config(CONFIG_JSON_MAX_LENGTH + 1, character);
        await assert.rejects(validation.inspect(base, {config:base}, {items:[],assets:[]}), error => error.status === 413);
    }
});

test('F6 HTTP parser, authentication, editor permissions and validation share production wiring', async t => {
    const secret = 'f6-synthetic-http-only', previousSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = secret;
    t.after(() => {if(previousSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET=previousSecret;});
    const base = config(CONFIG_JSON_MAX_LENGTH), baseHash = c.hash(base), calls = [];
    const roles = {1:'ADMIN',2:'TEACHER',3:'STUDENT'};
    const db = {
        async execute(sql, params) {
            calls.push(sql);
            if(sql.startsWith('SELECT code FROM user')) return [[{code:roles[params[0]]}]];
            if(sql.startsWith('SELECT a.*,l.lesson_code')) return [[{activity_id:1,is_active:1,lesson_active:1}]];
            if(sql.startsWith('SELECT * FROM curriculum_activity_version')) return [[{version_id:1,content_hash:baseHash,config:structuredClone(base)}]];
            throw Error('Unexpected DB operation: '+sql);
        },
        async query(sql) {
            calls.push(sql);
            if(sql.startsWith('SELECT * FROM curriculum_content_item') || sql.startsWith('SELECT * FROM curriculum_asset')) return [[]];
            if(sql.startsWith('SELECT COUNT(*) n FROM information_schema.TABLES')) return [[{n:0}]];
            throw Error('Unexpected DB operation: '+sql);
        },
    };
    const stubs = [
        ['../src/db', db],
        ['../src/services/tokenRevocation.service', {isTokenRevoked:async token=>jwt.decode(token).revoked===true}],
        ['../src/services/accountSecurity.service', {sessionIsCurrent:async payload=>payload.user_id!==4}],
        ['../src/utils/minio', {minioClient:{},bucketName:'fixture',practiceBucketName:'fixture-private'}],
    ];
    for(const [name,exports] of stubs) {const id=require.resolve(name),old=require.cache[id];require.cache[id]={id,filename:id,loaded:true,exports};t.after(()=>{if(old)require.cache[id]=old;else delete require.cache[id];});}
    const {authRequired} = require('../src/middleware/auth.middleware');
    const app=express();
    app.use(createJsonBodyMiddleware(authRequired));
    app.use(express.urlencoded({extended:true}));
    app.use('/curriculum',require('../src/features/curriculum/routes/curriculum.routes'));
    for(const route of ['/ordinary','/curriculum/editor/unrelated','/curriculum/editor/activities/1/review/extra']) app.post(route,(req,res)=>res.json({ok:true}));
    app.use((error,req,res,next)=>res.status(error.status||500).json({message:error.message}));
    const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
    t.after(()=>new Promise(resolve=>server.close(resolve)));
    const token=(id,extra={})=>jwt.sign({user_id:id,code:'ADMIN',...extra},secret,{expiresIn:'5m'});
    function request(route,body,{id=1,auth=token(id),headers={},method='POST',chunked=false}={}) {
        const bytes=Buffer.isBuffer(body)?body:Buffer.from(body);
        return new Promise((resolve,reject)=>{
            const req=http.request({host:'127.0.0.1',port:server.address().port,path:route,method,headers:{'Content-Type':'application/json',...(auth?{Authorization:'Bearer '+auth}:{}),...(chunked?{}:{'Content-Length':bytes.length}),...headers}},res=>{
                const chunks=[];res.on('data',x=>chunks.push(x));res.on('end',()=>resolve({status:res.statusCode,body:JSON.parse(Buffer.concat(chunks).toString())}));
            });req.on('error',reject);
            if(chunked){req.write(bytes.subarray(0,100));req.end(bytes.subarray(100));}else req.end(bytes);
        });
    }
    const review='/curriculum/editor/activities/1/review',save='/curriculum/editor/activities/1/versions';
    const envelope={requestId:'f6-http',reason:'Kiểm tra nội dung',baseVersionId:1,baseHash,config:base,bindings:{}};
    const raw=JSON.stringify(envelope);
    assert.ok(Buffer.byteLength(raw)>100*1024);assert.ok(Buffer.byteLength(raw)<EDITOR_JSON_MAX_BYTES);
    await t.test('admin and teacher can review a maximum-size Vietnamese draft',async()=>{
        for(const id of [1,2]) {const result=await request(review,raw,{id});assert.equal(result.status,200);assert.equal(result.body.data.validation.validDraft,true);assert.ok(result.body.data.reviewToken);assert.equal(result.body.data.validation.canPublish,false);}
    });
    await t.test('save accepts the same large body and retains the existing permission/M4 guards',async()=>{
        const r=await request(review,raw);const payload=JSON.stringify({...envelope,reviewHash:r.body.data.reviewHash,reviewToken:r.body.data.reviewToken});
        assert.equal((await request(save,payload,{id:2})).status,403);
        assert.equal((await request(save,payload,{id:3})).status,403);
        const result=await request(save,payload);assert.equal(result.status,503);assert.match(result.body.message,/M4/);
    });
    await t.test('students cannot review even with a forged admin claim',async()=>assert.equal((await request(review,raw,{id:3})).status,403));
    await t.test('existing config boundary still rejects limit + 1 after HTTP parsing',async()=>{
        const result=await request(review,JSON.stringify({...envelope,config:config(CONFIG_JSON_MAX_LENGTH+1)}));
        assert.equal(result.status,413);assert.match(result.body.message,/Cấu hình vượt giới hạn/);
    });
    const padded=size=>raw+' '.repeat(size-Buffer.byteLength(raw));
    await t.test('both write endpoints accept exact byte limit and reject one extra byte with JSON',async()=>{
        for(const route of [review,save]) {
            assert.equal((await request(route,padded(EDITOR_JSON_MAX_BYTES))).status,route===review?200:503);
            const before=calls.length,result=await request(route,padded(EDITOR_JSON_MAX_BYTES+1));
            assert.equal(result.status,413);assert.equal(result.body.code,'EDITOR_REQUEST_TOO_LARGE');assert.equal(result.body.limitBytes,EDITOR_JSON_MAX_BYTES);assert.equal(calls.length,before);
        }
    });
    await t.test('chunked and compressed requests obey the decoded byte limit',async()=>{
        for(const chunked of [false,true]) {
            const result=await request(review,gzipSync(padded(EDITOR_JSON_MAX_BYTES+1)),{chunked,headers:{'Content-Encoding':'gzip'}});
            assert.equal(result.status,413);assert.equal(result.body.code,'EDITOR_REQUEST_TOO_LARGE');
        }
        assert.equal((await request(review,raw,{chunked:true})).status,200);
    });
    await t.test('missing, invalid, inactive, revoked and expired credentials fail before large-body parsing',async()=>{
        for(const auth of ['', 'invalid', token(4), token(1,{revoked:true}),jwt.sign({user_id:1,exp:1},secret)]) {
            const before=calls.length;assert.equal((await request(review,padded(EDITOR_JSON_MAX_BYTES+1),{auth})).status,401);assert.equal(calls.length,before);
        }
    });
    await t.test('malformed editor JSON gives a readable 400 without echoing payload',async()=>{
        const result=await request(review,'{"private-data":');assert.equal(result.status,400);assert.match(result.body.message,/JSON/);assert.ok(!JSON.stringify(result.body).includes('private-data'));
    });
    await t.test('unrelated paths retain default JSON size limit',async()=>{
        for(const route of ['/ordinary','/curriculum/editor/unrelated','/curriculum/editor/activities/1/review/extra']) assert.equal((await request(route,JSON.stringify({text:'a'.repeat(110000)}))).status,413);
        assert.equal((await request('/ordinary','{"small":true}')).status,200);
    });
    assert.ok(calls.every(sql=>sql.startsWith('SELECT ')), 'No writes, transactions or real DB connections are allowed');
});
