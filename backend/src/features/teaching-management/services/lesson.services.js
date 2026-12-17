const db = require("../../../db");
const access = require("./teachingAccess.service");

/**
 * Service layer for lesson management.
 * Contains business logic for lesson operations.
 */

let lessonSchemaColumnsEnsured = false;

const LESSON_OPTIONAL_COLUMNS = [
  {
    name: "content",
    ddl: "ADD COLUMN content TEXT DEFAULT NULL AFTER created_by",
  },
  {
    name: "topic_id",
    ddl: "ADD COLUMN topic_id BIGINT DEFAULT NULL AFTER content",
  },
  {
    name: "description",
    ddl: "ADD COLUMN description TEXT DEFAULT NULL AFTER topic_id",
  },
  {
    name: "image_location",
    ddl: "ADD COLUMN image_location VARCHAR(500) DEFAULT NULL AFTER description",
  },
  {
    name: "video_location",
    ddl: "ADD COLUMN video_location VARCHAR(500) DEFAULT NULL AFTER image_location",
  },
  {
    name: "difficulty_level",
    ddl: "ADD COLUMN difficulty_level VARCHAR(20) DEFAULT 'MEDIUM' AFTER video_location",
  },
  {
    name: "order_number",
    ddl: "ADD COLUMN order_number INT DEFAULT 0 AFTER difficulty_level",
  },
  {
    name: "is_active",
    ddl: "ADD COLUMN is_active TINYINT(1) DEFAULT 1 AFTER order_number",
  },
];

async function ensureLessonSchemaColumns() {
  if (lessonSchemaColumnsEnsured) {
    return;
  }

  const columnNames = LESSON_OPTIONAL_COLUMNS.map((column) => column.name);
  const placeholders = columnNames.map(() => "?").join(", ");
  const [columns] = await db.execute(
    `
    SELECT COLUMN_NAME
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'lesson'
      AND COLUMN_NAME IN (${placeholders})
  `,
    columnNames
  );

  const existingColumns = new Set(columns.map((column) => column.COLUMN_NAME));

  for (const column of LESSON_OPTIONAL_COLUMNS) {
    if (!existingColumns.has(column.name)) {
      await db.execute(`ALTER TABLE lesson ${column.ddl}`);
    }
  }

  lessonSchemaColumnsEnsured = true;
}

async function createLesson(data, userId) {
  try {
    await ensureLessonSchemaColumns();
    const target = { class_room_id: data.classroom_id ?? data.class_room_id ?? null, topic_id: data.topic_id ?? null, created_by: String(userId) };
    await access.assertLessonTargets(await access.actorFor(userId), target);
    data = { ...data, classroom_id: target.class_room_id };

    const {
      name,
      description,
      topic_id,
      classroom_id,
      content,
      difficulty_level,
      order_number,
    } = data;

    if (!name) {
      throw {
        status: 400,
        message: "Name is required",
      };
    }

    const query = `
      INSERT INTO lesson (
        lesson_name, 
        class_room_id, 
        created_by, 
        content,
        topic_id,
        description,
        image_location,
        video_location,
        difficulty_level,
        order_number,
        created_date, 
        modified_date
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())
    `;

    const [result] = await db.execute(query, [
      name,
      classroom_id || null,
      userId,
      content || null,
      topic_id || null,
      description || null,
      data.image_location || null,
      data.video_location || null,
      difficulty_level || "MEDIUM",
      order_number || 0,
    ]);

    return {
      id: result.insertId,
      name,
      classroom_id,
      image_location: data.image_location,
      video_location: data.video_location,
      created_by: userId,
      created_at: new Date(),
    };
  } catch (err) {
    throw {
      status: err.status || 500,
      message: err.message || "Error creating lesson",
    };
  }
}

