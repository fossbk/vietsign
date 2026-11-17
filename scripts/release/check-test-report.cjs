const assert=require('node:assert/strict'),fs=require('node:fs');
function check(text){
  const count=key=>{const m=text.match(new RegExp(`^# ${key} (\\d+)$`,'m'));assert.ok(m,`Missing TAP ${key} summary`);return Number(m[1]);};
  assert.ok(count('tests')>0);assert.equal(count('fail'),0);assert.equal(count('cancelled'),0);assert.equal(count('skipped'),0);assert.equal(count('todo'),0);assert.equal(count('pass'),count('tests'));
}
if(require.main===module)check(fs.readFileSync(process.argv[2],'utf8'));
module.exports={check};
