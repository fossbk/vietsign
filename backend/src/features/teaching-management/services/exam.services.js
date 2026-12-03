const db = require("../../../db");

/**
 * Service layer for exam management.
 * Read models and practice media helpers; authenticated exam workflows live in examWorkflow.service.
 */

let practiceAiResultColumnEnsured = false;

async function ensurePracticeAiResultColumn(connection = db) {
  if (practiceAiResultColumnEnsured) {
    return;
  }

  const [columns] = await connection.execute(`
    SELECT COLUMN_NAME
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'question_exam_user_mapping'
      AND COLUMN_NAME = 'ai_result_json'
  `);

  if (columns.length === 0) {
    await connection.execute(`
      ALTER TABLE question_exam_user_mapping
      ADD COLUMN ai_result_json TEXT DEFAULT NULL AFTER ai_result
    `);
  }

  practiceAiResultColumnEnsured = true;
}

async function getExamById(examId) {
  try {
    const [results] = await db.execute("SELECT * FROM exam WHERE exam_id = ?", [
      examId,
    ]);
    if (results.length === 0) throw { status: 404, message: "Exam not found" };

    const exam = results[0];

    // Fallback: Infer exam_type if not present in DB
    // Check question mapping first
    const [qMap] = await db.execute(
      "SELECT 1 FROM question_exam_mapping WHERE exam_id = ? LIMIT 1",
      [examId],
    );
    const [vMap] = await db.execute(
      "SELECT 1 FROM vocabulary_exam_mapping WHERE exam_id = ? LIMIT 1",
      [examId],
    );

    const actualType =
      exam.exam_type ||
      (vMap.length > 0
        ? "PRACTICAL"
        : qMap.length > 0
          ? "MULTIPLE_CHOICE"
          : "MULTIPLE_CHOICE");

    // Fetch associated content based on type
    if (actualType === "PRACTICAL" || actualType === "PRACTICE") {
      const [practiceQuestions] = await db.execute(
        `
        SELECT 
          vem.vocabulary_exam_id as id,
          vem.content as contentFromExamVocabulary,
          vem.vocabulary_id as vocabularyId,
          v.topic_id as topicId,
          t.content as topic_name,
          v.content as vocabulary_content
        FROM vocabulary_exam_mapping vem
        LEFT JOIN vocabulary v ON vem.vocabulary_id = v.vocabulary_id
        LEFT JOIN topic t ON v.topic_id = t.topic_id
        WHERE vem.exam_id = ?
      `,
        [examId],
      );

      return {
        ...exam,
        exam_type: actualType,
        practiceQuestions,
      };
    } else {
      const [questions] = await db.execute(
        `
        SELECT q.* FROM question q
        JOIN question_exam_mapping qem ON q.question_id = qem.question_id
        WHERE qem.exam_id = ?
      `,
        [examId],
      );

      const questionsWithAnswers = await Promise.all(
        questions.map(async (q) => {
          const [answers] = await db.execute(
            "SELECT answer_id as answerId, content, is_correct as correct, video_location as videoLocation, NULL as imageLocation FROM answer WHERE question_id = ?",
            [q.question_id],
          );
          return {
            ...q,
            questionId: q.question_id,
            questionType: q.question_type,
            answerResList: answers.map((a) => {
              let isCorrect = a.correct;
              if (Buffer.isBuffer(isCorrect)) isCorrect = isCorrect[0] === 1;
              else if (typeof isCorrect === "number")
                isCorrect = isCorrect === 1;
              else isCorrect = !!isCorrect;

              return {
                ...a,
                correct: isCorrect,
              };
            }),
          };
        }),
      );

      return {
        ...exam,
        exam_type: actualType,
        questionsList: questionsWithAnswers,
      };
    }
  } catch (err) {
    throw { status: err.status || 500, message: err.message };
  }
}

function bitToBoolean(value) {
  if (Buffer.isBuffer(value)) return value[0] === 1;
  if (typeof value === "number") return value === 1;
  return !!value;
}

