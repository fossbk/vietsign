const fs=require('fs');
const path=require('path');
const os=require('os');
const crypto=require('crypto');
const multer=require('multer');
const directory=path.resolve(process.env.PRACTICE_UPLOAD_TMP_DIR || path.join(os.tmpdir(),'vietsign-exam-uploads'));
fs.mkdirSync(directory,{ recursive:true });
const maxSize=Math.min(10*1024*1024,Number(process.env.PRACTICE_MAX_VIDEO_FILE_SIZE_BYTES || 10*1024*1024));
const maxCount=Math.min(50,Math.max(1,Number(process.env.PRACTICE_MAX_VIDEO_COUNT || 50)));
const storage={
  _handleFile(req,file,callback) {
    const filename=`vietsign-practice-${Date.now()}-${crypto.randomUUID()}.upload`;
    const filePath=path.join(directory,filename), output=fs.createWriteStream(filePath,{flags:'wx'});
    let finished=false;
    const aborted=() => finish(new Error('Upload interrupted'));
    const count=chunk => { req.practiceBytes=(req.practiceBytes || 0)+chunk.length; if (req.practiceBytes>50*1024*1024) finish(new multer.MulterError('LIMIT_FILE_SIZE')); };
    function finish(error) {
      if (finished) return; finished=true;
      req.practiceAborts.delete(aborted); file.stream.removeListener('data',count);
      if (error) {
        file.stream.unpipe(output); file.stream.resume();
        output.once('close',() => fs.unlink(filePath,() => callback(error)));
        output.destroy();
      } else callback(null,{ path:filePath,size:output.bytesWritten,filename,destination:directory });
    }
    req.practiceAborts.add(aborted);
    output.once('error',finish); output.once('finish',() => finish());
    file.stream.on('data',count); file.stream.pipe(output);
    if (req.aborted) aborted();
  },
  _removeFile(_req,file,callback) { fs.unlink(file.path,error => callback(error?.code==='ENOENT' ? null:error)); },
};
const upload=multer({storage,limits:{fileSize:maxSize,files:maxCount,fields:8,parts:maxCount+8,fieldSize:4096}}).array('videos',maxCount);
function middleware(req,res,next) {
  req.practiceAborts=new Set();
  const aborted=() => { for (const stop of req.practiceAborts) stop(); };
  req.once('aborted',aborted);
  upload(req,res,error => {
    req.removeListener('aborted',aborted);
    if (!error) return next();
    if (res.destroyed) return;
    const status=['LIMIT_FILE_SIZE','LIMIT_FILE_COUNT'].includes(error.code) ? 413:400;
    res.status(status).json({success:false,message:status===413 ? 'Video upload exceeds the size or file limit':'Invalid practice video upload'});
  });
}
async function cleanupTempFiles() {
  // Only expired files created by this storage engine; active uploads have a shorter HTTP request deadline.
  for (const name of await fs.promises.readdir(directory)) {
    if (!/^vietsign-practice-\d+-[a-f0-9-]{36}\.upload$/.test(name)) continue;
    const target=path.join(directory,name), stat=await fs.promises.lstat(target).catch(() => null);
    if (stat?.isFile() && stat.mtimeMs<Date.now()-3600000) await fs.promises.unlink(target).catch(() => {});
  }
}
module.exports={middleware,cleanupTempFiles};
