const access = require('./examAccess.service');
const db = require("../../../db");

/**
 * Service layer for question management.
 * Aligned with verified database schema.
 */

async function createQuestion(data, userId) {
  const actor = await access.actorFor(userId);
  if (!actor.canTeach) access.fail(403, 'Teacher access required');
  if (data.class_room_id != null) await access.assertClassroom(actor, access.id(data.class_room_id), true);
  validateAnswers({ ...data, question_type: data.question_type || 'ONE_ANSWER' });

  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();

    const {
      content,
      explanation,
      class_room_id,
      image_location,
      video_location,
      question_type,
      file_type,
      answers, // Expected as array of { content, is_correct, video_location }
    } = data;

    if (!content) {
      throw { status: 400, message: "Content is required" };
    }

    const query = `
      INSERT INTO question (
        content, explanation, class_room_id, image_location, video_location, 
        question_type, file_type, created_by, created_date, modified_date
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())
    `;

    // Note: organization_id removed from query as it's not in the schema or causing issues
    // If organization_id is needed, ensure it exists in DB first.
    // Based on previous checks, organization_id does NOT exist in question table.

    const [result] = await connection.execute(query, [
      content,
      explanation || null,
      class_room_id || null,
      image_location || null,
      video_location || null,
      question_type || "ONE_ANSWER",
      file_type || "TEXT",
      userId || null,
    ]);

    const questionId = result.insertId;

    if (Array.isArray(answers) && answers.length > 0) {
      for (const ans of answers) {
        await connection.execute(
          "INSERT INTO answer (content, is_correct, video_location, question_id, created_by, created_date, modified_date) VALUES (?, ?, ?, ?, ?, NOW(), NOW())",
          [
            ans.content,
            (ans.is_correct ?? ans.correct) ? 1 : 0,
            ans.video_location || ans.videoLocation || null,
            questionId,
            userId || null,
          ],
        );
      }
    }

    await connection.commit();
    return { id: questionId, content };
  } catch (err) {
    await connection.rollback();
    throw { status: err.status || 500, message: err.message };
  } finally {
    connection.release();
  }
}

async function getQuestions(filters, viewerId) {
  try {
    const actor = await access.actorFor(viewerId);
    if (!actor.canTeach) access.fail(403, 'Question bank is restricted to teachers');
    const { page, limit, offset } = access.pagination(filters);
    const scope = access.scope(actor, 'question', true, true);
    let whereClause = ` WHERE ${scope.sql}`;
    const params = [...scope.params];
    if (filters.class_room_id) { whereClause += ' AND (class_room_id=? OR class_room_id IS NULL)'; params.push(access.id(filters.class_room_id)); }
    if (filters.class_room_ids) {
      const ids = (Array.isArray(filters.class_room_ids) ? filters.class_room_ids : String(filters.class_room_ids).split(',')).map(access.id);
      if (!ids.length) access.fail(400, 'Invalid classrooms');
      whereClause += ` AND (class_room_id IN (${ids.map(() => '?').join(',')}) OR class_room_id IS NULL)`; params.push(...ids);
    }
    if (filters.creatorId) { whereClause += ' AND created_by=?'; params.push(String(access.id(filters.creatorId))); }
    if (filters.content) { whereClause += ' AND content LIKE ?'; params.push(`%${filters.content}%`); }

    // Get total count
    const [countRows] = await db.execute(
      "SELECT COUNT(*) as total FROM question" + whereClause,
      params,
    );
    const total = countRows[0].total;

    // Get paginated data
    const query = `SELECT * FROM question ${whereClause} ORDER BY question_id DESC LIMIT ${parseInt(limit)} OFFSET ${parseInt(offset)}`;
    const [questions] = await db.execute(query, params);

    // Fetch answers for each question
    const questionsWithAnswers = await Promise.all(
      questions.map(async (q) => {
        const [answers] = await db.execute(
          "SELECT answer_id as id, content, CAST(is_correct AS UNSIGNED) as correct, video_location as videoLocation FROM answer WHERE question_id = ?",
          [q.question_id],
        );
        return {
          ...q,
          answerResList: answers,
        };
      }),
    );

    return {
      data: questionsWithAnswers,
      page: parseInt(page),
      limit: parseInt(limit),
      total: total,
    };
  } catch (err) {
    throw { status: err.status || 500, message: err.message };
  }
}

async function getQuestionById(questionId, viewerId) {
  await access.assertResource(await access.actorFor(viewerId), questionId, true, true);

  try {
    const [results] = await db.execute(
      "SELECT * FROM question WHERE question_id = ?",
      [questionId],
    );
    if (results.length === 0)
      throw { status: 404, message: "Question not found" };

    const q = results[0];
    const [answers] = await db.execute(
      "SELECT answer_id as id, content, CAST(is_correct AS UNSIGNED) as correct, video_location as videoLocation FROM answer WHERE question_id = ?",
      [questionId],
    );

    return {
      ...q,
      answerResList: answers,
    };
  } catch (err) {
    throw { status: err.status || 500, message: err.message };
  }
}

