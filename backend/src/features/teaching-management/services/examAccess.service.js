const db = require('../../../db');
const teaching = require('./teachingAccess.service');

function fail(status, message) { throw { status, message }; }
function id(value) {
  if (!['string', 'number'].includes(typeof value) || !/^[1-9]\d*$/.test(String(value))) fail(400, 'Invalid resource ID');
  return teaching.resourceId(value);
}
function scope(actor, alias = 'e', manage = false, question = false) {
  if (actor.global) return { sql: '1=1', params: [] };
  if ((manage || question) && !actor.canTeach) return { sql: '0=1', params: [] };
  const classes = teaching.classroomScope(actor, 'access_exam_class', manage || question);
  const publicExam = !manage && !question ? ` OR ${alias}.is_private = 0` : '';
  return {
    sql: `(( ${alias}.class_room_id IS NULL AND (${alias}.created_by = ? OR ${alias}.created_by = ?${publicExam})) OR EXISTS (
      SELECT 1 FROM class_room access_exam_class WHERE access_exam_class.class_room_id = ${alias}.class_room_id AND ${classes.sql}))`,
    params: [String(actor.id), actor.email, ...classes.params],
  };
}
async function assertResource(actor, value, manage = false, question = false, connection = db) {
  const resourceId = id(value), table = question ? 'question' : 'exam', column = `${table}_id`;
  if (question && !actor.canTeach) fail(403, 'Question bank is restricted to teachers');
  const [[row]] = await connection.query(`SELECT * FROM ${table} WHERE ${column} = ?`, [resourceId]);
  if (!row) fail(404, `${question ? 'Question' : 'Exam'} not found`);
  const allowed = scope(actor, 'e', manage, question);
  const [[match]] = await connection.query(`SELECT e.${column} FROM ${table} e WHERE e.${column} = ? AND ${allowed.sql}`, [resourceId, ...allowed.params]);
  if (!match) fail(403, 'You do not have access to this resource');
  return row;
}
async function resultActor(examId, studentId, viewerId) {
  const actor = await teaching.actorFor(viewerId);
  await assertResource(actor, examId, id(studentId) !== actor.id);
  return actor;
}
function pagination(filters = {}) {
  const limit = Number(filters.limit ?? 20), page = Number(filters.page ?? 1);
  const offset = Number(filters.offset ?? (page - 1) * limit);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 10000 || !Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(offset) || offset < 0) fail(400, 'Invalid pagination');
  return { limit, page, offset };
}
module.exports = { ...teaching, id, fail, scope, assertResource, resultActor, pagination };
