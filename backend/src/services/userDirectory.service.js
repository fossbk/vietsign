const db = require('../db');
const teaching = require('../features/teaching-management/services/teachingAccess.service');
const { hashPassword } = require('../utils/password');

const fail = (status, message) => { throw { status, message }; };
const roles = new Set(['ADMIN', 'SUPER_ADMIN', 'CENTER_ADMIN', 'SCHOOL_ADMIN', 'FACILITY_MANAGER', 'TEACHER', 'STUDENT', 'PARENT', 'USER', 'TESTER']);
const memberRoles = new Set(['TEACHER', 'STUDENT', 'PARENT', 'USER']);
const fields = ['user_id', 'name', 'email', 'phone_number', 'address', 'birth_day', 'gender', 'avatar_location', 'code', 'grade', 'status', 'created_date', 'modified_date'];

function scope(actor) {
  if (actor.global) return { sql: '1=1', params: [] };
  const parts = ['u.user_id = ?'], params = [actor.id];
  if (actor.managed.length) {
    parts.push(`EXISTS (SELECT 1 FROM organization_manager membership WHERE membership.user_id = u.user_id AND membership.organization_id IN (${actor.managed.map(() => '?')}))`);
    params.push(...actor.managed);
  }
  if (actor.canTeach && !actor.managed.length) {
    parts.push(`(u.code = 'STUDENT' AND EXISTS (SELECT 1 FROM class_student cs JOIN class_teacher ct ON ct.class_room_id = cs.class_room_id WHERE cs.user_id = u.user_id AND cs.status = 'ACTIVE' AND ct.user_id = ?))`);
    params.push(actor.id);
  }
  return { sql: '(' + parts.join(' OR ') + ')', params };
}

function project(row, actor) {
  if (!actor.global && !actor.managed.length && Number(row.user_id) !== actor.id) {
    return { user_id: row.user_id, name: row.name, code: row.code, grade: row.grade, avatar_location: row.avatar_location };
  }
  return { ...row, is_deleted: Boolean(Number(row.is_deleted)) };
}

async function list(query = {}, actorId, kind) {
  const actor = await teaching.actorFor(actorId);
  const access = scope(actor);
  const page = Math.max(1, parseInt(query.page) || 1), limit = Math.min(10000, Math.max(1, parseInt(query.limit) || 20));
  const params = [...access.params];
  let where = `u.is_deleted = 0 AND ${access.sql}`;
  if (kind || query.role) { where += ' AND u.code = ?'; params.push(kind || query.role); }
  if (query.q) { where += ' AND (u.name LIKE ? OR u.email LIKE ? OR u.phone_number LIKE ?)'; params.push(...Array(3).fill('%' + query.q + '%')); }
  if (query.organization_id) {
    const id = teaching.resourceId(query.organization_id);
    if (!actor.global && actor.managed.length && !actor.managed.includes(id)) return { users: [], meta: { page, limit, total: 0, totalPages: 0 } };
    where += ' AND EXISTS (SELECT 1 FROM organization_manager filter_org WHERE filter_org.user_id = u.user_id AND filter_org.organization_id = ?)'; params.push(id);
  }
  const [[count]] = await db.query(`SELECT COUNT(*) AS total FROM user u WHERE ${where}`, params);
  const organizationFilter = !actor.global && actor.managed.length ? ` AND pick.organization_id IN (${actor.managed.map(() => '?')})` : '';
  const organizationParams = organizationFilter ? actor.managed : [];
  const [rows] = await db.query(`SELECT ${fields.map(f => 'u.' + f).join(',')}, u.is_deleted+0 AS is_deleted,
    o.organization_id, o.name AS organization_name, parent_o.name AS parent_organization_name
    FROM user u LEFT JOIN organization_manager om ON om.id = (
      SELECT pick.id FROM organization_manager pick WHERE pick.user_id = u.user_id ${organizationFilter}
      ORDER BY pick.is_primary DESC, pick.id LIMIT 1)
    LEFT JOIN organization o ON o.organization_id = om.organization_id
    LEFT JOIN organization parent_o ON parent_o.organization_id = o.parent_id
    WHERE ${where} ORDER BY u.user_id DESC LIMIT ? OFFSET ?`, [...organizationParams, ...params, limit, (page - 1) * limit]);
  return { users: rows.map(row => project(row, actor)), meta: { page, limit, total: count.total, totalPages: Math.ceil(count.total / limit) } };
}

