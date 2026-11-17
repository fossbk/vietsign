// Executed only by the explicit publisher job. No build/deploy/DB operations.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const policy=require('./policy.cjs'),bundle=require('./image-bundle.cjs');
async function remote(repository,tag,{fetcher=fetch,username=process.env.DOCKERHUB_USERNAME,password=process.env.DOCKERHUB_TOKEN}={}) {
  const tokenUrl=new URL('https://auth.docker.io/token');tokenUrl.searchParams.set('service','registry.docker.io');tokenUrl.searchParams.set('scope',`repository:${repository}:pull`);
  const auth=await fetcher(tokenUrl,{headers:{Authorization:'Basic '+Buffer.from(`${username}:${password}`).toString('base64')},signal:AbortSignal.timeout(30000)});
  assert.equal(auth.status,200,'Registry token request failed');const {token}=await auth.json();assert.ok(token,'Missing registry token');
  const response=await fetcher(`https://registry-1.docker.io/v2/${repository}/manifests/${tag}`,{headers:{Authorization:`Bearer ${token}`,Accept:'application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.v2+json'},signal:AbortSignal.timeout(30000)});
  if(response.status===404){const body=await response.json();assert.ok(body.errors?.some(e=>e.code==='MANIFEST_UNKNOWN'),'Unexpected registry 404; not treating it as a missing tag');return null;}
  assert.equal(response.status,200,'Registry lookup failed; not treating it as a missing tag');
  const manifest=await response.json();assert.ok(manifest.config?.digest&&!manifest.manifests,'Expected single-platform manifest');
  return {digest:response.headers.get('docker-content-digest'),imageId:manifest.config.digest};
}
async function publish(dir,{lookup=remote,run=bundle.docker,verify=bundle.verify}={}) {
  assert.equal(process.env.IMMUTABLE_SHA_TAGS_CONFIRMED,'true','Enable registry immutability for sha-* tags and confirm environment variable first');
  const ns=policy.namespace(process.env.DOCKERHUB_NAMESPACE),m=await verify(dir,false),tag=policy.tag(m.sha);
  const record={schema:1,sha:m.sha,sourceRunId:m.runId,sourceRunAttempt:m.runAttempt,status:'incomplete',images:{}};
  const save=()=>fs.writeFileSync(path.join(dir,'publication.json'),JSON.stringify(record,null,2)+'\n');save();
  try{
    // Preflight BOTH names before any push. Reuse only the identical image ID.
    const plan=[];for(const kind of ['backend','frontend']){
      const repository=`${ns}/vietsign-${kind==='backend'?'be':'fe'}`,existing=await lookup(repository,tag);
      plan.push({kind,repository,existing,action:policy.remoteIdentity(existing,m.images[kind].imageId)});
    }
    for(const item of plan){
      const ref=`${item.repository}:${tag}`;
      if(item.action==='absent'){run(['tag',m.images[item.kind].localTag,ref]);run(['push',ref]);}
      const confirmed=await lookup(item.repository,tag);assert.ok(confirmed,'Published manifest missing');policy.remoteIdentity(confirmed,m.images[item.kind].imageId);
      record.images[item.kind]={tag:ref,digest:confirmed.digest,reference:`${item.repository}@${confirmed.digest}`,imageId:m.images[item.kind].imageId,reused:item.action==='reuse'};save();
    }
    record.status='complete';save();
    if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,`## Verified images: ${m.sha}\n\n`+Object.entries(record.images).map(([kind,x])=>`- ${kind}: \`${x.reference}\``).join('\n')+'\n\nPublication only. No deployment or migration was performed.\n');
    return record;
  }catch(error){save();throw error;}
}
if(require.main===module)publish(process.argv[2]).catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={remote,publish};