async function getLessons(filters, userId) {
  await ensureLessonSchemaColumns();
  await access.ensureClassroomTopicSchema();
  const actor = await access.actorFor(userId);
  const { q, topic_id, classroom_id, difficulty_level, is_active } = filters;
  const page = Math.max(1, Number.parseInt(filters.page) || 1);
  const limit = Math.min(10000, Math.max(1, Number.parseInt(filters.limit) || 20));
  if (topic_id) await access.assertTopic(actor, topic_id);
  if (classroom_id) await access.assertClassroom(actor, classroom_id);
  const scope = access.lessonScope(actor);
  let where = ' WHERE ' + scope.sql;
  const params = [...scope.params];
  for (const [column, value] of [['topic_id',topic_id], ['class_room_id',classroom_id], ['difficulty_level',difficulty_level], ['is_active',is_active]]) {
    if (value !== undefined && value !== null) { where += ' AND l.' + column + ' = ?'; params.push(value); }
  }
  if (q) { where += ' AND l.lesson_name LIKE ?'; params.push('%' + q + '%'); }
  const [[count]] = await db.query('SELECT COUNT(*) AS total FROM lesson l' + where, params);
  const [data] = await db.query(`SELECT l.lesson_id AS id, l.lesson_name AS name, l.description, l.content,
    l.topic_id, l.class_room_id AS classroom_id, l.image_location, l.video_location, l.difficulty_level,
    l.order_number, l.is_active, l.created_by, l.created_date AS created_at, l.modified_date AS modified_at
    FROM lesson l ${where} ORDER BY l.order_number, l.lesson_id LIMIT ? OFFSET ?`, [...params,limit,(page-1)*limit]);
  return { data, page, limit, total: count.total };
}

async function getLessonById(lessonId, userId) {
  try {
    await ensureLessonSchemaColumns();
    await access.assertLesson(await access.actorFor(userId), lessonId);

    if (!lessonId) {
      throw {
        status: 400,
        message: "Lesson ID is required",
      };
    }

    const query = "SELECT * FROM lesson WHERE lesson_id = ?";
    const [results] = await db.query(query, [lessonId]);

    if (results.length === 0) {
      throw {
        status: 404,
        message: "Lesson not found",
      };
    }

    const l = results[0];
    return {
      id: l.lesson_id,
      name: l.lesson_name,
      description: l.description,
      content: l.content,
      topic_id: l.topic_id,
      classroom_id: l.class_room_id,
      difficulty_level: l.difficulty_level,
      order_number: l.order_number,
      is_active: l.is_active,
      created_by: l.created_by,
      created_at: l.created_date,
    };
  } catch (err) {
    throw {
      status: err.status || 500,
      message: err.message || "Error fetching lesson",
    };
  }
}

async function getLessonsByTopicId(topicId, userId) {
  return (await getLessons({ topic_id: access.resourceId(topicId), limit: 10000 }, userId)).data;
}

async function getLessonsByClassroomId(classroomId, userId) {
  return (await getLessons({ classroom_id: access.resourceId(classroomId), limit: 10000 }, userId)).data;
}

async function updateLesson(lessonId, data, userId) {
  try {
    await ensureLessonSchemaColumns();
    const actor = await access.actorFor(userId);
    const previous = await access.assertLesson(actor, lessonId, true);
    const target = { ...previous,
      class_room_id: data.class_room_id !== undefined ? data.class_room_id : data.classroom_id !== undefined ? data.classroom_id : previous.class_room_id,
      topic_id: data.topic_id !== undefined ? data.topic_id : previous.topic_id };
    await access.assertLessonTargets(actor, target);

    if (!lessonId) {
      throw {
        status: 400,
        message: "Lesson ID is required",
      };
    }

    const { name } = data;

    let updateQuery = "UPDATE lesson SET ";
    const params = [];
    const fields = [];

    if (name !== undefined) {
      fields.push("lesson_name = ?");
      params.push(name);
    }
    if (data.class_room_id !== undefined || data.classroom_id !== undefined) {
      fields.push("class_room_id = ?");
      params.push(data.class_room_id !== undefined ? data.class_room_id : data.classroom_id);
    }
    if (data.content !== undefined) {
      fields.push("content = ?");
      params.push(data.content);
    }
    if (data.description !== undefined) {
      fields.push("description = ?");
      params.push(data.description);
    }
    if (data.topic_id !== undefined) {
      fields.push("topic_id = ?");
      params.push(data.topic_id);
    }
    if (data.image_location !== undefined) {
      fields.push("image_location = ?");
      params.push(data.image_location);
    }
    if (data.video_location !== undefined) {
      fields.push("video_location = ?");
      params.push(data.video_location);
    }
    if (data.difficulty_level !== undefined) {
      fields.push("difficulty_level = ?");
      params.push(data.difficulty_level);
    }
    if (data.order_number !== undefined) {
      fields.push("order_number = ?");
      params.push(data.order_number);
    }
    if (data.is_active !== undefined) {
      fields.push("is_active = ?");
      params.push(data.is_active);
    }

    if (fields.length === 0) {
      throw {
        status: 400,
        message: "No fields to update",
      };
    }

    fields.push("modified_date = NOW()");
    updateQuery += fields.join(", ") + " WHERE lesson_id = ?";
    params.push(lessonId);

    const [result] = await db.execute(updateQuery, params);

    if (result.affectedRows === 0) {
      throw {
        status: 404,
        message: "Lesson not found",
      };
    }

    return {
      id: lessonId,
      ...data,
      updated_at: new Date(),
    };
  } catch (err) {
    throw {
      status: err.status || 500,
      message: err.message || "Error updating lesson",
    };
  }
}

