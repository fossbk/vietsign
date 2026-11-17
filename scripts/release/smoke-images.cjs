const {execFileSync}=require('node:child_process'),assert=require('node:assert/strict');
const policy=require('./policy.cjs');
const run=args=>execFileSync('docker',args,{encoding:'utf8',maxBuffer:8*1024*1024});
async function main(){
  const sha=policy.sha(process.env.RELEASE_SHA),be=policy.localImage('backend',sha),fe=policy.localImage('frontend',sha);
  for(const image of [be,fe]){const info=JSON.parse(run(['image','inspect',image]))[0];policy.imageIdentity(info,sha,info.Id);}
  // Do not run src/index.js: it initializes storage policy and DB connections.
  run(['run','--rm','--network','none','--entrypoint','node',be,'-e',`const a=require('node:assert/strict'),fs=require('node:fs');a.notEqual(process.getuid(),0);a.equal(process.env.NODE_ENV,'production');require('bcrypt');require('mysql2/promise');require('ajv');a.ok(fs.existsSync('src/index.js'));for(const p of ['.env','tests','node_modules/nodemon','src/features/curriculum/fixtures'])a.ok(!fs.existsSync(p),p);`]);
  const name=`vietsign-release-smoke-${process.pid}`;
  run(['run','--detach','--name',name,'--network','none',fe]);
  try{
    let ready=false;for(let n=0;n<30;n++){
      try{run(['exec',name,'node','-e',`fetch('http://127.0.0.1:3000/login').then(r=>{if(r.status!==200)process.exit(1)}).catch(()=>process.exit(1))`]);ready=true;break;}catch{await new Promise(r=>setTimeout(r,1000));}
    }assert.ok(ready,'Production frontend did not serve /login');
    run(['exec',name,'node','-e',`const a=require('node:assert/strict'),fs=require('node:fs');a.notEqual(process.getuid(),0);for(const p of ['.env','public/curriculum-media','public/curriculum-g2-fixtures'])a.ok(!fs.existsSync(p),p);`]);
  }finally{run(['rm','--force',name]);}
  console.log('Production image identity, non-root runtime, dependencies, content exclusions and frontend HTTP passed; no DB/storage startup.');
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
