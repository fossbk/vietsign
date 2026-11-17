const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const {execFileSync} = require('node:child_process'), assert = require('node:assert/strict');
const policy = require('./policy.cjs');
const docker = args => execFileSync('docker', args, {encoding:'utf8', maxBuffer: 8 * 1024 * 1024});
async function checksum(file) { const h=crypto.createHash('sha256'); for await(const block of fs.createReadStream(file))h.update(block); return h.digest('hex'); }
function expected() { return {sha:policy.sha(process.env.RELEASE_SHA),repository:process.env.GITHUB_REPOSITORY,runId:policy.id(process.env.SOURCE_RUN_ID || process.env.GITHUB_RUN_ID),runAttempt:policy.id(process.env.SOURCE_RUN_ATTEMPT || process.env.GITHUB_RUN_ATTEMPT)}; }
async function verify(dir, load=true, run=docker) {
  const m=policy.manifest(JSON.parse(fs.readFileSync(path.join(dir,'manifest.json'),'utf8')),expected());
  // Check both archives before loading either one.
  for(const item of Object.values(m.images)) { const file=path.join(dir,item.file);assert.ok(fs.lstatSync(file).isFile(),'Archive must be a regular file');assert.equal(await checksum(file),item.sha256,'Image archive checksum mismatch'); }
  for(const item of Object.values(m.images)) {
    if(load)run(['load','--input',path.join(dir,item.file)]);
    policy.imageIdentity(JSON.parse(run(['image','inspect',item.localTag]))[0],m.sha,item.imageId);
  }
  return m;
}
async function create(dir) {
  const identity=expected();assert.match(identity.repository || '',/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/);
  fs.mkdirSync(dir,{recursive:true});assert.ok(!fs.existsSync(path.join(dir,'manifest.json')),'Do not overwrite candidate');
  const m={schema:1,...identity,images:{}};
  for(const kind of ['backend','frontend']){
    const localTag=policy.localImage(kind,m.sha),info=JSON.parse(docker(['image','inspect',localTag]))[0];policy.imageIdentity(info,m.sha,info.Id);
    const file=`${kind}.tar`;assert.ok(!fs.existsSync(path.join(dir,file)));
    docker(['save','--output',path.join(dir,file),localTag]);
    m.images[kind]={file,localTag,imageId:info.Id,platform:'linux/amd64',sha256:await checksum(path.join(dir,file))};
  }
  fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify(m,null,2)+'\n',{flag:'wx'});
  console.log(`Saved tested image bundle for ${m.sha}.`);
}
if(require.main===module){const [command,dir]=process.argv.slice(2);assert.ok(dir&&['create','verify'].includes(command));(command==='create'?create(dir):verify(dir)).catch(e=>{console.error(e.message);process.exitCode=1;});}
module.exports={create,verify,checksum,docker};
