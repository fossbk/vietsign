const db = require('../db');
const access = require('../features/teaching-management/services/teachingAccess.service');
const directory = require('./userDirectory.service');
const { hashPassword } = require('../utils/password');
const security = require('./accountSecurity.service');

const roles = new Set(['ADMIN','SUPER_ADMIN','CENTER_ADMIN','SCHOOL_ADMIN','FACILITY_MANAGER','TEACHER','STUDENT','PARENT','USER','TESTER']);
const memberRoles = new Set(['TEACHER','STUDENT','PARENT','USER']);

async function changeRole(userId, role, actorId) {
  userId = access.resourceId(userId);
  if (typeof role !== 'string' || !roles.has(role)) throw { status:400, message:'Invalid role' };
  // This operation is authorized by CENTER_ADMIN scope, not other roles the actor holds.
  const actor = await access.actorFor(actorId, ['CENTER_ADMIN']);
  const { user } = await directory.manageable(actor, userId);
  if (user.is_deleted) throw { status:404, message:'User not found' };
  if (!actor.global && !memberRoles.has(role)) throw { status:403, message:'Role cannot be granted' };
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    await connection.query('SELECT user_id FROM user WHERE user_id = ? FOR UPDATE', [userId]);
    if (role === 'PARENT') await connection.query("INSERT IGNORE INTO role (code,name,description) VALUES ('PARENT','Parent','Parent')");
    await connection.query('UPDATE user SET code = ?,modified_by = ?,modified_date = NOW() WHERE user_id = ?', [role,actor.email,userId]);
    await connection.query('UPDATE organization_manager SET role_in_org = ? WHERE user_id = ?', [role,userId]);
    await connection.commit();
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
  return { message:'Role changed successfully',role };
}

async function resetPassword(userId, newPassword, actorId) {
  userId = access.resourceId(userId);
  security.validatePassword(newPassword);
  const actor = await access.actorFor(actorId, ['CENTER_ADMIN','SCHOOL_ADMIN']);
  const { user } = await directory.manageable(actor, userId);
  if (user.is_deleted) throw { status:404, message:'User not found' };
  await security.ensureSchema();
  const password = await hashPassword(newPassword);
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const [[current]] = await connection.query('SELECT user_id FROM user WHERE user_id=? AND is_deleted=0 FOR UPDATE',[userId]);
    if (!current) throw { status:404,message:'User not found' };
    await security.writePassword(connection,userId,password,actor.email);
    await connection.commit();
  } catch (error) {await connection.rollback();throw error;}
  finally {connection.release();}
  return { success:true, message:'Đặt lại mật khẩu thành công' };
}

module.exports = { changeRole, resetPassword };
