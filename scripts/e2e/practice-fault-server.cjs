// Local fault injection only. Real S3 requests are forwarded to the disposable MinIO.
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const {spawn}=require('node:child_process');
let worker;
async function stopWorker() {
  const current=worker; worker=undefined;
  if (!current || current.exitCode!==null || current.signalCode!==null) return;
  await new Promise(resolve => { current.once('exit',resolve); if (!current.kill()) resolve(); });
}
function startWorker() {
  if (worker && worker.exitCode===null && !worker.killed) return;
  worker=spawn(process.execPath,[path.resolve(__dirname,'../../backend/src/scripts/practiceAiWorker.js')],{env:process.env,windowsHide:true,stdio:'ignore'});
}
startWorker();
const fixture=JSON.parse(fs.readFileSync(process.env.E2E_WEB_FIXTURE,'utf8'));
let settings={ model1:'success',model3:'success',failPutAfter:null,failDelete:false }, puts=0;
let calls={ model1:0,model3:0 };
const json=(res,status,body) => { res.writeHead(status,{'Content-Type':'application/json'}); res.end(JSON.stringify(body)); };
http.createServer(async (req,res) => {
  const pathname=new URL(req.url,'http://localhost').pathname;
  if (pathname==='/health') return json(res,200,{ ok:true });
  if (pathname==='/control') {
    if (req.headers.authorization!==`Bearer ${fixture.controlSecret}`) return json(res,403,{});
    if (req.method==='POST') {
      let body=''; for await (const chunk of req) { body+=chunk; if (body.length>4096) return json(res,413,{}); }
      const control=JSON.parse(body);
      if (control.worker==='stop' || control.worker==='restart') await stopWorker();
      if (control.worker!=='stop') startWorker();
      settings={ model1:'success',model3:'success',failPutAfter:null,failDelete:false,...control }; puts=0; calls={model1:0,model3:0};
    }
    return json(res,200,{ settings,calls,puts });
  }
  const model=pathname.split('/')[1];
  if (!['model1','model3'].includes(model)) return json(res,404,{});
  for await (const _ of req) {} // Consume genuine multipart uploads.
  calls[model]++;
  const mode=settings[model];
  if (mode==='hang') return; // The backend must abort the connection.
  if (mode==='error') return json(res,503,{ message:'upstream-private-diagnostic-do-not-expose' });
  if (mode==='malformed') return json(res,200,{ detail:'upstream-private-diagnostic-do-not-expose' });
  const send=() => json(res,200,model==='model1' ? {label_name:'Xin chào',label_id:'1',confidence:0.92} : {top_k:[{label:'Xin chào',class_id:1,probability:0.88}]});
  if (mode==='delayed') setTimeout(send,5000); else send();
}).listen(fixture.ports.ai,'127.0.0.1');
http.createServer((req,res) => {
  const objectWrite=req.method==='PUT' && /\/e2e-private\/exam-practice\//.test(req.url);
  if (objectWrite) puts++;
  const objectDelete=req.method==='DELETE' && /^\/e2e-(?:private|public)\/[^?]+/.test(req.url);
  if ((objectWrite && settings.failPutAfter!==null && puts>settings.failPutAfter) || (objectDelete && settings.failDelete)) {
    req.resume(); res.writeHead(503,{'Content-Type':'application/xml'});
    return res.end('<Error><Code>ServiceUnavailable</Code><Message>Injected storage failure</Message></Error>');
  }
  // Preserve the signed Host header while forwarding to the actual MinIO port.
  const upstream=http.request({host:'127.0.0.1',port:fixture.ports.storage,method:req.method,path:req.url,headers:req.headers}, response => {
    res.writeHead(response.statusCode,response.headers); response.pipe(res);
  });
  upstream.on('error',() => { if (!res.headersSent) res.writeHead(503); res.end(); });
  req.on('aborted',() => upstream.destroy()); req.pipe(upstream);
}).listen(fixture.ports.storageProxy,'127.0.0.1');
