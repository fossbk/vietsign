const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const policy = require('./policy.cjs'), bundle = require('./image-bundle.cjs');
const {remote, publish} = require('./publish.cjs'), {download} = require('./download-artifact.cjs');
const sha = 'a'.repeat(40), imageId = 'sha256:' + 'b'.repeat(64), digest = 'sha256:' + 'c'.repeat(64);
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
function setEnv(t, key, value) {const previous=process.env[key];const set=v=>{if(v===undefined)delete process.env[key];else process.env[key]=v;};set(value);t.after(()=>set(previous));}
const temp = t => {const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vietsign-release-')); t.after(() => fs.rmSync(dir, {recursive:true, force:true})); return dir;};
const manifest = () => ({schema:1, sha, repository:'owner/repo', runId:'123', runAttempt:'2', images:Object.fromEntries(['backend','frontend'].map(kind => [kind, {file:`${kind}.tar`, localTag:policy.localImage(kind,sha), imageId, platform:'linux/amd64', sha256:hash(kind)}]))});
const info = () => ({Id:imageId, Os:'linux', Architecture:'amd64', Config:{User:'node', Labels:{'org.opencontainers.image.revision':sha}}});
function candidate() {
  return {repository:'owner/repo', expectedSha:sha, workflow:{id:8, path:'.github/workflows/ci-cd.yml'},
    run:{id:123, run_attempt:2, workflow_id:8, repository:{full_name:'owner/repo'}, head_repository:{full_name:'owner/repo'}, head_branch:'main', event:'push', head_sha:sha, status:'completed', conclusion:'success'},
    jobs:['verify','images'].map(name => ({name, run_id:123, head_sha:sha, status:'completed', conclusion:'success'})),
    artifacts:[{id:456, name:`release-images-${sha}-123-2`, expired:false, workflow_run:{id:123, head_sha:sha}, digest}]};
}
test('only successful own-repository main CI and current attempt artifact qualify', () => {
  assert.deepEqual(policy.candidate(candidate()), {artifactId:'456', artifactDigest:digest, runAttempt:'2'});
  const mutations = [x=>x.run.event='pull_request', x=>x.run.head_branch='other', x=>x.run.head_repository.full_name='fork/repo', x=>x.run.repository.full_name='other/repo', x=>x.run.head_sha='d'.repeat(40), x=>x.run.conclusion='failure', x=>x.workflow.id=9, x=>x.workflow.path='other.yml', x=>x.jobs.pop(), x=>x.jobs.push(x.jobs[0]), x=>x.jobs[0].conclusion='skipped', x=>x.jobs[0].status='in_progress', x=>x.jobs[0].run_id=122, x=>x.jobs[0].run_attempt=1, x=>x.artifacts[0].expired=true, x=>x.artifacts[0].workflow_run.id=122, x=>x.artifacts[0].digest='', x=>x.artifacts[0].name=`release-images-${sha}-123-1`];
  for (const mutate of mutations) {const x=candidate(); mutate(x); assert.throws(()=>policy.candidate(x));}
});
test('GitHub adapter queries the selected run attempt and publishes only verified outputs', async t => {
  setEnv(t,'CI_RUN_ID','123'); setEnv(t,'EXPECTED_SHA',sha);
  const data=candidate(), calls=[], outputs={};
  const jobs=()=>{}, artifacts=()=>{};
  const github={rest:{actions:{getWorkflow:async()=>({data:data.workflow}), getWorkflowRun:async()=>({data:data.run}), listJobsForWorkflowRunAttempt:jobs, listWorkflowRunArtifacts:artifacts}}, paginate:async(fn,params)=>{calls.push(params); return fn===jobs?data.jobs:data.artifacts;}};
  await require('./verify-ci-run.cjs')({github, context:{repo:{owner:'owner',repo:'repo'}}, core:{setOutput:(k,v)=>outputs[k]=v,info:()=>{}}});
  assert.equal(calls[0].attempt_number,2); assert.equal(calls[0].run_id,'123'); assert.equal(outputs.artifact_digest,digest);
});
test('manifest rejects wrong identity, traversal, missing image and malformed checksums', () => {
  const expected=manifest(); policy.manifest(manifest(),expected);
  for (const mutate of [x=>x.runAttempt='1', x=>x.repository='other/repo', x=>x.images.backend.file='../backend.tar', x=>delete x.images.frontend, x=>x.images.backend.sha256='bad', x=>x.images.backend.localTag='latest', x=>x.images.backend.platform='linux/arm64']) {
    const x=manifest(); mutate(x); assert.throws(()=>policy.manifest(x,expected));
  }
});
test('image checks enforce revision, exact image bytes, platform and non-root user', () => {
  policy.imageIdentity(info(),sha,imageId);
  for(const mutate of [x=>x.Id=digest,x=>x.Architecture='arm64',x=>x.Config.Labels={},x=>x.Config.User='',x=>x.Config.User='root:node',x=>x.Config.User='0:1000']) {const x=info();mutate(x);assert.throws(()=>policy.imageIdentity(x,sha,imageId));}
});

test('registry identity supports classic config IDs and containerd manifest IDs, but rejects unrelated bytes', () => {
  const remote = {digest, imageId};
  assert.equal(policy.remoteIdentity(remote, imageId), 'reuse');
  assert.equal(policy.remoteIdentity(remote, digest), 'reuse');
  assert.throws(() => policy.remoteIdentity(remote, 'sha256:' + 'd'.repeat(64)), /different image bytes/);
  assert.throws(() => policy.remoteIdentity({...remote, imageId: ''}, digest));
  assert.throws(() => policy.remoteIdentity({...remote, digest: ''}, imageId));
});
test('both archive hashes are checked before any Docker load; exact tags are inspected after load', async t => {
  for(const [k,v] of Object.entries({RELEASE_SHA:sha,GITHUB_REPOSITORY:'owner/repo',SOURCE_RUN_ID:'123',SOURCE_RUN_ATTEMPT:'2'}))setEnv(t,k,v);
  const dir=temp(t),m=manifest(),commands=[];
  fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify(m));
  fs.writeFileSync(path.join(dir,'backend.tar'),'backend'); fs.writeFileSync(path.join(dir,'frontend.tar'),'corrupted');
  const run=args=>{commands.push(args);return JSON.stringify([info()]);};
  await assert.rejects(bundle.verify(dir,true,run),/checksum/); assert.equal(commands.length,0);
  fs.writeFileSync(path.join(dir,'frontend.tar'),'frontend');
  await bundle.verify(dir,true,run); assert.equal(commands.filter(x=>x[0]==='load').length,2);
  assert.deepEqual(commands.filter(x=>x[0]==='image').map(x=>x[2]),Object.values(m.images).map(x=>x.localTag));
});
test('GitHub archive digest is enforced before extraction; corrupted download is removed', async t => {
  const dir=temp(t),file=path.join(dir,'candidate.zip'),body='trusted archive';
  const env={GITHUB_REPOSITORY:'owner/repo',ARTIFACT_ID:'456',ARTIFACT_DIGEST:'sha256:'+hash(body),GITHUB_TOKEN:'synthetic'};
  await download(file,{env,fetcher:async()=>new Response(body)}); assert.equal(fs.readFileSync(file,'utf8'),body);
  await assert.rejects(download(file,{env,fetcher:async()=>new Response(body)}),/overwrite/);
  const bad=path.join(dir,'bad.zip'); await assert.rejects(download(bad,{env,fetcher:async()=>new Response('tampered')}),/digest mismatch/); assert.equal(fs.existsSync(bad),false);
});
test('registry errors are never mistaken for missing tags; single-platform image digest is recorded', async () => {
  const lookup=async(status,body,tokenStatus=200)=>remote('owner/vietsign-be',policy.tag(sha),{username:'synthetic',password:'synthetic',fetcher:async url=>String(url).includes('auth.docker.io')?new Response(JSON.stringify({token:'fixture'}),{status:tokenStatus}):new Response(JSON.stringify(body),{status,headers:{'docker-content-digest':digest}})});
  assert.equal(await lookup(404,{errors:[{code:'MANIFEST_UNKNOWN'}]}),null);
  for(const status of [401,403,429,500])await assert.rejects(lookup(status,{}));
  await assert.rejects(lookup(404,{errors:[{code:'NAME_UNKNOWN'}]}));
  await assert.rejects(lookup(200,{},401));
  await assert.rejects(lookup(200,{manifests:[]}));
  assert.deepEqual(await lookup(200,{config:{digest:imageId}}),{digest,imageId});
});
function publisher(t) {
  setEnv(t,'IMMUTABLE_SHA_TAGS_CONFIRMED','true'); setEnv(t,'DOCKERHUB_NAMESPACE','owner'); setEnv(t,'GITHUB_STEP_SUMMARY',undefined);
  const commands=[],options={verify:async()=>manifest(),run:args=>commands.push(args)};
  return {dir:temp(t),commands,options};
}
test('preflight checks both tags and blocks all pushes if either collides', async t => {
  const {dir,commands,options}=publisher(t); options.lookup=async repo=>repo.endsWith('-be')?null:{digest,imageId:digest};
  await assert.rejects(publish(dir,options),/refusing overwrite/); assert.equal(commands.length,0);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir,'publication.json'))).status,'incomplete');
});
test('fresh publication uses only full-SHA tags, then records both immutable digest references', async t => {
  const {dir,commands,options}=publisher(t),seen=new Set();
  options.lookup=async repo=>{if(!seen.has(repo)){seen.add(repo);return null;}return {digest,imageId};};
  const result=await publish(dir,options); assert.equal(result.status,'complete');
  assert.deepEqual(commands.map(x=>x[0]),['tag','push','tag','push']);
  assert.ok(commands.every(x=>x.at(-1).endsWith(':sha-'+sha)));
  assert.equal(result.images.backend.reference,'owner/vietsign-be@'+digest);
});
test('identical existing SHA tags are reused without any write', async t => {
  const {dir,commands,options}=publisher(t); options.lookup=async()=>({digest,imageId});
  const result=await publish(dir,options); assert.equal(commands.length,0); assert.equal(result.images.frontend.reused,true);
});

