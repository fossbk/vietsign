const db = require('../db');
const access = require('../features/teaching-management/services/teachingAccess.service');
const directory = require('./userDirectory.service');
const { hashPassword } = require('../utils/password');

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
  if (typeof newPassword !== 'string' || newPassword.trim().length < 6) throw { status:400, message:'Mật khẩu mới phải có ít nhất 6 ký tự' };
  const actor = await access.actorFor(actorId, ['CENTER_ADMIN','SCHOOL_ADMIN']);
  const { user } = await directory.manageable(actor, userId);
  if (user.is_deleted) throw { status:404, message:'User not found' };
  const password = await hashPassword(newPassword.trim());
  const [result] = await db.query('UPDATE user SET password = ?,modified_by = ?,modified_date = NOW() WHERE user_id = ? AND is_deleted = 0', [password,actor.email,userId]);
  if (!result.affectedRows) throw { status:404, message:'User not found' };
  return { success:true, message:'Đặt lại mật khẩu thành công' };
}

module.exports = { changeRole, resetPassword };