async function detail(id, actorId, kind, includeDeleted = false) {
  id = teaching.resourceId(id);
  const actor = await teaching.actorFor(actorId);
  const [[exists]] = await db.query('SELECT user_id,code,is_deleted+0 AS is_deleted FROM user WHERE user_id = ?', [id]);
  if (!exists || (kind && exists.code !== kind) || (exists.is_deleted && !includeDeleted)) fail(404, 'User not found');
  if (includeDeleted && !actor.global && !actor.managed.length) fail(403, 'Access denied');
  const access = scope(actor);
  const [[allowed]] = await db.query(`SELECT u.user_id FROM user u WHERE u.user_id = ? AND ${access.sql}`, [id, ...access.params]);
  if (!allowed) fail(403, 'Access denied');
  const orgFilter = !actor.global && actor.managed.length ? ` AND om.organization_id IN (${actor.managed.map(() => '?')})` : '';
  const [rows] = await db.query(`SELECT ${fields.map(f => 'u.' + f).join(',')}, u.is_deleted+0 AS is_deleted,
    o.organization_id, o.name AS organization_name, parent_o.name AS parent_organization_name
    FROM user u LEFT JOIN organization_manager om ON om.user_id = u.user_id ${orgFilter}
    LEFT JOIN organization o ON o.organization_id = om.organization_id
    LEFT JOIN organization parent_o ON parent_o.organization_id = o.parent_id
    WHERE u.user_id = ? ORDER BY om.is_primary DESC, om.id LIMIT 1`, [...(orgFilter ? actor.managed : []), id]);
  return project(rows[0], actor);
}

async function organization(actor, id) {
  if (id == null || id === '') { if (actor.global) return null; fail(400, 'Organization is required'); }
  id = teaching.resourceId(id);
  if (!actor.global && !actor.managed.includes(id)) fail(403, 'Organization is outside your scope');
  const [[row]] = await db.query('SELECT organization_id FROM organization WHERE organization_id = ?', [id]);
  if (!row) fail(404, 'Organization not found');
  return id;
}

function alias(body, keys) {
  const values = keys.filter(k => body[k] !== undefined).map(k => body[k] == null || body[k] === '' ? null : teaching.resourceId(body[k]));
  if (new Set(values).size > 1) fail(400, 'Conflicting resource IDs');
  return values[0];
}

async function manageable(actor, id, kind) {
  id = teaching.resourceId(id);
  const [[user]] = await db.query('SELECT user_id,code,is_deleted+0 AS is_deleted FROM user WHERE user_id = ?', [id]);
  if (!user || (kind && user.code !== kind)) fail(404, 'User not found');
  const [memberships] = await db.query('SELECT organization_id,role_in_org FROM organization_manager WHERE user_id = ?', [id]);
  if (!actor.global && (!actor.managed.length || !memberRoles.has(user.code) || !memberships.length || memberships.some(m => !actor.managed.includes(Number(m.organization_id)) || !memberRoles.has(m.role_in_org)))) fail(403, 'User is outside your management scope');
  return { user, memberships };
}

function grade(value) {
  if (value == null || value === '') return null;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 5) fail(400, 'Grade must be an integer from 1 to 5');
  return parsed;
}