async function updateQuestion(questionId, data, viewerId) {
  const actor = await access.actorFor(viewerId);
  const current = await access.assertResource(actor, questionId, true, true);
  data = { ...data, class_room_id: data.class_room_id ?? data.classroomId, question_type: data.question_type ?? data.questionType,
    answers: data.answers ?? data.answerReqs };
  if (data.class_room_id != null) await access.assertClassroom(actor, access.id(data.class_room_id), true);
  validateAnswers({ ...data, question_type: data.question_type || current.question_type });

  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    await assertUnused(connection, actor, questionId);
    const { content, explanation, class_room_id, question_type, answers } =
      data;

    let query = "UPDATE question SET ";
    const params = [];
    const fields = [];

    if (content) {
      fields.push("content = ?");
      params.push(content);
    }
    if (explanation !== undefined) {
      fields.push("explanation = ?");
      params.push(explanation);
    }
    if (class_room_id) {
      fields.push("class_room_id = ?");
      params.push(class_room_id);
    }
    if (question_type) {
      fields.push("question_type = ?");
      params.push(question_type);
    }
    if (data.image_location !== undefined) {
      fields.push("image_location = ?");
      params.push(data.image_location);
    }
    if (data.video_location !== undefined) {
      fields.push("video_location = ?");
      params.push(data.video_location);
    }
    if (data.file_type !== undefined) {
      fields.push("file_type = ?");
      params.push(data.file_type);
    }
    // Note: organization_id removed as it's not in the 'question' table schema

    if (fields.length > 0) {
      fields.push("modified_date = NOW()");
      query += fields.join(", ") + " WHERE question_id = ?";
      params.push(questionId);
      await connection.execute(query, params);
    }

    if (Array.isArray(answers)) {
      await connection.execute("DELETE FROM answer WHERE question_id = ?", [
        questionId,
      ]);
      for (const ans of answers) {
        await connection.execute(
          "INSERT INTO answer (content, is_correct, video_location, question_id, modified_date) VALUES (?, ?, ?, ?, NOW())",
          [
            ans.content,
            (ans.is_correct ?? ans.correct) ? 1 : 0,
            ans.video_location || ans.videoLocation || null,
            questionId,
          ],
        );
      }
    }

    await connection.commit();
    return { success: true };
  } catch (err) {
    await connection.rollback();
    throw { status: err.status || 500, message: err.message };
  } finally {
    connection.release();
  }
}

async function deleteQuestion(questionId, viewerId) {
  const actor = await access.actorFor(viewerId);
  await access.assertResource(actor, questionId, true, true);

  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    await assertUnused(connection, actor, questionId);
    await connection.execute("DELETE FROM answer WHERE question_id = ?", [
      questionId,
    ]);
    const [result] = await connection.execute(
      "DELETE FROM question WHERE question_id = ?",
      [questionId],
    );
    await connection.commit();
    return { success: result.affectedRows > 0 };
  } catch (err) {
    await connection.rollback();
    throw { status: err.status || 500, message: err.message };
  } finally {
    connection.release();
  }
}

async function assertUnused(connection, actor, questionId) {
  await connection.query('SELECT question_id FROM question WHERE question_id=? FOR UPDATE', [access.id(questionId)]);
  await access.assertResource(actor, questionId, true, true, connection);
  const [[mapping]] = await connection.query('SELECT exam_id FROM question_exam_mapping WHERE question_id=? LIMIT 1', [questionId]);
  if (mapping) access.fail(409, 'This question is used in an exam; create a copy to edit it');
}
function validateAnswers(data) {
  if (data.question_type !== undefined && !['ONE_ANSWER','MULTIPLE_ANSWERS'].includes(data.question_type)) access.fail(400, 'Invalid question type');
  if (data.answers !== undefined) {
    if (!Array.isArray(data.answers) || data.answers.length < 2 || data.answers.length > 50) access.fail(400, 'A question requires 2 to 50 answers');
    for (const answer of data.answers) {
      if (!answer || typeof answer.content !== 'string' || typeof (answer.is_correct ?? answer.correct) !== 'boolean') access.fail(400, 'Invalid answer');
    }
    const correct = data.answers.filter(a => a.is_correct ?? a.correct).length;
    if (!correct || (data.question_type === 'ONE_ANSWER' && correct !== 1)) access.fail(400, 'Invalid correct answers');
  }
}
module.exports = {
  createQuestion, getQuestions, getQuestionById, updateQuestion, deleteQuestion,
  getQuestionsByCreator: (creatorId, limit, offset, viewerId) => getQuestions({ creatorId, limit, offset }, viewerId),
  searchQuestionsByContent: (content, limit, offset, viewerId) => getQuestions({ content, limit, offset }, viewerId),
  getQuestionStatistics: async (class_room_id, viewerId) => {
    const result = await getQuestions({ class_room_id, limit: 1 }, viewerId);
    return { total: result.total };
  },
};
