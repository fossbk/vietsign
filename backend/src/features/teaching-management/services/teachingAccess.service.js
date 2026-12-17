const db = require("../../../db");

const denied = () => { throw { status: 403, message: "You do not have access to this resource" }; };
function resourceId(value) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) throw { status: 400, message: "Invalid resource ID" };
  return id;
}

async function actorFor(userId, managerRoles = ["CENTER_ADMIN", "SCHOOL_ADMIN", "FACILITY_MANAGER"]) {
  if (!userId) throw { status: 401, message: "Authentication required" };
  const [[user]] = await db.query("SELECT user_id, email, code FROM `user` WHERE user_id = ? AND is_deleted = 0", [userId]);
  if (!user) throw { status: 401, message: "Authentication required" };
  const [roles] = await db.query("SELECT organization_id, role_in_org FROM organization_manager WHERE user_id = ?", [userId]);
  const global = ["ADMIN", "SUPER_ADMIN"].includes(user.code) || roles.some(r => r.role_in_org === "SUPER_ADMIN");
  const managed = new Set(roles.filter(r => managerRoles.includes(r.role_in_org)).map(r => Number(r.organization_id)));
  if (managed.size && !global) {
    const [organizations] = await db.query("SELECT organization_id, parent_id FROM organization");
    // A visited set also bounds cyclic legacy hierarchies.
    let changed = true;
    while (changed) {
      changed = false;
      for (const org of organizations) if (managed.has(Number(org.parent_id)) && !managed.has(Number(org.organization_id))) {
        managed.add(Number(org.organization_id)); changed = true;
      }
    }
  }
  return { id: Number(user.user_id), email: user.email, global, managed: [...managed],
    canTeach: global || user.code === "TEACHER" || managed.size > 0 || roles.some(r => r.role_in_org === "TEACHER") };
}

// Alias arguments below are constants supplied by services, never request data.
function classroomScope(actor, alias = "c", manage = false) {
  if (actor.global) return { sql: "1=1", params: [] };
  const parts = [], params = [];
  if (actor.canTeach) {
    parts.push(`EXISTS (SELECT 1 FROM class_teacher access_teacher WHERE access_teacher.class_room_id = ${alias}.class_room_id AND access_teacher.user_id = ?)`);
    params.push(actor.id);
  }
  if (!manage) {
    parts.push(`(${alias}.is_active = 1 AND EXISTS (SELECT 1 FROM class_student access_student WHERE access_student.class_room_id = ${alias}.class_room_id AND access_student.user_id = ? AND access_student.status = 'ACTIVE'))`);
    params.push(actor.id);
  }
  if (actor.managed.length) {
    parts.push(`${alias}.organization_id IN (${actor.managed.map(() => "?").join(",")})`);
    params.push(...actor.managed);
  }
  return { sql: `(${parts.join(" OR ") || "0=1"})`, params };
}

let topicSchema;
async function ensureClassroomTopicSchema() {
  if (!topicSchema) topicSchema = db.query(`CREATE TABLE IF NOT EXISTS classroom_topic (
    classroom_topic_id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    classroom_id BIGINT NOT NULL, topic_id BIGINT NOT NULL, assigned_by BIGINT DEFAULT NULL,
    assigned_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, is_active TINYINT(1) NOT NULL DEFAULT 1,
    UNIQUE KEY uq_classroom_topic (classroom_id, topic_id), KEY idx_classroom_topic_topic (topic_id),
    KEY idx_classroom_topic_assigned_by (assigned_by)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`).catch(error => { topicSchema = null; throw error; });
  await topicSchema;
}

function topicScope(actor, alias = "t", manage = false) {
  const active = `COALESCE(${alias}.is_active, 1) = 1`;
  if (actor.global) return { sql: active, params: [] };
  const owner = `(${alias}.created_id = ? OR (${alias}.created_id IS NULL AND (${alias}.created_by = ? OR ${alias}.created_by = ?)))`;
  const params = [actor.id, actor.email, String(actor.id)];
  if (manage) return { sql: `${active} AND ${actor.canTeach ? owner : "0=1"}`, params: actor.canTeach ? params : [] };
  const scope = classroomScope(actor, "access_class");
  return { sql: `${active} AND (${owner} OR ${alias}.is_private = 0 OR EXISTS (
    SELECT 1 FROM class_room access_class WHERE ${scope.sql} AND (
      access_class.class_room_id = ${alias}.class_room_id OR EXISTS (
        SELECT 1 FROM classroom_topic access_link WHERE access_link.classroom_id = access_class.class_room_id
        AND access_link.topic_id = ${alias}.topic_id AND access_link.is_active = 1))))`, params: [...params, ...scope.params] };
}