async function createPracticeAttempt(examId, studentId) {
  // Bug fix: simplified - no need for manual connection pool management for single INSERT
  try {
    const [result] = await db.execute(
      "INSERT INTO exam_attempt (exam_id, user_id, score, started_at, finished_at) VALUES (?, ?, NULL, NOW(), NOW())",
      [examId, studentId],
    );
    return { attemptId: result.insertId };
  } catch (err) {
    throw { status: 500, message: err.message };
  }
}


async function savePracticeQuestionVideo(
  examId,
  userId,
  attemptId,
  vocabularyId,
  minioPath,
) {
  const connection = await db.getConnection();
  try {
    const [existing] = await connection.execute(
      `SELECT question_exam_user_id FROM question_exam_user_mapping 
       WHERE exam_id = ? AND user_id = ? AND question_id = ?`,
      [examId, userId, vocabularyId],
    );

    if (existing.length > 0) {
      await connection.execute(
        `UPDATE question_exam_user_mapping SET minio_path = ?, attempt_id = ?
         WHERE question_exam_user_id = ?`,
        [minioPath, attemptId, existing[0].question_exam_user_id],
      );
    } else {
      await connection.execute(
        `INSERT INTO question_exam_user_mapping 
         (exam_id, question_id, user_id, attempt_id, minio_path) 
         VALUES (?, ?, ?, ?, ?)`,
        [examId, vocabularyId, userId, attemptId, minioPath],
      );
    }
    return { success: true };
  } catch (err) {
    throw { status: 500, message: err.message };
  } finally {
    connection.release();
  }
}

async function getPracticeQuestionMeta(examId, vocabularyId) {
  try {
    const [rows] = await db.execute(
      `SELECT
         COALESCE(v.content, vem.content) as targetText,
         vem.content as promptText,
         v.topic_id as topicId
       FROM vocabulary_exam_mapping vem
       LEFT JOIN vocabulary v ON v.vocabulary_id = vem.vocabulary_id
       WHERE vem.exam_id = ? AND vem.vocabulary_id = ?
       LIMIT 1`,
      [examId, vocabularyId],
    );

    return rows[0] || { targetText: null, topicId: null };
  } catch (err) {
    throw { status: 500, message: err.message };
  }
}

async function savePracticeAiResult(
  examId,
  userId,
  attemptId,
  vocabularyId,
  aiResults,
) {
  const connection = await db.getConnection();
  try {
    await ensurePracticeAiResultColumn(connection);

    const successfulResults = Array.isArray(aiResults)
      ? aiResults.filter((item) => item && item.status === "SUCCESS")
      : [];
    const firstAnswer = successfulResults
      .map((item) => item.action_name || item.label_name || item.predicted_label)
      .find(Boolean);
    const hasMatch = successfulResults.some((item) => item.is_match === true);
    const hasComparable = successfulResults.some(
      (item) => typeof item.is_match === "boolean",
    );

    await connection.execute(
      `UPDATE question_exam_user_mapping
       SET ai_answer = ?,
           ai_result = ?,
           ai_result_json = ?
       WHERE exam_id = ? AND user_id = ? AND attempt_id = ? AND question_id = ?`,
      [
        firstAnswer || null,
        hasComparable ? (hasMatch ? 1 : 0) : null,
        JSON.stringify(aiResults || []),
        examId,
        userId,
        attemptId,
        vocabularyId,
      ],
    );

    return { success: true };
  } catch (err) {
    throw { status: 500, message: err.message };
  } finally {
    connection.release();
  }
}

