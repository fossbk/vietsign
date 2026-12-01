const db = require("../../../db");
const access = require("./teachingAccess.service");

let topicVocabularySchemaPromise;

async function ensureClassroomTopicSchema() {
  return access.ensureClassroomTopicSchema();
}

async function ensureTopicVocabularySchema() {
  if (!topicVocabularySchemaPromise) {
    topicVocabularySchemaPromise = (async () => {
      await db.execute(`
        CREATE TABLE IF NOT EXISTS topic_vocabulary (
          topic_vocabulary_id BIGINT NOT NULL AUTO_INCREMENT,
          topic_id BIGINT NOT NULL,
          vocabulary_id BIGINT NOT NULL,
          added_by BIGINT DEFAULT NULL,
          added_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (topic_vocabulary_id),
          UNIQUE KEY uq_topic_vocabulary (topic_id, vocabulary_id),
          KEY idx_topic_vocabulary_vocabulary (vocabulary_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
      `);

      await db.execute(`
        INSERT INTO topic_vocabulary (topic_id, vocabulary_id, added_by)
        SELECT topic_id, vocabulary_id, created_id
        FROM vocabulary
        WHERE topic_id IS NOT NULL AND status = 'APPROVED'
        ON DUPLICATE KEY UPDATE topic_id = VALUES(topic_id)
      `);
    })().catch((error) => {
      topicVocabularySchemaPromise = null;
      throw error;
    });
  }

  return topicVocabularySchemaPromise;
}

async function isGlobalAdmin(userId) {
  return (await access.actorFor(userId)).global;
}

async function assertCanManageClassroom(userId, classroomId) {
  return access.assertClassroom(await access.actorFor(userId), classroomId, true);
}

async function assertCanViewClassroom(userId, classroomId) {
  return access.assertClassroom(await access.actorFor(userId), classroomId);
}

async function assertCanManageTopic(userId, topicId) {
  return access.assertTopic(await access.actorFor(userId), topicId, true);
}

async function createTopic(
  name,
  imageLocation,
  description,
  creatorId,
  isCommon,
) {
  try {
    await ensureClassroomTopicSchema();
    if (!name) {
      throw {
        status: 400,
        message: "Topic name is required",
      };
    }

    const query = `
      INSERT INTO topic (content, class_room_id, image_location, description, created_id, is_private, created_date, modified_date)
      VALUES (?, NULL, ?, ?, ?, ?, NOW(), NOW())
    `;

    const [result] = await db.execute(query, [
      name,
      imageLocation || null,
      description || null,
      creatorId || null,
      isCommon ? 0 : 1, // is_private is bit(1), if common then is_private=0
    ]);

    return {
      id: result.insertId,
      name,
      classroom_id: null,
      image_location: imageLocation,
      description,
      creator_id: creatorId,
      is_common: isCommon ? 1 : 0,
      created_at: new Date(),
    };
  } catch (err) {
    throw {
      status: err.status || 500,
      message: err.message || "Error creating topic",
    };
  }
}

async function getTopics(limit, offset, classroomId, creatorId, isCommon, viewerId, searchName) {
  await Promise.all([ensureClassroomTopicSchema(), ensureTopicVocabularySchema()]);
  const actor = await access.actorFor(viewerId);
  if (classroomId) await access.assertClassroom(actor, classroomId);
  const scope = access.topicScope(actor);
  let where = ' WHERE ' + scope.sql;
  const params = [...scope.params];
  if (classroomId) {
    where += ' AND (t.class_room_id = ? OR EXISTS (SELECT 1 FROM classroom_topic ct WHERE ct.topic_id = t.topic_id AND ct.classroom_id = ? AND ct.is_active = 1))';
    params.push(classroomId, classroomId);
  }
  if (creatorId) { where += ' AND t.created_id = ?'; params.push(creatorId); }
  if (isCommon !== null && isCommon !== undefined) { where += ' AND t.is_private = ?'; params.push(isCommon ? 0 : 1); }
  if (searchName) { where += ' AND t.content LIKE ?'; params.push('%' + searchName + '%'); }
  limit = Math.min(10000, Math.max(1, Number.parseInt(limit) || 20));
  offset = Math.max(0, Number.parseInt(offset) || 0);
  const [[count]] = await db.query('SELECT COUNT(*) AS total FROM topic t' + where, params);
  const [data] = await db.query(`SELECT t.topic_id AS id, t.content AS name, t.class_room_id AS classroom_id,
    t.image_location, t.description, t.created_id AS creator_id, t.is_private+0 AS is_private,
    (SELECT COUNT(*) FROM topic_vocabulary tv JOIN vocabulary v ON v.vocabulary_id = tv.vocabulary_id WHERE tv.topic_id = t.topic_id AND v.status = 'APPROVED') AS vocabulary_count
    FROM topic t ${where} ORDER BY t.topic_id LIMIT ? OFFSET ?`, [...params, limit, offset]);
  return { data, total: count.total, limit, offset };
}

