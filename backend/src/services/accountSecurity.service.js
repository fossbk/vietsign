const db = require('../db');
const { hashPassword, verifyPassword } = require('../utils/password');

let schemaPromise;
function ensureSchema() {
  if (!schemaPromise) schemaPromise = db.query(`CREATE TABLE IF NOT EXISTS auth_user_session (
    user_id BIGINT NOT NULL PRIMARY KEY, credential_version BIGINT NOT NULL DEFAULT 0,
    CONSTRAINT fk_auth_user_session_user FOREIGN KEY (user_id) REFERENCES user (user_id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`).catch(error => { schemaPromise = null; throw error; });
  return schemaPromise;
}

function validatePassword(password) {
  if (typeof password !== 'string' || password.trim().length < 6 || Buffer.byteLength(password, 'utf8') > 72) {
    throw { status:400, message:'Mật khẩu phải có ít nhất 6 ký tự và không quá 72 byte UTF-8' };
  }
}

async function sessionIsCurrent(payload) {
  if (!payload.user_id || (payload.purpose && payload.purpose !== 'access')) return false;
  const version = payload.credentialVersion ?? 0; // Legacy access tokens remain valid until a password changes.
  if (!Number.isSafeInteger(version) || version < 0) return false;
  await ensureSchema();
  const [[row]] = await db.query(`SELECT COALESCE(s.credential_version,0) AS version
    FROM user u LEFT JOIN auth_user_session s ON s.user_id=u.user_id
    WHERE u.user_id=? AND u.is_deleted=0 AND u.status='active'`, [payload.user_id]);
  return !!row && Number(row.version) === version;
}

// Caller holds the user row lock. Password, session invalidation and reset-link invalidation commit together.
async function writePassword(connection, userId, passwordHash, modifiedBy) {
  await connection.query('UPDATE user SET password=?,modified_by=?,modified_date=NOW() WHERE user_id=?', [passwordHash,modifiedBy,userId]);
  await connection.query(`INSERT INTO auth_user_session (user_id,credential_version) VALUES (?,1)
    ON DUPLICATE KEY UPDATE credential_version=credential_version+1`, [userId]);
  await connection.query('UPDATE password_reset_tokens SET used=1 WHERE user_id=? AND used=0', [userId]);
}

async function changePassword(userId, currentPassword, newPassword) {
  validatePassword(newPassword);
  if (typeof currentPassword !== 'string' || !currentPassword || currentPassword === newPassword) {
    throw { status:400, message:'Mật khẩu hiện tại không hợp lệ hoặc trùng mật khẩu mới' };
  }
  await ensureSchema();
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const [[user]] = await connection.query("SELECT email,password FROM user WHERE user_id=? AND is_deleted=0 AND status='active' FOR UPDATE", [userId]);
    if (!user) throw { status:401, message:'Tài khoản không hoạt động' };
    if (!await verifyPassword(currentPassword,user.password)) throw { status:400, message:'Mật khẩu hiện tại không đúng' };
    await writePassword(connection,userId,await hashPassword(newPassword),user.email);
    await connection.commit();
    return { success:true, message:'Đổi mật khẩu thành công. Vui lòng đăng nhập lại.' };
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
}

module.exports = { ensureSchema, validatePassword, sessionIsCurrent, writePassword, changePassword };
