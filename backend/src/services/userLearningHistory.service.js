const db = require('../db');
const access = require('../features/teaching-management/services/teachingAccess.service');
const lessons = require('../features/teaching-management/services/lesson.services');
const { ensureTopicVocabularySchema } = require('../features/teaching-management/services/topic.services');
const directory = require('./userDirectory.service');

let schema;
async function ensureSchema() {
  // Matches database/migrations/20261202_add_lesson_view.sql for existing installations.
  if (!schema) schema = db.query(`CREATE TABLE IF NOT EXISTS lesson_view (
    lesson_view_id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL, lesson_id BIGINT NOT NULL, view_count BIGINT NOT NULL DEFAULT 1,
    last_viewed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_date DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_lesson_view_user_lesson (user_id, lesson_id),
    CONSTRAINT fk_lesson_view_user FOREIGN KEY (user_id) REFERENCES user (user_id) ON DELETE CASCADE,
    CONSTRAINT fk_lesson_view_lesson FOREIGN KEY (lesson_id) REFERENCES lesson (lesson_id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`).catch(error => { schema = null; throw error; });
  await schema;
  await Promise.all([lessons.ensureLessonSchemaColumns(), access.ensureClassroomTopicSchema(), ensureTopicVocabularySchema()]);
}

async function record(userId, resourceId, type) {
  resourceId = access.resourceId(resourceId);
  const actor = await access.actorFor(userId);
  await ensureSchema();
  if (type === 'lesson') await access.assertLesson(actor, resourceId);
  else {
    const scope = access.vocabularyScope(actor);
    const [[allowed]] = await db.query(`SELECT v.vocabulary_id FROM vocabulary v WHERE v.vocabulary_id = ? AND ${scope.sql}`, [resourceId,...scope.params]);
    if (!allowed) throw { status:403,message:'Vocabulary is not accessible' };
  }
  // Table/column identifiers are selected internally, never from request payloads.
  const table = type === 'lesson' ? 'lesson_view' : 'vocabulary_view';
  const column = type === 'lesson' ? 'lesson_id' : 'vocabulary_id';
  const primary = type === 'lesson' ? 'lesson_view_id' : 'vocabulary_view_id';
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    // Serialize tracking writes for one user without changing legacy vocabulary rows.
    await connection.query('SELECT user_id FROM user WHERE user_id = ? FOR UPDATE', [userId]);
    const [[existing]] = await connection.query(`SELECT ${primary} AS id FROM ${table} WHERE user_id = ? AND ${column} = ? ORDER BY ${primary} LIMIT 1 FOR UPDATE`, [userId,resourceId]);
    if (existing) await connection.query(`UPDATE ${table} SET view_count = view_count + 1,last_viewed_at = NOW() WHERE ${primary} = ?`, [existing.id]);
    else await connection.query(`INSERT INTO ${table} (user_id,${column},view_count,last_viewed_at,created_date) VALUES (?,?,1,NOW(),NOW())`, [userId,resourceId]);
    await connection.commit();
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
  return { message: type === 'lesson' ? 'Lesson viewed successfully' : 'Vocabulary viewed successfully' };
}

async function progress(userId, viewerId) {
  userId = access.resourceId(userId);
  await directory.detail(userId, viewerId);
  const actor = await access.actorFor(viewerId);
  await ensureSchema();
  const lessonScope = access.lessonScope(actor);
  const vocabularyScope = access.vocabularyScope(actor);
  const [lessonViews] = await db.query(`SELECT lv.lesson_id,SUM(lv.view_count) AS view_count,MAX(lv.last_viewed_at) AS last_viewed_at
    FROM lesson_view lv JOIN lesson l ON l.lesson_id=lv.lesson_id
    WHERE lv.user_id = ? AND ${lessonScope.sql} GROUP BY lv.lesson_id ORDER BY last_viewed_at DESC,lv.lesson_id DESC LIMIT 10`, [userId,...lessonScope.params]);
  const [vocabularyViews] = await db.query(`SELECT vv.vocabulary_id,SUM(vv.view_count) AS view_count,MAX(vv.last_viewed_at) AS last_viewed_at
    FROM vocabulary_view vv JOIN vocabulary v ON v.vocabulary_id=vv.vocabulary_id
    WHERE vv.user_id = ? AND ${vocabularyScope.sql} GROUP BY vv.vocabulary_id ORDER BY last_viewed_at DESC,vv.vocabulary_id DESC LIMIT 10`, [userId,...vocabularyScope.params]);
  for (const row of [...lessonViews,...vocabularyViews]) row.view_count = Number(row.view_count);
  const timestamps = [...lessonViews,...vocabularyViews].map(row => new Date(row.last_viewed_at).getTime());
  return { lessonViews,vocabularyViews,lastActive: timestamps.length ? new Date(Math.max(...timestamps)) : null };
}

module.exports = { record, progress };