function lessonScope(actor, alias = "l") {
  if (actor.global) return { sql: "1=1", params: [] };
  const classes = classroomScope(actor, "access_lc");
  const topics = topicScope(actor, "access_lt");
  return { sql: `COALESCE(${alias}.is_active, 1) = 1
    AND (${alias}.class_room_id IS NULL OR EXISTS (SELECT 1 FROM class_room access_lc WHERE access_lc.class_room_id = ${alias}.class_room_id AND ${classes.sql}))
    AND (${alias}.topic_id IS NULL OR EXISTS (SELECT 1 FROM topic access_lt WHERE access_lt.topic_id = ${alias}.topic_id AND ${topics.sql}))
    AND (${alias}.class_room_id IS NOT NULL OR ${alias}.topic_id IS NOT NULL OR ${alias}.created_by = ? OR ${alias}.created_by = ?)`,
    params: [...classes.params, ...topics.params, String(actor.id), actor.email] };
}

async function assertClassroom(actor, id, manage = false) {
  id = resourceId(id);
  const [[exists]] = await db.query("SELECT class_room_id FROM class_room WHERE class_room_id = ?", [id]);
  if (!exists) throw { status: 404, message: "Classroom not found" };
  const scope = classroomScope(actor, "c", manage);
  const [[allowed]] = await db.query(`SELECT c.class_room_id FROM class_room c WHERE c.class_room_id = ? AND ${scope.sql}`, [id, ...scope.params]);
  if (!allowed) denied();
}

async function assertTopic(actor, id, manage = false) {
  id = resourceId(id);
  await ensureClassroomTopicSchema();
  const [[exists]] = await db.query("SELECT topic_id FROM topic WHERE topic_id = ? AND COALESCE(is_active, 1) = 1", [id]);
  if (!exists) throw { status: 404, message: "Topic not found" };
  const scope = topicScope(actor, "t", manage);
  const [[allowed]] = await db.query(`SELECT t.topic_id FROM topic t WHERE t.topic_id = ? AND ${scope.sql}`, [id, ...scope.params]);
  if (!allowed) denied();
}

async function assertLessonTargets(actor, lesson) {
  if (!actor.canTeach) denied();
  if (lesson.class_room_id) await assertClassroom(actor, lesson.class_room_id, true);
  if (lesson.topic_id) await assertTopic(actor, lesson.topic_id, !lesson.class_room_id);
  if (!lesson.class_room_id && !lesson.topic_id && !actor.global &&
      ![String(actor.id), actor.email].includes(String(lesson.created_by))) denied();
}

async function assertLesson(actor, id, manage = false) {
  id = resourceId(id);
  const [[lesson]] = await db.query("SELECT * FROM lesson WHERE lesson_id = ?", [id]);
  if (!lesson) throw { status: 404, message: "Lesson not found" };
  if (manage) await assertLessonTargets(actor, lesson);
  else {
    await ensureClassroomTopicSchema();
    const scope = lessonScope(actor);
    const [[allowed]] = await db.query(`SELECT l.lesson_id FROM lesson l WHERE l.lesson_id = ? AND ${scope.sql}`, [id, ...scope.params]);
    if (!allowed) denied();
  }
  return lesson;
}

function vocabularyScope(actor, alias = 'v') {
  const topics = topicScope(actor, 'access_vt');
  return { sql: `${alias}.status = 'APPROVED' AND ((${alias}.topic_id IS NULL AND ${alias}.is_private = 0) OR EXISTS (
    SELECT 1 FROM topic_vocabulary access_vtv JOIN topic access_vt ON access_vt.topic_id = access_vtv.topic_id
    WHERE access_vtv.vocabulary_id = ${alias}.vocabulary_id AND ${topics.sql}))`, params: topics.params };
}

module.exports = { actorFor, resourceId, classroomScope, topicScope, lessonScope, vocabularyScope,
  assertClassroom, assertTopic, assertLesson, assertLessonTargets, ensureClassroomTopicSchema };