async function getTopicById(topicId, viewerId) {
  try {
    await access.assertTopic(await access.actorFor(viewerId), topicId);
    if (!topicId) {
      throw {
        status: 400,
        message: "Topic ID is required",
      };
    }

    const query =
      "SELECT topic_id as id, content as name, class_room_id as classroom_id, description, image_location FROM topic WHERE topic_id = ?";
    const [results] = await db.execute(query, [topicId]);

    if (results.length === 0) {
      throw {
        status: 404,
        message: "Topic not found",
      };
    }

    return results[0];
  } catch (err) {
    throw {
      status: err.status || 500,
      message: err.message || "Error fetching topic",
    };
  }
}

async function getTopicsByClassroom(classroomId, limit, offset, viewerId) {
  return getTopics(limit, offset, classroomId, null, null, viewerId);
}

async function getTopicsByOwner(userId, limit = 1000, offset = 0) {
  try {
    await Promise.all([
      ensureClassroomTopicSchema(),
      ensureTopicVocabularySchema(),
    ]);
    const admin = await isGlobalAdmin(userId);
    const ownerClause = admin
      ? ""
      : "AND (t.created_id = ? OR (t.created_id IS NULL AND t.created_by = u.email))";
    const params = admin ? [] : [userId, userId];

    const [countRows] = await db.execute(
      `SELECT COUNT(*) as count
       FROM topic t
       LEFT JOIN \`user\` u ON u.user_id = ?
       WHERE COALESCE(t.is_active, 1) = 1 ${ownerClause}`,
      admin ? [userId] : params,
    );

    const [data] = await db.execute(
      `SELECT t.topic_id as id, t.content as name, t.description,
              t.image_location, t.created_id as creator_id,
              COUNT(DISTINCT ct.classroom_id) as classroom_count,
              (SELECT COUNT(*)
               FROM topic_vocabulary tv
               INNER JOIN vocabulary v ON v.vocabulary_id = tv.vocabulary_id
               WHERE tv.topic_id = t.topic_id AND v.status = 'APPROVED') as vocabulary_count
       FROM topic t
       LEFT JOIN \`user\` u ON u.user_id = ?
       LEFT JOIN classroom_topic ct
         ON ct.topic_id = t.topic_id AND ct.is_active = 1
       WHERE COALESCE(t.is_active, 1) = 1 ${ownerClause}
       GROUP BY t.topic_id, t.content, t.description, t.image_location, t.created_id
       ORDER BY t.modified_date DESC, t.topic_id DESC
       LIMIT ${parseInt(limit)} OFFSET ${parseInt(offset)}`,
      admin ? [userId] : params,
    );

    return { data, total: countRows[0]?.count || 0, limit, offset };
  } catch (err) {
    throw { status: err.status || 500, message: err.message || "Error fetching owned topics" };
  }
}

async function getAvailableTopicsForClassroom(userId, classroomId) {
  await assertCanManageClassroom(userId, classroomId);
  const actor = await access.actorFor(userId);
  const topics = await getTopics(10000, 0, null, null, null, userId);
  const [assigned] = await db.query('SELECT topic_id FROM classroom_topic WHERE classroom_id = ? AND is_active = 1', [classroomId]);
  const ids = new Set(assigned.map(row => Number(row.topic_id)));
  const owned = new Set((await getTopicsByOwner(userId)).data.map(row => Number(row.id)));
  return topics.data.filter(topic => !ids.has(Number(topic.id)) && (actor.global || owned.has(Number(topic.id)) || Number(topic.is_private) === 0));
}

async function assignTopicsToClassroom(userId, classroomId, topicIds) {
  await ensureClassroomTopicSchema();
  const actor = await access.actorFor(userId);
  await access.assertClassroom(actor, classroomId, true);
  if (!Array.isArray(topicIds) || !topicIds.length || topicIds.length > 500) throw { status: 400, message: 'Select 1 to 500 topics' };
  const ids = [...new Set(topicIds.map(access.resourceId))];
  for (const id of ids) {
    await access.assertTopic(actor, id);
    const [[topic]] = await db.query('SELECT is_private+0 AS private FROM topic WHERE topic_id = ?', [id]);
    if (topic.private) await access.assertTopic(actor, id, true);
  }
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    for (const id of ids) await connection.query(`INSERT INTO classroom_topic (classroom_id,topic_id,assigned_by,is_active)
      VALUES (?,?,?,1) ON DUPLICATE KEY UPDATE assigned_by=VALUES(assigned_by),assigned_at=NOW(),is_active=1`, [classroomId,id,userId]);
    await connection.commit();
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
  return getTopicsByClassroom(classroomId, 10000, 0, userId);
}

