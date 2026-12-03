const { id: resourceId } = require('../services/examAccess.service');
const examService = require("../services/exam.services");
const practiceMedia = require('../services/practiceMedia.service');
const fs = require('fs');

// Create new exam
const createExam = async (req, res) => {
  try {
    const { name } = req.body;

    // Validation
    if (!name) {
      return res.status(400).json({
        success: false,
        error: "Exam name is required",
        message: "Tên bài kiểm tra là bắt buộc",
      });
    }

    const userId = req.user.user_id;
    const exam = await examService.createExam(req.body, userId);

    return res.status(201).json({
      success: true,
      data: exam,
      message: "Exam created successfully",
    });
  } catch (error) {
    console.error("Create exam error:", error);
    return res.status(error.status || 500).json({
      success: false,
      error: error.message,
      message: "Error creating exam",
    });
  }
};

// Get all exams with pagination and filtering
const getExams = async (req, res) => {
  try {
    const limit = (req.query.limit === undefined ? 20 : Number(req.query.limit));

    // Support both page-based and offset-based pagination for mobile compatibility
    let page;
    if (req.query.page) {
      page = resourceId(req.query.page);
    } else if (req.query.offset !== undefined) {
      // Convert offset -> page: page = floor(offset / limit) + 1
      const offset = (req.query.offset === undefined ? 0 : Number(req.query.offset));
      page = Math.floor(offset / limit) + 1;
    } else {
      page = 1;
    }

    const class_room_id = req.query.class_room_id
      ? resourceId(req.query.class_room_id)
      : null;
    const studentId = req.query.studentId || req.query.student_id;
    const exam_type = req.query.exam_type || req.query.type;
    const class_room_ids = req.query.class_room_ids;

    const result = await examService.getExams({
      limit,
      page,
      offset: req.query.page ? undefined : req.query.offset,
      class_room_id,
      studentId,
      exam_type,
      class_room_ids,
    }, req.user.user_id);

    const totalPages = Math.ceil(result.total / limit);

    return res.status(200).json({
      success: true,
      data: result.data,
      total: result.total,
      limit,
      page: result.page,
      totalPages,
      message: "Exams retrieved successfully",
    });
  } catch (error) {
    console.error("Get exams error:", error);
    return res.status(error.status || 500).json({
      success: false,
      error: error.message,
      message: "Error retrieving exams",
    });
  }
};

// Get exam by ID
const getExamById = async (req, res) => {
  try {
    const examId = resourceId(req.params.exam_id);

    if (!examId || isNaN(examId)) {
      return res.status(400).json({
        success: false,
        error: "Invalid exam ID",
        message: "ID bài kiểm tra không hợp lệ",
      });
    }

    const exam = await examService.getExamById(examId, req.user.user_id);

    return res.status(200).json({
      success: true,
      data: exam,
      message: "Exam retrieved successfully",
    });
  } catch (error) {
    if (error.message === "Exam not found") {
      return res.status(404).json({
        success: false,
        error: "Exam not found",
        message: "Không tìm thấy bài kiểm tra",
      });
    }

    console.error("Get exam error:", error);
    return res.status(error.status || 500).json({
      success: false,
      error: error.message,
      message: "Error retrieving exam",
    });
  }
};

// Get exams by classroom ID
const getExamsByClassroom = async (req, res) => {
  try {
    const classroomId = resourceId(req.params.classroom_id);
    const limit = (req.query.limit === undefined ? 10 : Number(req.query.limit));
    const offset = (req.query.offset === undefined ? 0 : Number(req.query.offset));

    if (!classroomId || isNaN(classroomId)) {
      return res.status(400).json({
        success: false,
        error: "Invalid classroom ID",
        message: "ID lớp học không hợp lệ",
      });
    }

    const result = await examService.getExams({
      class_room_id: classroomId,
      limit: (req.query.limit === undefined ? 1000 : Number(req.query.limit)),
      page: req.query.page ? resourceId(req.query.page) : 1,
    }, req.user.user_id);

    return res.status(200).json({
      success: true,
      data: result.data,
      total: result.total,
      limit: result.limit,
      offset: result.offset,
      message: "Exams retrieved successfully",
    });
  } catch (error) {
    console.error("Get exams by classroom error:", error);
    return res.status(error.status || 500).json({
      success: false,
      error: error.message,
      message: "Error retrieving exams",
    });
  }
};

// Get exams by creator ID
const getExamsByCreator = async (req, res) => {
  try {
    const creatorId = resourceId(req.params.creator_id);
    const limit = (req.query.limit === undefined ? 10 : Number(req.query.limit));
    const offset = (req.query.offset === undefined ? 0 : Number(req.query.offset));

    if (!creatorId || isNaN(creatorId)) {
      return res.status(400).json({
        success: false,
        error: "Invalid creator ID",
        message: "ID người tạo không hợp lệ",
      });
    }

    const result = await examService.getExamsByCreator(
      creatorId,
      limit,
      offset,
      req.user.user_id,
    );

    return res.status(200).json({
      success: true,
      data: result.data,
      total: result.total,
      limit: result.limit,
      offset: result.offset,
      message: "Exams retrieved successfully",
    });
  } catch (error) {
    console.error("Get exams by creator error:", error);
    return res.status(error.status || 500).json({
      success: false,
      error: error.message,
      message: "Error retrieving exams",
    });
  }
};