async function getPracticeSubmission(examId, studentId) {
  try {
    await ensurePracticeAiResultColumn();

    let [rows] = await db.execute(
      `SELECT 
         q.question_exam_user_id as id,
         COALESCE(vem.content, v.content) as contentFromVocabulary,
         q.minio_path as studentVideoUrl,
         q.ai_answer as aiAnswer,
         q.ai_result_json as aiResultJson,
         q.is_correct as isCorrect,
         q.score as score,
         q.question_id as vocabularyId,
         q.attempt_id as attemptId,
         ea.score as teacherScore,
         ea.finished_at as submittedAt
       FROM question_exam_user_mapping q
       LEFT JOIN exam_attempt ea ON ea.attempt_id = q.attempt_id
       LEFT JOIN vocabulary v ON v.vocabulary_id = q.question_id
       LEFT JOIN vocabulary_exam_mapping vem ON vem.exam_id = q.exam_id AND vem.vocabulary_id = q.question_id
       WHERE q.exam_id = ? AND q.user_id = ?
         AND q.attempt_id = (
           SELECT attempt_id
           FROM exam_attempt
           WHERE exam_id = ? AND user_id = ?
           ORDER BY attempt_id DESC
           LIMIT 1
         )
       ORDER BY q.question_exam_user_id ASC`,
      [examId, studentId, examId, studentId],
    );

    if (rows.length === 0) {
      [rows] = await db.execute(
        `SELECT
           q.question_exam_user_id as id,
           COALESCE(vem.content, v.content) as contentFromVocabulary,
           q.minio_path as studentVideoUrl,
           q.ai_answer as aiAnswer,
           q.ai_result_json as aiResultJson,
           q.is_correct as isCorrect,
           q.score as score,
           q.question_id as vocabularyId,
           q.attempt_id as attemptId,
           ea.score as teacherScore,
           ea.finished_at as submittedAt
         FROM question_exam_user_mapping q
         LEFT JOIN exam_attempt ea ON ea.attempt_id = q.attempt_id
         LEFT JOIN vocabulary v ON v.vocabulary_id = q.question_id
         LEFT JOIN vocabulary_exam_mapping vem ON vem.exam_id = q.exam_id AND vem.vocabulary_id = q.question_id
         WHERE q.exam_id = ? AND q.user_id = ?
         ORDER BY q.question_exam_user_id ASC`,
        [examId, studentId],
      );
    }

    return rows.map((row) => {
      let aiResults = [];
      if (row.aiResultJson) {
        try {
          aiResults =
            typeof row.aiResultJson === "string"
              ? JSON.parse(row.aiResultJson)
              : row.aiResultJson;
        } catch {
          aiResults = [];
        }
      }

      return {
        ...row,
        aiResults: Array.isArray(aiResults) ? aiResults : [],
      };
    });
  } catch (err) {
    throw { status: 500, message: err.message };
  }
}

async function getLatestPracticeAttemptId(examId, studentId) {
  try {
    const [rows] = await db.execute(
      `SELECT attempt_id
       FROM exam_attempt
       WHERE exam_id = ? AND user_id = ?
       ORDER BY attempt_id DESC
       LIMIT 1`,
      [examId, studentId],
    );

    return rows[0]?.attempt_id || null;
  } catch (err) {
    throw { status: 500, message: err.message };
  }
}