async function removeTopicFromClassroom(userId, classroomId, topicId) {
  let connection;
  try {
    await ensureClassroomTopicSchema();
    await assertCanManageClassroom(userId, classroomId);
    topicId = access.resourceId(topicId);
    connection = await db.getConnection();
    await connection.beginTransaction();
    const [result] = await connection.execute(
      "DELETE FROM classroom_topic WHERE classroom_id = ? AND topic_id = ?",
      [classroomId, topicId],
    );
    const [legacy] = await connection.execute(
      "UPDATE topic SET class_room_id = NULL WHERE topic_id = ? AND class_room_id = ?",
      [topicId, classroomId],
    );
    if (result.affectedRows + legacy.affectedRows === 0) {
      throw { status: 404, message: "Chủ đề chưa được gán vào lớp này" };
    }
    await connection.commit();
    return { classroom_id: classroomId, topic_id: topicId };
  } catch (err) {
    if (connection) await connection.rollback();
    throw { status: err.status || 500, message: err.message || "Error removing topic" };
  } finally {
    if (connection) connection.release();
  }
}

async function getTopicVocabularies(topicId, viewerId) {
  try {
    await access.assertTopic(await access.actorFor(viewerId), topicId);
    await ensureTopicVocabularySchema();
    const [rows] = await db.execute(
      `SELECT v.vocabulary_id as id, v.content as word,
              v.description, v.vocabulary_type, v.status,
              (SELECT vi.image_location
               FROM vocabulary_image vi
               WHERE vi.vocabulary_id = v.vocabulary_id
               ORDER BY vi.is_primary DESC, vi.vocabulary_image_id ASC
               LIMIT 1) as image_url,
              (SELECT vv.video_location
               FROM vocabulary_video vv
               WHERE vv.vocabulary_id = v.vocabulary_id
               ORDER BY vv.is_primary DESC, vv.vocabulary_video_id ASC
               LIMIT 1) as video_url
       FROM topic_vocabulary tv
       INNER JOIN vocabulary v ON v.vocabulary_id = tv.vocabulary_id
       WHERE tv.topic_id = ? AND v.status = 'APPROVED'
       ORDER BY tv.added_at ASC, v.content ASC`,
      [topicId],
    );
    return rows;
  } catch (err) {
    throw {
      status: err.status || 500,
      message: err.message || "Error fetching topic vocabularies",
    };
  }
}

async function replaceTopicVocabularies(userId, topicId, vocabularyIds) {
  let connection;
  try {
    await ensureTopicVocabularySchema();
    await assertCanManageTopic(userId, topicId);

    if (!Array.isArray(vocabularyIds) || vocabularyIds.length > 1000) {
      throw { status: 400, message: "Invalid vocabulary list" };
    }
    const ids = [...new Set(vocabularyIds.map(access.resourceId))];
    const actor = await access.actorFor(userId);
    if (ids.length && !actor.global) {
      const scope = access.topicScope(actor, 'access_topic');
      const [allowed] = await db.query(`SELECT v.vocabulary_id FROM vocabulary v
        WHERE v.vocabulary_id IN (${ids.map(() => '?').join(',')}) AND (
          v.created_id = ? OR (v.is_private = 0 AND v.topic_id IS NULL) OR EXISTS (
            SELECT 1 FROM topic_vocabulary tv JOIN topic access_topic ON access_topic.topic_id = tv.topic_id
            WHERE tv.vocabulary_id = v.vocabulary_id AND ${scope.sql}))`, [...ids, actor.id, ...scope.params]);
      if (allowed.length !== ids.length) throw { status: 403, message: "Vocabulary is not accessible" };
    }
    connection = await db.getConnection();
    await connection.beginTransaction();

    if (ids.length > 0) {
      const placeholders = ids.map(() => "?").join(",");
      const [validRows] = await connection.execute(
        `SELECT vocabulary_id
         FROM vocabulary
         WHERE vocabulary_id IN (${placeholders}) AND status = 'APPROVED'`,
        ids,
      );
      if (validRows.length !== ids.length) {
        throw {
          status: 400,
          message: "Một số từ vựng không tồn tại hoặc chưa được duyệt",
        };
      }
    }

    await connection.execute(
      "DELETE FROM topic_vocabulary WHERE topic_id = ?",
      [topicId],
    );

    for (const vocabularyId of ids) {
      await connection.execute(
        `INSERT INTO topic_vocabulary (topic_id, vocabulary_id, added_by)
         VALUES (?, ?, ?)`,
        [topicId, vocabularyId, userId],
      );
    }

    await connection.commit();
    return getTopicVocabularies(topicId, userId);
  } catch (err) {
    if (connection) await connection.rollback();
    throw {
      status: err.status || 500,
      message: err.message || "Error updating topic vocabularies",
    };
  } finally {
    if (connection) connection.release();
  }
}