// Get exams by type
const getExamsByType = async (req, res) => {
  try {
    const examType = req.params.exam_type;
    const limit = (req.query.limit === undefined ? 10 : Number(req.query.limit));
    const offset = (req.query.offset === undefined ? 0 : Number(req.query.offset));

    if (!["MULTIPLE_CHOICE", "PRACTICAL"].includes(examType)) {
      return res.status(400).json({
        success: false,
        error: "Invalid exam type. Must be MULTIPLE_CHOICE or PRACTICAL",
        message: "Loại bài kiểm tra không hợp lệ",
      });
    }

    const result = await examService.getExamsByType(examType, limit, offset, req.user.user_id);

    return res.status(200).json({
      success: true,
      data: result.data,
      total: result.total,
      limit: result.limit,
      offset: result.offset,
      message: "Exams retrieved successfully",
    });
  } catch (error) {
    console.error("Get exams by type error:", error);
    return res.status(error.status || 500).json({
      success: false,
      error: error.message,
      message: "Error retrieving exams",
    });
  }
};

// Update exam
const updateExam = async (req, res) => {
  try {
    const examId = resourceId(req.params.exam_id);
    const updates = req.body;

    if (!examId || isNaN(examId)) {
      return res.status(400).json({
        success: false,
        error: "Invalid exam ID",
        message: "ID bài kiểm tra không hợp lệ",
      });
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({
        success: false,
        error: "No fields to update",
        message: "Không có trường nào để cập nhật",
      });
    }

    if (
      updates.exam_type &&
      !["MULTIPLE_CHOICE", "PRACTICAL"].includes(updates.exam_type)
    ) {
      return res.status(400).json({
        success: false,
        error: "Invalid exam type. Must be MULTIPLE_CHOICE or PRACTICAL",
        message: "Loại bài kiểm tra không hợp lệ",
      });
    }

    const exam = await examService.updateExam(examId, updates, req.user.user_id);

    return res.status(200).json({
      success: true,
      data: exam,
      message: "Exam updated successfully",
    });
  } catch (error) {
    if (error.message === "Exam not found") {
      return res.status(404).json({
        success: false,
        error: "Exam not found",
        message: "Không tìm thấy bài kiểm tra",
      });
    }

    console.error("Update exam error:", error);
    return res.status(error.status || 500).json({
      success: false,
      error: error.message,
      message: "Error updating exam",
    });
  }
};

// Delete exam
const deleteExam = async (req, res) => {
  try {
    const examId = resourceId(req.params.exam_id);

    if (!examId || isNaN(examId)) {
      return res.status(400).json({
        success: false,
        error: "Invalid exam ID",
        message: "ID bài kiểm tra không hợp lệ",
      });
    }

    await examService.deleteExam(examId, req.user.user_id);

    return res.status(200).json({
      success: true,
      data: { exam_id: examId },
      message: "Exam deleted successfully",
    });
  } catch (error) {
    if (error.message === "Exam not found") {
      return res.status(404).json({
        success: false,
        error: "Exam not found",
        message: "Không tìm thấy bài kiểm tra",
      });
    }

    console.error("Delete exam error:", error);
    return res.status(error.status || 500).json({
      success: false,
      error: error.message,
      message: "Error deleting exam",
    });
  }
};

// Delete exams by classroom ID

// Submit exam (student submits their answers)
const submitExam = async (req, res) => {
  try {
    const examId = resourceId(req.params.exam_id);
    const { student_id, score: _clientScore, answers, time_spent } = req.body;
    const tokenUserId = req.user?.user_id ? parseInt(req.user.user_id) : null;

    if (!examId || isNaN(examId)) {
      return res.status(400).json({
        success: false,
        error: "Invalid exam ID",
        message: "ID bài kiểm tra không hợp lệ",
      });
    }

    if (!tokenUserId || isNaN(tokenUserId)) {
      return res.status(401).json({
        success: false,
        error: "Unauthorized",
        message: "Không xác định được người dùng đăng nhập",
      });
    }

    if (student_id !== undefined && Number(student_id) !== tokenUserId) {
      return res.status(403).json({
        success: false,
        error: "student_id does not match authenticated user",
        message: "ID học sinh không khớp với tài khoản đăng nhập",
      });
    }

    const result = await examService.submitExam(
      examId,
      tokenUserId,
      answers,
      time_spent,
      req.body.requestId,
    );

    return res.status(201).json({
      success: true,
      data: result,
      message: "Exam submitted successfully",
    });
  } catch (error) {
    console.error("Submit exam error:", error);
    const status = error.status || 500;
    return res.status(status).json({
      success: false,
      error: error.message,
      message: status >= 500 ? "Error submitting exam" : error.message,
    });
  }
};

