const crypto = require('crypto');
const nodemailer = require('nodemailer');
const db = require('../db');
const security = require('./accountSecurity.service');
const { hashPassword } = require('../utils/password');

const genericMessage = 'Nếu email thuộc tài khoản đang hoạt động, bạn sẽ nhận được hướng dẫn đặt lại mật khẩu.';
const invalidLink = () => ({ status:400,message:'Link đặt lại mật khẩu không hợp lệ hoặc đã hết hạn.' });
const digest = token => crypto.createHash('sha256').update(token).digest('hex');
let pendingDeliveries = 0;

function mailConfig() {
  let base;
  try { base = new URL(process.env.APP_WEB_URL); } catch { throw {status:503,message:'Dịch vụ đặt lại mật khẩu chưa được cấu hình.'}; }
  if (!['http:','https:'].includes(base.protocol) || base.username || base.password || !process.env.SMTP_HOST || !process.env.MAIL_FROM) {
    throw {status:503,message:'Dịch vụ đặt lại mật khẩu chưa được cấu hình.'};
  }
  return { base, transport:nodemailer.createTransport({
    host:process.env.SMTP_HOST, port:Number(process.env.SMTP_PORT || 587),
    secure:process.env.SMTP_SECURE === 'true', requireTLS:process.env.SMTP_REQUIRE_TLS !== 'false',
    auth:process.env.SMTP_USER ? {user:process.env.SMTP_USER,pass:process.env.SMTP_PASS} : undefined,
    connectionTimeout:5000,greetingTimeout:5000,socketTimeout:5000,
    disableFileAccess:true,disableUrlAccess:true,
  }) };
}

async function deliver(email, config) {
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const [[user]] = await connection.query("SELECT user_id,email FROM user WHERE email=? AND is_deleted=0 AND status='active' FOR UPDATE",[email]);
    if (!user) { await connection.rollback(); return; }
    const token = crypto.randomBytes(32).toString('hex');
    const link = new URL('/reset-password',config.base);
    link.searchParams.set('token',token);
    await connection.query('UPDATE password_reset_tokens SET used=1 WHERE user_id=? AND used=0',[user.user_id]);
    await connection.query('INSERT INTO password_reset_tokens (user_id,email,token,expires_at) VALUES (?,?,?,DATE_ADD(NOW(),INTERVAL 15 MINUTE))',[user.user_id,user.email,digest(token)]);
    await config.transport.sendMail({from:process.env.MAIL_FROM,to:user.email,
      subject:'Đặt lại mật khẩu VietSign',
      text:`Bạn đã yêu cầu đặt lại mật khẩu VietSign. Link có hiệu lực 15 phút và chỉ dùng một lần:\n\n${link.href}\n\nNếu bạn không yêu cầu, hãy bỏ qua email này.`,
    });
    await connection.commit();
  } catch (error) {await connection.rollback();throw error;}
  finally {connection.release();}
}

function requestReset(email) {
  const config = mailConfig();
  if (pendingDeliveries >= 100) throw {status:503,message:'Dịch vụ đang bận. Vui lòng thử lại sau.'};
  pendingDeliveries++;
  // Return before account lookup/SMTP so response timing does not disclose account existence.
  // Delivery is best effort in this process; a restart can require the user to request another link.
  setImmediate(() => {
    deliver(email,config).catch(() => console.error('PASSWORD_RESET_DELIVERY_FAILED'))
      .finally(() => {pendingDeliveries--;});
  });
  return {message:genericMessage};
}

async function reset(token, password) {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) throw invalidLink();
  security.validatePassword(password);
  await security.ensureSchema();
  const tokenHash = digest(token);
  const [[candidate]] = await db.query('SELECT user_id FROM password_reset_tokens WHERE token=?',[tokenHash]);
  if (!candidate) throw invalidLink();
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    // Every password writer locks user first, then token/session rows in the same order.
    const [[user]] = await connection.query("SELECT email FROM user WHERE user_id=? AND is_deleted=0 AND status='active' FOR UPDATE",[candidate.user_id]);
    if (!user) throw invalidLink();
    const [[row]] = await connection.query('SELECT id FROM password_reset_tokens WHERE token=? AND user_id=? AND email=? AND used=0 AND expires_at>NOW() FOR UPDATE',[tokenHash,candidate.user_id,user.email]);
    if (!row) throw invalidLink();
    await security.writePassword(connection,candidate.user_id,await hashPassword(password),user.email);
    await connection.commit();
    return {success:true,message:'Đặt lại mật khẩu thành công. Vui lòng đăng nhập lại.'};
  } catch (error) {await connection.rollback();throw error;}
  finally {connection.release();}
}

module.exports = { requestReset,reset };