async function getStudentExamReview(examId, studentId) {
  try {
    const normalizedExamId = parseInt(examId);
    const normalizedStudentId = parseInt(studentId);

    if (!normalizedExamId || !normalizedStudentId) {
      throw { status: 400, message: "examId and studentId are required" };
    }

    // Lấy attempt gần nhất
    const [attempts] = await db.execute(
      "SELECT attempt_id, score, finished_at FROM exam_attempt WHERE exam_id = ? AND user_id = ? ORDER BY attempt_id DESC LIMIT 1",
      [normalizedExamId, normalizedStudentId],
    );

    if (attempts.length === 0) {
      throw { status: 404, message: "Chưa có bài làm nào cho bài kiểm tra này" };
    }

    const attempt = attempts[0];

    // Lấy câu trả lời của học sinh cho attempt này
    const [userAnswers] = await db.execute(
      `SELECT question_id, selected_answers, is_correct, score
       FROM question_exam_user_mapping
       WHERE exam_id = ? AND user_id = ? AND attempt_id = ?`,
      [normalizedExamId, normalizedStudentId, attempt.attempt_id],
    );

    // Lấy danh sách câu hỏi của bài thi
    const [questions] = await db.execute(
      `SELECT q.question_id, q.content, q.explanation, q.image_location, q.video_location
       FROM question q
       JOIN question_exam_mapping qem ON q.question_id = qem.question_id
       WHERE qem.exam_id = ?`,
      [normalizedExamId],
    );

    // Lấy tất cả đáp án cho các câu hỏi
    const questionIds = questions.map((q) => q.question_id);
    let allAnswers = [];
    if (questionIds.length > 0) {
      const placeholders = questionIds.map(() => "?").join(",");
      const [answerRows] = await db.execute(
        `SELECT answer_id, question_id, content, is_correct, video_location
         FROM answer WHERE question_id IN (${placeholders})`,
        questionIds,
      );
      allAnswers = answerRows;
    }

    // Build response
    const reviewData = questions.map((q) => {
      const answers = allAnswers
        .filter((a) => a.question_id === q.question_id)
        .map((a) => ({
          answerId: a.answer_id,
          content: a.content,
          correct: bitToBoolean(a.is_correct),
          videoLocation: a.video_location,
        }));

      // Tìm câu trả lời của học sinh
      const userAnswer = userAnswers.find((ua) => ua.question_id === q.question_id);
      let selectedAnswerIds = [];
      if (userAnswer && userAnswer.selected_answers) {
        try {
          const raw = userAnswer.selected_answers;
          // selected_answers được lưu dưới dạng JSON Buffer
          const str = Buffer.isBuffer(raw) ? raw.toString("utf8") : String(raw);
          selectedAnswerIds = JSON.parse(str);
        } catch (e) {
          selectedAnswerIds = [];
        }
      }

      return {
        questionId: q.question_id,
        content: q.content,
        explanation: q.explanation,
        imageLocation: q.image_location,
        videoLocation: q.video_location,
        answerResList: answers,
        selectedAnswerIds,
        isCorrect: userAnswer ? bitToBoolean(userAnswer.is_correct) : false,
        questionScore: userAnswer ? userAnswer.score : 0,
      };
    });

    return {
      examId: normalizedExamId,
      studentId: normalizedStudentId,
      attemptId: attempt.attempt_id,
      score: attempt.score,
      finishedAt: attempt.finished_at,
      totalQuestions: questions.length,
      correctCount: reviewData.filter((r) => r.isCorrect).length,
      questions: reviewData,
    };
  } catch (err) {
    throw { status: err.status || 500, message: err.message };
  }
}

const access = require('./examAccess.service');
const workflow = require('./examWorkflow.service');

module.exports = {
  ...workflow,
  getExamById: async (examId, viewerId) => {
    const actor = await access.actorFor(viewerId);
    await access.assertResource(actor, examId);
    const exam = await getExamById(access.id(examId));
    const manage = access.scope(actor, 'e', true);
    const [[allowed]] = await db.query(`SELECT e.exam_id FROM exam e WHERE e.exam_id=? AND ${manage.sql}`, [examId,...manage.params]);
    if (!allowed) for (const question of exam.questionsList || []) {
      delete question.explanation;
      for (const answer of question.answerResList) delete answer.correct;
    }
    return exam;
  },
  getStudentExamReview: async (examId, studentId, viewerId) => {
    await access.resultActor(examId, studentId, viewerId);
    return getStudentExamReview(examId, studentId);
  },
  getPracticeSubmission: async (examId, studentId, viewerId) => {
    await access.resultActor(examId, studentId, viewerId);
    return getPracticeSubmission(examId, studentId);
  },
  createPracticeAttempt: async (examId, studentId) => {
    await access.assertResource(await access.actorFor(studentId), examId);
    return createPracticeAttempt(examId, studentId);
  },
  savePracticeQuestionVideo, getPracticeQuestionMeta, savePracticeAiResult, getLatestPracticeAttemptId,
};
