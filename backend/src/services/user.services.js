const administration = require("./userAdministration.service");
const history = require("./userLearningHistory.service");
const directory = require("./userDirectory.service");

async function createTeacher(payload, createdBy, actorId) { return directory.create(payload, actorId, 'TEACHER'); }

async function getTeachers(query, actorId) { const { users, meta } = await directory.list(query, actorId, 'TEACHER'); return { teachers: users, meta }; }

async function getTeacherById(id, actorId) { return directory.detail(id, actorId, 'TEACHER'); }

async function updateTeacher(id, body, modifiedBy, actorId) { return directory.update(id, body, actorId, 'TEACHER'); }

async function deleteTeacher(id, modifiedBy, actorId) { return directory.remove(id, actorId, 'TEACHER'); }

async function createStudent(payload, createdBy, options = {}) { return directory.create(payload, options.actorUserId, 'STUDENT'); }

async function getStudents(query, actorId) { const { users, meta } = await directory.list(query, actorId, 'STUDENT'); return { students: users, meta }; }

async function getStudentById(id, actorId) { return directory.detail(id, actorId, 'STUDENT'); }

async function updateStudent(id, body, modifiedBy, actorId) { return directory.update(id, body, actorId, 'STUDENT'); }

async function deleteStudent(id, modifiedBy, actorId) { return directory.remove(id, actorId, 'STUDENT'); }

async function deleteUser(id, modifiedBy, actorId, self = false) { return directory.remove(id, actorId, undefined, self); }

async function viewLesson(studentId, lessonId) { return history.record(studentId, lessonId, 'lesson'); }

async function viewVocabulary(studentId, vocabularyId) { return history.record(studentId, vocabularyId, 'vocabulary'); }

async function getStudentLearningProgress(studentId, viewerId) { return history.progress(studentId, viewerId); }

async function getUsers(query, actorId) { return directory.list(query, actorId); }

async function getUserById(id, { includeDeleted = false } = {}, actorId) { return { user: await directory.detail(id, actorId, undefined, includeDeleted) }; }

async function createUser(payload, createdBy, actorId) { return directory.create(payload, actorId); }

async function updateUser(id, body, modifiedBy, actorId) { return { user: await directory.update(id, body, actorId) }; }

async function changeUserRole(userId, roleCode, modifiedBy, actorId) { return administration.changeRole(userId, roleCode, actorId); }

async function bulkCreateStudents(rows, createdBy, options = {}) {
  if (!Array.isArray(rows) || rows.length === 0) {
    const err = new Error("Students must be a non-empty array");
    err.status = 400;
    throw err;
  }

  const maxRows = 500;
  if (rows.length > maxRows) {
    const err = new Error(`Cannot import more than ${maxRows} students at once`);
    err.status = 400;
    throw err;
  }

  const results = [];
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index] || {};
    try {
      const created = await createStudent(row, createdBy, options);
      results.push({
        row: index + 1,
        success: true,
        userId: created.userId,
        email: row.email || null,
        message: created.message,
      });
    } catch (error) {
      results.push({
        row: index + 1,
        success: false,
        email: row.email || null,
        message: error.message || "Could not create student",
        status: error.status || 500,
      });
    }
  }

  const successCount = results.filter((r) => r.success).length;
  return {
    total: rows.length,
    successCount,
    failureCount: rows.length - successCount,
    results,
  };
}

module.exports = {
  resetUserPassword: administration.resetPassword,
  createTeacher,
  getTeachers,
  getTeacherById,
  updateTeacher,
  deleteTeacher,
  createStudent,
  getStudents,
  getStudentById,
  updateStudent,
  deleteStudent,
  deleteUser,
  viewLesson,
  viewVocabulary,
  getStudentLearningProgress,
  getUsers,
  getUserById,
  createUser,
  updateUser,
  changeUserRole,
  bulkCreateStudents,
};