async function create(body, actorId, kind) {
  const actor = await teaching.actorFor(actorId);
  const code = kind || body.code || body.role || 'USER';
  if (!roles.has(code)) fail(400, 'Invalid role');
  if ((body.code && body.code !== code) || (body.role && body.role !== code)) fail(400, 'Conflicting roles');
  if (!actor.global && !memberRoles.has(code)) fail(403, 'Role cannot be granted');
  let orgId = alias(body, ['organization_id', 'organizationId', 'schoolId']);
  let classId = alias(body, ['classroomId', 'class_room_id']);
  if (body.schoolName) {
    const [rows] = await db.query('SELECT organization_id FROM organization WHERE name = ?', [body.schoolName]);
    if (rows.length !== 1 || (orgId && orgId !== Number(rows[0].organization_id))) fail(400, 'Ambiguous organization');
    orgId = Number(rows[0].organization_id);
  }
  const className = body.classRoomName || body.class_room_name;
  if (className) {
    const [rows] = await db.query('SELECT class_room_id FROM class_room WHERE content = ?', [className]);
    if (rows.length !== 1 || (classId && classId !== Number(rows[0].class_room_id))) fail(400, 'Ambiguous classroom');
    classId = Number(rows[0].class_room_id);
  }
  const teacherOnly = !actor.global && !actor.managed.length;
  if (teacherOnly && (!actor.canTeach || code !== 'STUDENT' || !classId)) fail(403, 'Teacher must create students in an assigned classroom');
  if (classId) {
    if (!['TEACHER', 'STUDENT'].includes(code)) fail(400, 'Role cannot be assigned to a classroom');
    await teaching.assertClassroom(actor, classId, true);
    const [[classroom]] = await db.query('SELECT organization_id FROM class_room WHERE class_room_id = ?', [classId]);
    if (orgId && orgId !== Number(classroom.organization_id)) fail(403, 'Classroom and organization do not match');
    orgId = Number(classroom.organization_id);
  }
  if (!teacherOnly) orgId = await organization(actor, orgId);
  const name = body.name || body.fullName || body.full_name;
  const email = body.email;
  if (!name || !email) fail(400, 'Name and email are required');
  const finalGrade = code === 'STUDENT' ? grade(body.grade ?? body.classGrade ?? body.class_grade) : null;
  const password = await hashPassword(body.password || body.phoneNumber || body.phone_number || '123456');
  const connection = await db.getConnection();
  let id;
  try {
    await connection.beginTransaction();
    if (code === 'PARENT') await connection.query("INSERT IGNORE INTO role (code,name,description) VALUES ('PARENT','Parent','Parent')");
    const [result] = await connection.query(`INSERT INTO user (name,email,password,code,grade,phone_number,address,birth_day,is_deleted,is_oauth2,created_by,created_date)
      VALUES (?,?,?,?,?,?,?,?,0,0,?,NOW())`, [name,email,password,code,finalGrade,body.phoneNumber || body.phone_number || body.phone || null,body.address || null,body.birthDay || body.birth_day || null,actor.email]);
    id = result.insertId;
    if (orgId) await connection.query('INSERT INTO organization_manager (user_id,organization_id,role_in_org,is_primary) VALUES (?,?,?,1)', [id,orgId,code]);
    if (classId) await connection.query(`INSERT INTO ${code === 'STUDENT' ? 'class_student' : 'class_teacher'} (user_id,class_room_id) VALUES (?,?)`, [id,classId]);
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') fail(409, 'Email already exists');
    throw error;
  } finally { connection.release(); }
  // Preserve the optional legacy mirror for typed creation, storing the same hash.
  if (kind && process.env.DB_B_HOST) {
    let mirror;
    try {
      mirror = await require('mysql2/promise').createConnection({ host: process.env.DB_B_HOST, port: Number(process.env.DB_B_PORT || 3306), user: process.env.DB_B_USER, password: process.env.DB_B_PASSWORD, database: process.env.DB_B_NAME });
      await mirror.query('INSERT INTO user_b (name,birth_day,address,email,password,code,is_deleted) VALUES (?,?,?,?,?,?,0)', [name,body.birthDay || body.birth_day || null,body.address || null,email,password,code]);
    } catch { console.warn('User created; secondary account mirror failed'); }
    finally { if (mirror) await mirror.end(); }
  }
  return { message: 'User created successfully', userId: id, id, user_id: id };
}

async function update(id, body, actorId, kind) {
  const actor = await teaching.actorFor(actorId);
  const { user, memberships } = await manageable(actor, id, kind);
  if ((body.code && body.code !== user.code) || (body.role && body.role !== user.code)) fail(403, 'Use the authorized role-change operation');
  const orgId = alias(body, ['organization_id', 'organizationId', 'schoolId']);
  if (orgId !== undefined) {
    await organization(actor, orgId);
    if (orgId === null && memberships.length) fail(400, 'Organization cannot be cleared through profile update');
    if (memberships.length > 1) fail(409, 'Manage multi-organization memberships separately');
  }
  const values = [], changes = [];
  for (const field of ['name','email','phone_number','gender','birth_day','address','avatar_location','status','grade']) {
    if (body[field] !== undefined) { changes.push(field + ' = ?'); values.push(field === 'grade' ? grade(body[field]) : body[field]); }
  }
  const deleted = body.is_deleted ?? body.isDeleted;
  if (deleted !== undefined) {
    if (![true,false,0,1].includes(deleted)) fail(400, 'Invalid deletion state');
    changes.push('is_deleted = ?'); values.push(deleted ? 1 : 0);
  }
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    if (orgId !== undefined) {
      if (memberships.length) await connection.query('UPDATE organization_manager SET organization_id = ? WHERE user_id = ?', [orgId,id]);
      else if (orgId) await connection.query('INSERT INTO organization_manager (user_id,organization_id,role_in_org,is_primary) VALUES (?,?,?,1)', [id,orgId,user.code]);
    }
    changes.push('modified_by = ?', 'modified_date = NOW()');
    await connection.query(`UPDATE user SET ${changes.join(',')} WHERE user_id = ?`, [...values,actor.email,id]);
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') fail(409, 'Email already exists');
    throw error;
  } finally { connection.release(); }
  return detail(id, actorId, kind, true);
}

async function remove(id, actorId, kind, self = false) {
  const actor = await teaching.actorFor(actorId);
  if (self) { if (teaching.resourceId(id) !== actor.id) fail(403, 'Access denied'); }
  else await manageable(actor, id, kind);
  await db.query('UPDATE user SET is_deleted = 1,modified_by = ?,modified_date = NOW() WHERE user_id = ?', [actor.email,id]);
  return { message: 'User deleted successfully' };
}

module.exports = { list, detail, create, update, remove, manageable };