async function reorderLessons(topicId, lessons, userId) {
  await ensureLessonSchemaColumns();
  const actor = await access.actorFor(userId);
  await access.assertTopic(actor, topicId, true);
  if (!Array.isArray(lessons) || !lessons.length || lessons.length > 1000) throw { status: 400, message: 'Invalid lessons array' };
  const ids = new Set();
  for (const item of lessons) {
    const id = access.resourceId(item.lesson_id);
    if (ids.has(id) || !Number.isSafeInteger(item.order_number) || item.order_number < 0) throw { status: 400, message: 'Invalid lesson order' };
    ids.add(id);
    const lesson = await access.assertLesson(actor, id, true);
    if (Number(lesson.topic_id) !== Number(topicId)) throw { status: 400, message: 'Lesson is not in this topic' };
  }
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    for (const item of lessons) await connection.query('UPDATE lesson SET order_number = ?, modified_date = NOW() WHERE lesson_id = ? AND topic_id = ?', [item.order_number,item.lesson_id,topicId]);
    await connection.commit();
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
  return { topicId, updatedCount: lessons.length };
}

async function deleteLesson(lessonId, userId) {
  try {
    await ensureLessonSchemaColumns();
    await access.assertLesson(await access.actorFor(userId), lessonId, true);
    if (!lessonId) {
      throw {
        status: 400,
        message: "Lesson ID is required",
      };
    }

    const query = "DELETE FROM lesson WHERE lesson_id = ?";
    const [result] = await db.execute(query, [lessonId]);

    if (result.affectedRows === 0) {
      throw {
        status: 404,
        message: "Lesson not found",
      };
    }

    return {
      message: "Lesson deleted successfully",
      id: lessonId,
    };
  } catch (err) {
    throw {
      status: err.status || 500,
      message: err.message || "Error deleting lesson",
    };
  }
}

async function deleteLessonsByTopicId(topicId, userId) {
  try {
    await ensureLessonSchemaColumns();
    const actor = await access.actorFor(userId);
    await access.assertTopic(actor, topicId, true);
    const [lessons] = await db.query('SELECT lesson_id FROM lesson WHERE topic_id = ?', [topicId]);
    for (const lesson of lessons) await access.assertLesson(actor, lesson.lesson_id, true);

    if (!topicId) {
      throw {
        status: 400,
        message: "Topic ID is required",
      };
    }

    const query = "DELETE FROM lesson WHERE topic_id = ?";
    const [result] = await db.execute(query, [topicId]);

    return {
      message: "Lessons deleted successfully",
      topicId,
      deletedCount: result.affectedRows,
    };
  } catch (err) {
    throw {
      status: err.status || 500,
      message: err.message || "Error deleting lessons",
    };
  }
}

async function getLessonStatistics(classroomId, topicId, userId) {
  return { total: (await getLessons({ classroom_id: classroomId, topic_id: topicId, limit: 1 }, userId)).total };
}

module.exports = {
  ensureLessonSchemaColumns,
  createLesson,
  getLessons,
  getLessonById,
  getLessonsByTopicId,
  getLessonsByClassroomId,
  updateLesson,
  reorderLessons,
  deleteLesson,
  deleteLessonsByTopicId,
  getLessonStatistics,
};