// Get exam results
const getExamResults = async (req, res) => {
  try {
    const examId = resourceId(req.params.exam_id);
    const studentId = req.query.student_id
      ? resourceId(req.query.student_id)
      : null;

    if (!examId || isNaN(examId)) {
      return res.status(400).json({
        success: false,
        error: "Invalid exam ID",
        message: "ID bài kiểm tra không hợp lệ",
      });
    }

    const results = await examService.getExamResults(examId, studentId, req.user.user_id);

    return res.status(200).json({
      success: true,
      data: results,
      message: "Exam results retrieved successfully",
    });
  } catch (error) {
    console.error("Get exam results error:", error);
    return res.status(error.status || 500).json({
      success: false,
      error: error.message,
      message: "Error retrieving exam results",
    });
  }
};

// Get exam statistics
const getExamStatistics = async (req, res) => {
  try {
    const classroomId = req.query.classroom_id
      ? resourceId(req.query.classroom_id)
      : null;
    const examType = req.query.exam_type || null;

    const stats = await examService.getExamStatistics(classroomId, examType, req.user.user_id);

    return res.status(200).json({
      success: true,
      data: stats,
      message: "Exam statistics retrieved successfully",
    });
  } catch (error) {
    console.error("Get exam statistics error:", error);
    return res.status(error.status || 500).json({
      success: false,
      error: error.message,
      message: "Error retrieving exam statistics",
    });
  }
};

// Get student exam attempts
const getStudentExamAttempts = async (req, res) => {
  try {
    const studentId = resourceId(req.params.student_id);
    const limit = (req.query.limit === undefined ? 10 : Number(req.query.limit));
    const offset = (req.query.offset === undefined ? 0 : Number(req.query.offset));

    if (!studentId || isNaN(studentId)) {
      return res.status(400).json({
        success: false,
        error: "Invalid student ID",
        message: "ID học sinh không hợp lệ",
      });
    }

    const result = await examService.getStudentExamAttempts(
      studentId,
      limit,
      offset,
      req.user.user_id,
    );

    return res.status(200).json({
      success: true,
      data: result.data,
      total: result.total,
      limit: result.limit,
      offset: result.offset,
      message: "Student exam attempts retrieved successfully",
    });
  } catch (error) {
    console.error("Get student exam attempts error:", error);
    return res.status(error.status || 500).json({
      success: false,
      error: error.message,
      message: "Error retrieving student exam attempts",
    });
  }
};

const submitPracticeExam = async (req, res) => {
  try {
    const result = await practiceMedia.submit(req.user.user_id, req.body, req.files);
    res.json(result);
  } catch (error) {
    res.status(error.status || 503).json({ success: false, message: error.status ? error.message : 'Không thể lưu video. Vui lòng thử lại.' });
  } finally {
    await Promise.all((req.files || []).map(file => fs.promises.unlink(file.path).catch(() => {})));
  }
};

const getPracticeSubmission = async (req, res) => {
  try {
    const examId = resourceId(req.params.examId);
    const studentId = resourceId(req.params.studentId);
    if (!examId || !studentId) {
      return res
        .status(400)
        .json({ success: false, message: "Missing examId or studentId" });
    }

    const data = await examService.getPracticeSubmission(examId, studentId, req.user.user_id);
    return res.json({ success: true, data });
  } catch (error) {
    console.error("Get practice submission error:", error);
    return res.status(error.status || 500).json({ success: false, message: error.message });
  }
};

const markPracticeExam = async (req, res) => {
  try {
    const { examId, userId, score, details } = req.body;
    if (!examId || !userId) {
      return res.status(400).json({ success: false, message: "Missing param" });
    }

    const data = await examService.markPracticeExam(examId, userId, score, details, req.user.user_id, req.body.attemptId);
    return res.json({ success: true, data, message: "Marked successfully" });
  } catch (error) {
    console.error("Mark practice exam error:", error);
    return res.status(error.status || 500).json({ success: false, message: error.message });
  }
};

const getAllPracticalSubmissions = async (req, res) => {
  try {
    const submissions = await examService.getAllPracticalSubmissions({}, req.user.user_id);
    return res.json({ success: true, data: submissions });
  } catch (error) {
    console.error("Get all submissions error:", error);
    return res.status(error.status || 500).json({ success: false, message: error.message });
  }
};

// GET /:exam_id/review/:student_id - Xem chi tiết bài làm
const getStudentExamReview = async (req, res) => {
  try {
    const examId = resourceId(req.params.exam_id);
    const studentId = resourceId(req.params.student_id);

    if (!examId || !studentId) {
      return res.status(400).json({ error: "examId and studentId are required" });
    }

    const result = await examService.getStudentExamReview(examId, studentId, req.user.user_id);
    return res.status(200).json({ success: true, data: result });
  } catch (error) {
    const status = error.status || 500;
    return res.status(status).json({ error: error.message });
  }
};

module.exports = {
  createExam,
  getExams,
  getAllPracticalSubmissions,
  getExamById,
  getExamsByClassroom,
  getExamsByCreator,
  getExamsByType,
  updateExam,
  deleteExam,
  submitExam,
  getExamResults,
  getExamStatistics,
  getStudentExamAttempts,
  getStudentExamReview,
  submitPracticeExam,
  getPracticeSubmission,
  markPracticeExam,
};
