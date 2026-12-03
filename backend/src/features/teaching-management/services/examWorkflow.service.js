const db = require('../../../db');
const crypto = require('crypto');
const access = require('./examAccess.service');
const { id, fail } = access;
const typeSql = "CASE WHEN EXISTS (SELECT 1 FROM vocabulary_exam_mapping vm WHERE vm.exam_id=e.exam_id) THEN 'PRACTICAL' ELSE 'MULTIPLE_CHOICE' END";
let submissionSchema;
async function ensureSubmissionSchema() {
  if (!submissionSchema) submissionSchema = db.query(`CREATE TABLE IF NOT EXISTS exam_submission_request (
  user_id BIGINT NOT NULL,
  exam_id BIGINT NOT NULL,
  request_id VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  payload_hash CHAR(64) CHARACTER SET ascii NOT NULL,
  attempt_id BIGINT NOT NULL,
  PRIMARY KEY (user_id, exam_id, request_id),
  KEY idx_exam_submission_attempt (attempt_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`)
    .catch(error => { submissionSchema = null; throw error; });
  await submissionSchema;
}
async function transaction(work) {
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const result = await work(connection);
    await connection.commit();
    return result;
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
}
async function lockExam(connection, examId) {
  const [[exam]] = await connection.query('SELECT * FROM exam WHERE exam_id=? FOR UPDATE', [id(examId)]);
  if (!exam) fail(404, 'Exam not found');
  return exam;
}
async function assertNoAttempts(connection, examId) {
  const [[attempt]] = await connection.query('SELECT attempt_id FROM exam_attempt WHERE exam_id=? LIMIT 1', [examId]);
  if (attempt) fail(409, 'This exam has submissions; create a new exam to change its questions or classroom');
}
function filterExams(actor, filters, manage = false) {
  const allowed = access.scope(actor, 'e', manage), parts = [allowed.sql], params = [...allowed.params];
  if (filters.class_room_id) { parts.push('e.class_room_id=?'); params.push(id(filters.class_room_id)); }
  if (filters.class_room_ids) {
    const ids = (Array.isArray(filters.class_room_ids) ? filters.class_room_ids : String(filters.class_room_ids).split(',')).map(id);
    if (!ids.length) fail(400, 'Invalid classrooms');
    parts.push(`e.class_room_id IN (${ids.map(() => '?').join(',')})`); params.push(...ids);
  }
  if (filters.creatorId) { parts.push('e.created_by=?'); params.push(String(id(filters.creatorId))); }
  if (filters.exam_type) {
    if (!['PRACTICAL', 'MULTIPLE_CHOICE'].includes(filters.exam_type)) fail(400, 'Invalid exam type');
    parts.push(`(${typeSql})=?`); params.push(filters.exam_type);
  }
  return { sql: parts.join(' AND '), params };
}
async function getExams(filters = {}, viewerId) {
  const actor = await access.actorFor(viewerId), paging = access.pagination(filters);
  const studentId = filters.studentId ? id(filters.studentId) : actor.id;
  if (studentId !== actor.id && !actor.canTeach) fail(403, 'Cannot view another studentâ€™s results');
  const where = filterExams(actor, filters, studentId !== actor.id);
  const [[{ total }]] = await db.query(`SELECT COUNT(*) total FROM exam e WHERE ${where.sql}`, where.params);
  const [data] = await db.query(`SELECT e.*, ${typeSql} exam_type, IF(ea.attempt_id IS NULL,0,1) is_submitted, ea.score user_score
    FROM exam e LEFT JOIN exam_attempt ea ON ea.attempt_id=(SELECT MAX(latest.attempt_id) FROM exam_attempt latest WHERE latest.exam_id=e.exam_id AND latest.user_id=?)
    WHERE ${where.sql} ORDER BY e.exam_id DESC LIMIT ? OFFSET ?`, [studentId, ...where.params, paging.limit, paging.offset]);
  return { data, total, ...paging };
}
async function getExamStatistics(classroomId, examType, viewerId) {
  const actor = await access.actorFor(viewerId), where = filterExams(actor, { class_room_id: classroomId, exam_type: examType });
  const [[stats]] = await db.query(`SELECT COUNT(*) total FROM exam e WHERE ${where.sql}`, where.params);
  return stats;
}
async function validateMappings(actor, data, connection) {
  const questionIds = data.question_ids ?? data.questionIds;
  const practice = data.practice_questions ?? data.practiceQuestions;
  if (questionIds !== undefined) {
    if (!Array.isArray(questionIds) || questionIds.length > 200) fail(400, 'Invalid question list');
    const ids = questionIds.map(id);
    if (new Set(ids).size !== ids.length) fail(400, 'Duplicate questions');
    for (const qId of [...ids].sort((a,b) => a-b)) {
      await connection.query('SELECT question_id FROM question WHERE question_id=? FOR UPDATE', [qId]);
      await access.assertResource(actor, qId, true, true, connection);
    }
  }
  if (practice !== undefined) {
    if (!Array.isArray(practice) || practice.length > 50) fail(400, 'Invalid practice question list');
    await access.ensureClassroomTopicSchema();
    const scope = access.vocabularyScope(actor);
    const ids = practice.map(q => id(q?.vocabularyId ?? q?.vocabulary_id));
    if (new Set(ids).size !== ids.length) fail(400, 'Duplicate vocabulary');
    for (const vocabularyId of ids) {
      const [[row]] = await connection.query(`SELECT v.vocabulary_id FROM vocabulary v WHERE v.vocabulary_id=? AND ${scope.sql}`, [vocabularyId, ...scope.params]);
      if (!row) fail(403, 'Vocabulary is unavailable');
    }
  }
  if (questionIds?.length && practice?.length) fail(400, 'An exam cannot mix theory and practice questions');
  return { questionIds, practice };
}
async function replaceMappings(connection, examId, mappings) {
  if (mappings.questionIds !== undefined) {
    await connection.query('DELETE FROM question_exam_mapping WHERE exam_id=?', [examId]);
    for (const questionId of mappings.questionIds) await connection.query('INSERT INTO question_exam_mapping (exam_id,question_id) VALUES (?,?)', [examId, id(questionId)]);
  }
  if (mappings.practice !== undefined) {
    await connection.query('DELETE FROM vocabulary_exam_mapping WHERE exam_id=?', [examId]);
    for (const q of mappings.practice) await connection.query('INSERT INTO vocabulary_exam_mapping (exam_id,vocabulary_id,content,created_date) VALUES (?,?,?,NOW())', [examId, id(q.vocabularyId ?? q.vocabulary_id), q.content || '']);
  }
}
function privateValue(value) {
  if (value === undefined) return 1;
  if ([true,1,'1','true'].includes(value)) return 1;
  if ([false,0,'0','false'].includes(value)) return 0;
  fail(400, 'Invalid privacy flag');
}
async function createExam(data, viewerId) {
  const actor = await access.actorFor(viewerId);
  if (!actor.canTeach) fail(403, 'Teacher access required');
  if (typeof data.name !== 'string' || !data.name.trim()) fail(400, 'Exam name is required');
  if (data.class_room_id != null) await access.assertClassroom(actor, id(data.class_room_id), true);
  const examType = data.exam_type || 'MULTIPLE_CHOICE';
  if (!['MULTIPLE_CHOICE','PRACTICAL'].includes(examType)) fail(400, 'Invalid exam type');
  return transaction(async connection => {
    const mappings = await validateMappings(actor, data, connection);
    if (examType === 'PRACTICAL' ? !mappings.practice?.length || mappings.questionIds?.length : mappings.practice?.length) fail(400, 'Questions do not match the exam type');
    const [result] = await connection.query('INSERT INTO exam (name,class_room_id,is_private,created_by,created_date,modified_date) VALUES (?,?,?,?,NOW(),NOW())', [data.name.trim(),data.class_room_id ?? null,privateValue(data.is_private),String(actor.id)]);
    await replaceMappings(connection, result.insertId, mappings);
    return { id: result.insertId, name: data.name.trim(), class_room_id: data.class_room_id, exam_type: examType };
  });
}
async function updateExam(examId, data, viewerId) {
  examId = id(examId);
  const actor = await access.actorFor(viewerId);
  await access.assertResource(actor, examId, true);
  if (data.class_room_id != null) await access.assertClassroom(actor, id(data.class_room_id), true);
  return transaction(async connection => {
    const exam = await lockExam(connection, examId);
    await access.assertResource(actor, examId, true, false, connection);
    const structural = ['class_room_id','is_private','question_ids','questionIds','practice_questions','practiceQuestions','exam_type'].some(key => data[key] !== undefined);
    if (structural) await assertNoAttempts(connection, examId);
    const mappings = await validateMappings(actor, data, connection);
    const [[{ practical }]] = await connection.query('SELECT COUNT(*) practical FROM vocabulary_exam_mapping WHERE exam_id=?', [examId]);
    const type = data.exam_type || (practical ? 'PRACTICAL' : 'MULTIPLE_CHOICE');
    if (!['PRACTICAL','MULTIPLE_CHOICE'].includes(type)) fail(400, 'Invalid exam type');
    if (type === 'PRACTICAL') {
      if (mappings.questionIds?.length || (mappings.practice !== undefined ? !mappings.practice.length : !practical)) fail(400, 'Practice questions are required');
      mappings.questionIds = [];
    } else { if (mappings.practice?.length) fail(400, 'Theory exams cannot contain practice questions'); mappings.practice = []; }
    const name = data.name === undefined ? exam.name : data.name;
    if (typeof name !== 'string' || !name.trim()) fail(400, 'Exam name is required');
    await connection.query('UPDATE exam SET name=?, class_room_id=?, is_private=?, modified_by=?, modified_date=NOW() WHERE exam_id=?',
      [name.trim(), data.class_room_id === undefined ? exam.class_room_id : data.class_room_id, data.is_private === undefined ? exam.is_private : privateValue(data.is_private), String(actor.id), examId]);
    await replaceMappings(connection, examId, mappings);
    return { success: true, id: examId };
  });
}
async function deleteExam(examId, viewerId) {
  const actor = await access.actorFor(viewerId); examId = id(examId);
  await access.assertResource(actor, examId, true);
  return transaction(async connection => {
    await lockExam(connection, examId);
    await access.assertResource(actor, examId, true, false, connection);
    await assertNoAttempts(connection, examId);
    await connection.query('DELETE FROM question_exam_mapping WHERE exam_id=?', [examId]);
    await connection.query('DELETE FROM vocabulary_exam_mapping WHERE exam_id=?', [examId]);
    await connection.query('DELETE FROM exam WHERE exam_id=?', [examId]);
    return { success: true };
  });
}
async function updateSummary(connection, examId, studentId, score) {
  const [[mapping]] = await connection.query('SELECT user_exam_id FROM user_exam_mapping WHERE exam_id=? AND user_id=? LIMIT 1', [examId,studentId]);
  if (mapping) await connection.query('UPDATE user_exam_mapping SET score=?,is_finish=1 WHERE exam_id=? AND user_id=?', [score,examId,studentId]);
  else await connection.query('INSERT INTO user_exam_mapping (exam_id,user_id,score,is_finish) VALUES (?,?,?,1)', [examId,studentId,score]);
}
async function submitExam(examId, studentId, answers, _timeSpent, requestId) {
  examId = id(examId); studentId = id(studentId);
  const actor = await access.actorFor(studentId);
  await access.assertResource(actor, examId);
  if (!Array.isArray(answers) || answers.length > 200) fail(400, 'Answers must be an array');
  if (requestId !== undefined && (typeof requestId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(requestId))) fail(400, 'Invalid request ID');
  await ensureSubmissionSchema();
  return transaction(async connection => {
    await lockExam(connection, examId);
    await access.assertResource(actor, examId, false, false, connection);
    const [[{ practical }]] = await connection.query('SELECT COUNT(*) practical FROM vocabulary_exam_mapping WHERE exam_id=?', [examId]);
    if (practical) fail(400, 'Use the practice submission endpoint');
    const [questions] = await connection.query('SELECT q.question_id,q.question_type FROM question q JOIN question_exam_mapping m ON m.question_id=q.question_id WHERE m.exam_id=? ORDER BY q.question_id', [examId]);
    if (!questions.length) fail(400, 'Exam has no questions');
    const selected = new Map();
    for (const answer of answers) {
      const questionId = id(answer?.questionId ?? answer?.question_id);
      if (!questions.some(q => q.question_id === questionId) || selected.has(questionId)) fail(400, 'Invalid or duplicate question');
      const values = answer.selectedAnswers ?? answer.selected_answers;
      if (!Array.isArray(values)) fail(400, 'Selected answers must be an array');
      const ids = values.map(id).sort((a,b) => a-b);
      if (new Set(ids).size !== ids.length || Buffer.byteLength(JSON.stringify(ids)) > 255) fail(400, 'Invalid selected answers');
      selected.set(questionId, ids);
    }
    const graded = [];
    for (const question of questions) {
      const [options] = await connection.query('SELECT answer_id,CAST(is_correct AS UNSIGNED) correct FROM answer WHERE question_id=? ORDER BY answer_id', [question.question_id]);
      const ids = selected.get(question.question_id) || [];
      if (ids.some(value => !options.some(option => option.answer_id === value)) || (question.question_type === 'ONE_ANSWER' && ids.length > 1)) fail(400, 'Selected answer does not belong to this question');
      const correctIds = options.filter(option => option.correct === 1).map(option => option.answer_id);
      graded.push({ questionId: question.question_id, ids, correct: correctIds.length > 0 && JSON.stringify(ids) === JSON.stringify(correctIds) });
    }
    const hash = crypto.createHash('sha256').update(JSON.stringify(graded.map(q => [q.questionId,q.ids]))).digest('hex');
    const correctAnswers = graded.filter(q => q.correct).length;
    const score = Number((10 * correctAnswers / questions.length).toFixed(2));
    if (requestId) {
      const [[prior]] = await connection.query('SELECT * FROM exam_submission_request WHERE user_id=? AND exam_id=? AND request_id=?', [studentId,examId,requestId]);
      if (prior) {
        if (prior.payload_hash !== hash) fail(409, 'Request ID already used with different answers');
        return { success: true, attemptId: prior.attempt_id, score, totalQuestions: questions.length, correctAnswers };
      }
    }
    const [attempt] = await connection.query('INSERT INTO exam_attempt (exam_id,user_id,score,started_at,finished_at) VALUES (?,?,?,NOW(),NOW())', [examId,studentId,score]);
    for (const q of graded) await connection.query('INSERT INTO question_exam_user_mapping (exam_id,question_id,user_id,attempt_id,selected_answers,is_correct,score) VALUES (?,?,?,?,?,?,?)', [examId,q.questionId,studentId,attempt.insertId,Buffer.from(JSON.stringify(q.ids)),q.correct ? 1 : 0,q.correct ? 10/questions.length : 0]);
    await updateSummary(connection, examId, studentId, score);
    if (requestId) await connection.query('INSERT INTO exam_submission_request (user_id,exam_id,request_id,payload_hash,attempt_id) VALUES (?,?,?,?,?)', [studentId,examId,requestId,hash,attempt.insertId]);
    return { success: true, attemptId: attempt.insertId, score, totalQuestions: questions.length, correctAnswers };
  });
}
async function getExamResults(examId, studentId, viewerId) {
  const actor = await access.actorFor(viewerId); examId = id(examId);
  await access.assertResource(actor, examId);
  const manage = access.scope(actor, 'e', true);
  const [[allowed]] = await db.query(`SELECT e.exam_id FROM exam e WHERE e.exam_id=? AND ${manage.sql}`, [examId,...manage.params]);
  if (!allowed) { if (studentId != null && id(studentId) !== actor.id) fail(403, 'Cannot view another studentâ€™s results'); studentId = actor.id; }
  const [rows] = await db.query(`SELECT * FROM exam_attempt WHERE exam_id=?${studentId != null ? ' AND user_id=?' : ''} ORDER BY attempt_id DESC`, studentId != null ? [examId,id(studentId)] : [examId]);
  return rows;
}
async function getStudentExamAttempts(studentId, limit, offset, viewerId) {
  const actor = await access.actorFor(viewerId); studentId = id(studentId);
  if (studentId !== actor.id && !actor.canTeach) fail(403, 'Cannot view another studentâ€™s attempts');
  const scope = access.scope(actor, 'e', studentId !== actor.id), paging = access.pagination({ limit, offset });
  const from = `FROM exam_attempt ea JOIN exam e ON e.exam_id=ea.exam_id WHERE ea.user_id=? AND ${scope.sql}`, params = [studentId,...scope.params];
  const [[{ total }]] = await db.query(`SELECT COUNT(*) total ${from}`, params);
  const [data] = await db.query(`SELECT ea.*,e.name exam_name ${from} ORDER BY ea.attempt_id DESC LIMIT ? OFFSET ?`, [...params,paging.limit,paging.offset]);
  return { data, total, ...paging };
}
async function getAllPracticalSubmissions(filters, viewerId) {
  const actor = await access.actorFor(viewerId);
  if (!actor.canTeach) fail(403, 'Teacher access required');
  const scope = access.scope(actor, 'e', true);
  const [rows] = await db.query(`SELECT ea.*,ea.user_id studentId,u.name studentName,e.name examName,c.content classRoomName,${typeSql} exam_type,IF(ea.score IS NULL,0,1) is_graded
    FROM exam_attempt ea JOIN exam e ON e.exam_id=ea.exam_id JOIN user u ON u.user_id=ea.user_id LEFT JOIN class_room c ON c.class_room_id=e.class_room_id
    WHERE ${scope.sql} ORDER BY ea.attempt_id DESC`, scope.params);
  return rows;
}
async function markPracticeExam(examId, studentId, score, details, viewerId, attemptId) {
  examId = id(examId); studentId = id(studentId);
  const actor = await access.actorFor(viewerId);
  await access.assertResource(actor, examId, true);
  attemptId = id(attemptId);
  if (typeof score !== 'number' || !Number.isFinite(score) || score < 0 || score > 10) fail(400, 'Score must be between 0 and 10');
  if (!Array.isArray(details) || !details.length || details.some(d => typeof d?.isCorrect !== 'boolean')) fail(400, 'Complete grading details are required');
  return transaction(async connection => {
    await lockExam(connection, examId);
    await access.assertResource(actor, examId, true, false, connection);
    const [[{ practical }]] = await connection.query('SELECT COUNT(*) practical FROM vocabulary_exam_mapping WHERE exam_id=?', [examId]);
    if (!practical) fail(400, 'Only practice exams can be manually graded');
    const [[latest]] = await connection.query('SELECT attempt_id FROM exam_attempt WHERE exam_id=? AND user_id=? ORDER BY attempt_id DESC LIMIT 1 FOR UPDATE', [examId,studentId]);
    if (!latest) fail(404, 'Submission not found');
    if (latest.attempt_id !== attemptId) fail(409, 'A newer attempt exists; reload the submission');
    const [rows] = await connection.query('SELECT question_exam_user_id FROM question_exam_user_mapping WHERE exam_id=? AND user_id=? AND attempt_id=? ORDER BY question_exam_user_id FOR UPDATE', [examId,studentId,attemptId]);
    const detailIds = details.map(d => id(d.id));
    if (rows.length !== details.length || new Set(detailIds).size !== detailIds.length || rows.some(r => !detailIds.includes(r.question_exam_user_id))) fail(400, 'Grading details do not match this attempt');
    const computedScore = Number((details.filter(d => d.isCorrect).length / details.length * 10).toFixed(2));
    for (const detail of details) await connection.query('UPDATE question_exam_user_mapping SET is_correct=?,score=? WHERE question_exam_user_id=?', [detail.isCorrect ? 1 : 0, detail.isCorrect ? 10/details.length : 0,id(detail.id)]);
    await connection.query('UPDATE exam_attempt SET score=? WHERE attempt_id=?', [computedScore,attemptId]);
    await updateSummary(connection, examId, studentId, computedScore);
    return { success: true, score: computedScore, attemptId };
  });
}
module.exports = { createExam, updateExam, deleteExam, getExams, getExamStatistics, submitExam,
  getExamResults, getStudentExamAttempts, getAllPracticalSubmissions, markPracticeExam,
  getExamsByCreator: (creatorId, limit, offset, viewerId) => getExams({ creatorId, limit, offset }, viewerId),
  getExamsByType: (exam_type, limit, offset, viewerId) => getExams({ exam_type, limit, offset }, viewerId) };