async function getTopicsByCreator(creatorId, limit, offset, viewerId) {
  return getTopics(limit, offset, null, creatorId, null, viewerId);
}

async function searchTopicsByName(name, limit, offset, viewerId) {
  return getTopics(limit, offset, null, null, null, viewerId, name);
}

async function updateTopic(topicId, updates, userId) {
  try {
    await assertCanManageTopic(userId, topicId);
    if (!topicId) {
      throw {
        status: 400,
        message: "Topic ID is required",
      };
    }

    if (Object.keys(updates).length === 0) {
      throw {
        status: 400,
        message: "No fields to update",
      };
    }

    let query = "UPDATE topic SET ";
    const params = [];
    const fields = [];

    if (updates.name !== undefined) {
      fields.push("content = ?");
      params.push(updates.name);
    }

    if (updates.description !== undefined) {
      fields.push("description = ?");
      params.push(updates.description);
    }

    if (updates.image_location !== undefined) {
      fields.push("image_location = ?");
      params.push(updates.image_location);
    }

    if (updates.is_common !== undefined) {
      fields.push("is_private = ?");
      params.push(updates.is_common ? 0 : 1);
    }

    if (fields.length === 0) {
      throw {
        status: 400,
        message: "No valid fields to update",
      };
    }

    fields.push("modified_date = NOW()");
    query += fields.join(", ") + " WHERE topic_id = ?";
    params.push(topicId);

    const [result] = await db.execute(query, params);

    if (result.affectedRows === 0) {
      throw {
        status: 404,
        message: "Topic not found",
      };
    }

    return {
      id: topicId,
      ...updates,
      updated_at: new Date(),
    };
  } catch (err) {
    throw {
      status: err.status || 500,
      message: err.message || "Error updating topic",
    };
  }
}

async function deleteTopic(topicId, userId) {
  try {
    await Promise.all([
      ensureClassroomTopicSchema(),
      ensureTopicVocabularySchema(),
    ]);
    await assertCanManageTopic(userId, topicId);
    if (!topicId) {
      throw {
        status: 400,
        message: "Topic ID is required",
      };
    }

    await db.execute("DELETE FROM classroom_topic WHERE topic_id = ?", [topicId]);
    await db.execute("DELETE FROM topic_vocabulary WHERE topic_id = ?", [topicId]);
    const query = "UPDATE topic SET is_active = 0, modified_date = NOW() WHERE topic_id = ?";
    const [result] = await db.execute(query, [topicId]);

    if (result.affectedRows === 0) {
      throw {
        status: 404,
        message: "Topic not found",
      };
    }

    return {
      message: "Topic deleted successfully",
      id: topicId,
    };
  } catch (err) {
    throw {
      status: err.status || 500,
      message: err.message || "Error deleting topic",
    };
  }
}

async function deleteTopicsByClassroom(classroomId) {
  try {
    if (!classroomId) {
      throw {
        status: 400,
        message: "Classroom ID is required",
      };
    }

    const query = "DELETE FROM topic WHERE class_room_id = ?";
    const [result] = await db.execute(query, [classroomId]);

    return {
      message: "Topics deleted successfully",
      classroom_id: classroomId,
      deletedCount: result.affectedRows,
    };
  } catch (err) {
    throw {
      status: err.status || 500,
      message: err.message || "Error deleting topics",
    };
  }
}

async function getTopicStatistics(classroomId, viewerId) {
  const result = await getTopics(1, 0, classroomId, null, null, viewerId);
  return { total: result.total };
}

module.exports = {
  assertCanManageClassroom,
  assertCanViewClassroom,
  ensureTopicVocabularySchema,
  createTopic,
  getTopics,
  getTopicById,
  getTopicsByClassroom,
  getTopicsByCreator,
  getTopicsByOwner,
  getAvailableTopicsForClassroom,
  assignTopicsToClassroom,
  removeTopicFromClassroom,
  getTopicVocabularies,
  replaceTopicVocabularies,
  searchTopicsByName,
  updateTopic,
  deleteTopic,
  deleteTopicsByClassroom,
  getTopicStatistics,
};
