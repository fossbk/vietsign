const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const c=require('../../backend/src/features/curriculum/services/curriculumContent.service');
const {presentations}=require('../../backend/src/features/curriculum/services/curriculumEditorialValidation.service');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const expected=[6,7,6,7,7].flatMap((n,i)=>Array.from({length:n},(_,j)=>`L1.BT.0${i+1}.T${String(j+1).padStart(2,'0')}`));
function safe(root,name){assert.ok(typeof name==='string'&&name&&!name.includes('\\')&&!name.includes(':')&&!name.startsWith('/')&&name.split('/').every(x=>x&&x!=='.'&&x!=='..'),'Unsafe bundle path');const dest=path.resolve(root,name);assert.ok(dest.startsWith(path.resolve(root)+path.sep));for(let p=dest;p!==path.resolve(root);p=path.dirname(p))assert.ok(!fs.existsSync(p)||!fs.lstatSync(p).isSymbolicLink(),'Symlink in bundle');return dest;}
function files(dir,prefix=''){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>{assert.ok(!e.isSymbolicLink(),'Symlink in bundle');const n=prefix+e.name;return e.isDirectory()?files(path.join(dir,e.name),n+'/'):[n];}).sort();}
function validate(b){
 const {package_hash,...body}=b;assert.equal(c.hash(body),package_hash,'Package hash mismatch');
 assert.equal(b.phase,'CONTENT_REVISION');assert.equal(b.revision,'b1-b5-reviewed-20261119');assert.equal(b.publication_status,'draft');
 assert.deepEqual(b.activities.map(a=>a.activity_code).sort(),expected);assert.deepEqual(b.lessons.map(l=>l.lesson_code).sort(),Array.from({length:5},(_,i)=>`L1.BT.0${i+1}`));
 for(const l of b.lessons){assert.equal(l.content_status,'drafting');assert.equal(l.level_code,'L1');assert.equal(l.topic_code,'BT');}
 const items=new Set(b.items.map(i=>i.item_id)),assets=new Map(b.assets.map(a=>[a.asset_id,a]));assert.equal(items.size,b.items.length);assert.equal(assets.size,b.assets.length);
 for(const i of b.items){assert.ok(i.kind&&i.label&&i.source_refs?.length);assert.equal(i.approval_status,'draft');}
 for(const a of b.assets){assert.ok(items.has(a.item_id)&&a.role&&a.provider&&a.source_refs?.length);assert.ok(['verified','unverified','pending_D04'].includes(a.verification_status));if(a.playable_url)assert.ok(!c.badMedia(a.playable_url));}
 for(const a of b.activities){
  assert.equal(a.lesson_code,a.activity_code.slice(0,8));assert.equal(a.activity_level,'T');assert.equal(a.publication_status,'draft');assert.equal(a.config.publication_status,'draft');assert.equal(a.config.game_type,a.game_type);assert.equal(a.config.policy.ai_enabled,false);assert.equal(a.config.sourcePackage.activity_code,a.activity_code);assert.equal(a.config.sourcePackage.workbook_sha256,b.source.sha256);assert.equal(a.config.sourcePackage.revision,b.revision);assert.ok(!a.config.fixture_only&&!a.config.example_only&&!a.config.previewNavigation);c.validate(a.config);assert.throws(()=>c.validate(a.config,true));
  for(const id of a.config.asset_ids)assert.ok(assets.has(id),'Unknown asset key');
  for(const s of presentations(a.config).filter(s=>!s.value.missing&&s.value.content))assert.ok(a.config.asset_ids.some(id=>assets.get(id).role===s.value.role&&assets.get(id).playable_url===s.value.content),'Media role/asset mismatch');
 }
 return b;
}
function load(dir,expectedChecksumsSha){
 assert.match(expectedChecksumsSha||'',/^[a-f0-9]{64}$/,'Supply trusted checksums SHA-256');const raw=fs.readFileSync(safe(dir,'checksums.json'));assert.equal(sha(raw),expectedChecksumsSha,'Untrusted checksum manifest');const checks=JSON.parse(raw);
 assert.deepEqual(files(dir).filter(n=>n!=='checksums.json'),Object.keys(checks).sort(),'Bundle file inventory mismatch');
 for(const [name,entry]of Object.entries(checks)){const bytes=fs.readFileSync(safe(dir,name));assert.equal(bytes.length,entry.bytes,'File size mismatch: '+name);assert.equal(sha(bytes),entry.sha256,'File checksum mismatch: '+name);}
 const json=n=>JSON.parse(fs.readFileSync(safe(dir,n),'utf8'));const manifest=json('manifest.json'),bundle=validate(json('content/package.json')),images=json('media/images.json'),videos=json('media/videos.json');
 assert.equal(manifest.releaseId,'demo-b1-b5-20261127-rc1');assert.equal(manifest.contentPackageHash,bundle.package_hash);assert.equal(manifest.controls.publication,'draft');assert.equal(manifest.controls.officialAiEnabled,false);
 const all=bundle.activities.flatMap(a=>presentations(a.config).map(s=>s.value));const usedImages=new Set(all.filter(p=>p.type==='image'&&!p.missing&&p.content).map(p=>p.content)),usedVideos=new Set(all.filter(p=>p.type==='video'&&!p.missing&&p.content).map(p=>p.content));
 assert.equal(new Set(images.map(i=>i.url)).size,images.length);assert.deepEqual(images.filter(i=>i.referenced).map(i=>i.url).sort(),[...usedImages].sort());assert.deepEqual(videos.map(v=>v.url).sort(),[...usedVideos].sort());
 for(const i of images){assert.match(i.url,/^\/(?:curriculum-media\/g3a\/[a-f0-9]{20}|A-Z\/[A-Z]|1-9\/[1-9])\.webp$/);assert.equal(i.file,'media/public'+i.url);assert.equal(checks[i.file]?.sha256,i.sha256);assert.equal(checks[i.file]?.bytes,i.bytes);const bytes=fs.readFileSync(safe(dir,i.file));assert.equal(bytes.toString('ascii',0,4),'RIFF');assert.equal(bytes.toString('ascii',8,12),'WEBP');}
 for(const v of videos){const u=new URL(v.url);assert.equal(u.protocol,'https:');assert.ok(['www.youtube.com','youtube.com','youtu.be','qipedc.moet.gov.vn'].includes(u.hostname));assert.equal(u.username+u.password,'');}
 return {dir:path.resolve(dir),checksumsSha:expectedChecksumsSha,manifest,bundle,images,videos};
}
function stageMedia(release,out){
 assert.ok(!fs.existsSync(out),'Media destination must be new');fs.mkdirSync(out,{recursive:true});
 for(const i of release.images){const name='public'+i.url,dest=safe(out,name);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.copyFileSync(safe(release.dir,i.file),dest,fs.constants.COPYFILE_EXCL);assert.equal(sha(fs.readFileSync(dest)),i.sha256);}
 const conf='server {\n listen 8080;\n server_name _;\n root /usr/share/nginx/html;\n autoindex off;\n';
 const locations=release.images.map(i=>` location = ${i.url} { try_files $uri =404; add_header Cache-Control "public, max-age=300"; add_header X-Content-Type-Options nosniff; }`).join('\n');
 fs.writeFileSync(path.join(out,'default.conf'),conf+locations+'\n location = /healthz { return 200 "ok\\n"; }\n location / { return 404; }\n}\n');
 fs.writeFileSync(path.join(out,'Dockerfile'),'ARG NGINX_IMAGE\nFROM ${NGINX_IMAGE}\nCOPY default.conf /etc/nginx/conf.d/default.conf\nCOPY public/ /usr/share/nginx/html/\nEXPOSE 8080\n');
 fs.writeFileSync(path.join(out,'.dockerignore'),'**\n!Dockerfile\n!default.conf\n!public/\n!public/**\n');
 return {files:release.images.length,referenced:release.images.filter(i=>i.referenced).length,checksumsSha:release.checksumsSha};
}
async function checkMedia(release,base){const origin=new URL(base);assert.ok(['http:','https:'].includes(origin.protocol));assert.equal(origin.username+origin.password,'');const rows=[];for(const i of release.images){try{const r=await fetch(new URL(i.url,origin),{redirect:'error',signal:AbortSignal.timeout(10000)});const bytes=Buffer.from(await r.arrayBuffer());rows.push({url:i.url,status:r.status,ok:r.ok&&r.headers.get('content-type')?.startsWith('image/webp')&&sha(bytes)===i.sha256});}catch{rows.push({url:i.url,ok:false});}}return {ok:rows.every(r=>r.ok),rows};}
module.exports={load,validate,sha,safe,files,stageMedia,checkMedia,expected};
