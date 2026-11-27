const fs=require('node:fs'),path=require('node:path');
const {buildA,seal}=require('./g3-import-bundles');
const {sha,files}=require('../../../scripts/curriculum-release/bundle.cjs');
function fixture(dir){const b=buildA();b.phase='CONTENT_REVISION';b.revision='b1-b5-reviewed-20261119';for(const a of b.activities){a.config.publication_status='draft';a.config.policy.ai_enabled=false;a.config.sourcePackage.revision=b.revision;a.config.tasks[0].prompt.role='illustration';}const bundle=seal(b),images=b.assets.map(a=>({url:a.playable_url,file:'media/public'+a.playable_url,referenced:a.role==='illustration'}));
 const write=(n,v)=>{const f=path.join(dir,n);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,JSON.stringify(v,null,2));};
 // Tiny synthetic test payload; runtime image decoding is tested separately with RC1's real files.
 for(const i of images){const p=path.join(dir,i.file);fs.mkdirSync(path.dirname(p),{recursive:true});const data=Buffer.from('RIFF0000WEBPsynthetic-fixture');fs.writeFileSync(p,data);i.bytes=data.length;i.sha256=sha(data);}
 write('content/package.json',bundle);write('media/images.json',images);write('media/videos.json',[]);write('manifest.json',{releaseId:'demo-b1-b5-20261127-rc1',contentPackageHash:bundle.package_hash,controls:{publication:'draft',officialAiEnabled:false}});
 const checks=Object.fromEntries(files(dir).map(n=>{const bytes=fs.readFileSync(path.join(dir,n));return [n,{bytes:bytes.length,sha256:sha(bytes)}];}));write('checksums.json',checks);return sha(fs.readFileSync(path.join(dir,'checksums.json')));
}
module.exports={fixture};
