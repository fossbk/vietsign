// Never used for local/app startup. Only disposable services in a GitHub-hosted job.
const assert=require('node:assert/strict'),mysql=require('../../backend/node_modules/mysql2/promise');
async function main(){
  assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
  const u=new URL(process.env.CURRICULUM_TEST_DB_URL);assert.equal(u.hostname,'127.0.0.1');assert.equal(u.port,'33129');assert.equal(u.pathname,'/curriculum_g1_test');
  for(let n=0;n<90;n++){
    let db;try{db=await mysql.createConnection({host:u.hostname,port:Number(u.port),user:u.username,password:u.password,connectTimeout:1000});await db.query('SELECT 1');const r=await fetch('http://127.0.0.1:33130/minio/health/ready',{signal:AbortSignal.timeout(1000)});if(r.ok)return;}catch{}finally{if(db)await db.end();}
    await new Promise(r=>setTimeout(r,1000));
  }throw Error('Disposable CI services did not become ready');
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
