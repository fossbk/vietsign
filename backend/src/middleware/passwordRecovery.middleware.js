const crypto = require('crypto');
const buckets = new Map();
const windowMs = 15 * 60 * 1000;

function take(key, limit) {
  const now = Date.now();
  for (const [id,bucket] of buckets) if (bucket.until <= now) buckets.delete(id);
  let bucket = buckets.get(key);
  if (!bucket) {
    if (buckets.size >= 10000) return false;
    bucket = {count:0,until:now+windowMs}; buckets.set(key,bucket);
  }
  bucket.count++;
  return bucket.count <= limit;
}

function recoveryLimit(req,res,next) {
  if (!take(`ip:${req.ip}`,100)) return res.status(429).json({message:'Quá nhiều yêu cầu. Vui lòng thử lại sau 15 phút.'});
  next();
}
function recoveryEmail(req,res,next) {
  const email = req.body?.email;
  if (typeof email !== 'string' || email.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    return res.status(400).json({message:'Email không hợp lệ.'});
  }
  req.recoveryEmail = email.trim().toLowerCase();
  const key = crypto.createHash('sha256').update(req.recoveryEmail).digest('hex');
  if (!take(`email:${key}`,5)) return res.status(429).json({message:'Quá nhiều yêu cầu. Vui lòng thử lại sau 15 phút.'});
  next();
}
module.exports = { recoveryLimit,recoveryEmail };