test('manual publisher reuses matching manifest IDs from containerd without overwriting tags', async t => {
  const {dir,commands,options}=publisher(t);
  const m=manifest(); for (const item of Object.values(m.images)) item.imageId=digest;
  options.verify=async()=>m; options.lookup=async()=>({digest,imageId});
  const result=await publish(dir,options);
  assert.equal(result.status,'complete'); assert.equal(commands.length,0);
  assert.equal(result.images.backend.reference,'owner/vietsign-be@'+digest);
});
test('partial publication preserves backend record and retry only pushes missing frontend', async t => {
  const {dir,commands,options}=publisher(t),present=new Set();let fail=true;
  options.lookup=async repo=>present.has(repo)?{digest,imageId}:null;
  options.run=args=>{commands.push(args);if(args[0]==='push'){if(fail&&args[1].includes('vietsign-fe:'))throw Error('simulated network failure');present.add(args[1].split(':')[0]);}};
  await assert.rejects(publish(dir,options),/simulated/);
  const partial=JSON.parse(fs.readFileSync(path.join(dir,'publication.json')));assert.equal(partial.status,'incomplete');assert.ok(partial.images.backend);assert.equal(partial.images.frontend,undefined);
  fail=false;commands.length=0; const result=await publish(dir,options);
  assert.equal(result.status,'complete');assert.equal(result.images.backend.reused,true);
  assert.equal(commands.filter(x=>x[0]==='push').length,1);assert.ok(commands[1][1].includes('vietsign-fe:'));
});
test('registry immutability confirmation is required before any publication activity', async t => {
  const {dir,commands,options}=publisher(t);setEnv(t,'IMMUTABLE_SHA_TAGS_CONFIRMED','false');
  await assert.rejects(publish(dir,options),/immutability/);assert.equal(commands.length,0);
});
test('TAP gate rejects skipped, failed, cancelled, empty and incomplete test runs', () => {
  const {check}=require('./check-test-report.cjs');
  const good='# tests 10\n# pass 10\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n';check(good);
  for(const bad of [good.replace('skipped 0','skipped 1'),good.replace('fail 0','fail 1'),good.replace('cancelled 0','cancelled 1'),good.replace('pass 10','pass 9'),good.replace('tests 10','tests 0'),''])assert.throws(()=>check(bad));
});
