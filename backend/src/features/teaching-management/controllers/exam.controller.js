const { id: resourceId } = require('../services/examAccess.service');
const examService = require("../services/exam.services");
const aiPracticeService = require("../../ai-practice/services/aiPractice.service");
const fs = require("fs");
const path = require("path");
const { minioClient, bucketName } = require("../../../utils/minio");

/**
 * Exam Management Controller
 * Handles HTTP requests for exam management and submission operations
 */

const normalizePracticeAiResult = (modelCode, result) => ({
  model_code: modelCode,
  status: "SUCCESS",
  attempt_id: result?.attempt_id || null,
  target_text: result?.target_text || null,
  predicted_label: result?.predicted_label ?? result?.label_id ?? null,
  action_name: result?.action_name || result?.label_name || null,
  label_name: result?.label_name || result?.action_name || null,
  confidence: result?.confidence ?? null,
  is_match:
    typeof result?.is_match === "boolean"
      ? result.is_match
      : result?.is_match === 1
        ? true
        : result?.is_match === 0
          ? false
          : null,
  top_k: Array.isArray(result?.top_k) ? result.top_k : undefined,
  error_message: null,
});

const normalizePracticeAiError = (modelCode, error) => ({
  model_code: modelCode,
  status: "FAILED",
  attempt_id: null,
  target_text: null,
  predicted_label: null,
  action_name: null,
  label_name: null,
  confidence: null,
  is_match: null,
  error_message: error?.message || "AI grading failed",
});

const normalizePracticeAiPending = (modelCode) => ({
  model_code: modelCode,
  status: "PENDING",
  attempt_id: null,
  target_text: null,
  predicted_label: null,
  action_name: null,
  label_name: null,
  confidence: null,
  is_match: null,
  error_message: null,
});

const withTimeout = (promise, timeoutMs, timeoutMessage) => {
  let timeoutId;
  const timeoutPromise = new Promise((_, reject) => {
    timeoutId = setTimeout(() => {
      const error = new Error(timeoutMessage);
      error.code = "AI_GRADING_TIMEOUT";
      reject(error);
    }, timeoutMs);
  });

  return Promise.race([promise, timeoutPromise]).finally(() => {
    clearTimeout(timeoutId);
  });
};

const gradePracticeVideoWithAi = async ({
  examId,
  userId,
  attemptId,
  vocabularyId,
  file,
}) => {
  let questionMeta = { targetText: null, topicId: null };
  try {
    questionMeta = await examService.getPracticeQuestionMeta(examId, vocabularyId);
  } catch (error) {
    console.error("[practice-ai-grading] Could not load question metadata:", error);
  }

  const aiTargetText = questionMeta.targetText || null;
  const aiTopicId = questionMeta.topicId || null;
  const timeoutMs = Number(process.env.PRACTICE_AI_GRADING_TIMEOUT_MS || 45000);

  const aiResults = [];

  try {
    const model1Result = await withTimeout(
      aiPracticeService.predictAndSave({
        userId: Number(userId),
        file,
        targetText: aiTargetText,
        mode: "match",
        vocabularyId: Number(vocabularyId),
        topicId: aiTopicId,
        modelCode: "model1",
      }),
      timeoutMs,
      "Model1 grading timed out",
    );
    aiResults.push(normalizePracticeAiResult("model1", model1Result));
  } catch (aiError) {
    console.error("[practice-ai-grading] Model1 grading failed:", aiError);
    aiResults.push(normalizePracticeAiError("model1", aiError));
  }

  try {
    const model3Prediction = await withTimeout(
      aiPracticeService.predictModel3({ file }),
      timeoutMs,
      "Model3 grading timed out",
    );
    const model3Saved = await aiPracticeService.saveModel3Attempt({
      userId: Number(userId),
      result: model3Prediction,
      targetText: aiTargetText,
      mode: "match",
      vocabularyId: Number(vocabularyId),
      topicId: aiTopicId,
    });
    aiResults.push(
      normalizePracticeAiResult("model3", {
        ...model3Prediction,
        ...model3Saved,
      }),
    );
  } catch (aiError) {
    console.error("[practice-ai-grading] Model3 grading failed:", aiError);
    aiResults.push(normalizePracticeAiError("model3", aiError));
  }

  try {
    await examService.savePracticeAiResult(
      examId,
      userId,
      attemptId,
      vocabularyId,
      aiResults,
    );
  } catch (error) {
    console.error("[practice-ai-grading] Could not save AI result:", error);
  }

  return aiResults;
};

const removeTemporaryFile = async (filePath) => {
  if (!filePath) return;
  try {
    await fs.promises.unlink(filePath);
  } catch {
    // The file may already have been removed by cleanup.
  }
};

const processPracticeAiJob = async (job) => {
  try {
    const buffer = await fs.promises.readFile(job.file.path);
    await gradePracticeVideoWithAi({
      ...job,
      file: { ...job.file, buffer },
    });
  } catch (error) {
    console.error("[practice-ai-grading] Queued job failed:", error);
    try {
      await examService.savePracticeAiResult(
        job.examId,
        job.userId,
        job.attemptId,
        job.vocabularyId,
        [
          normalizePracticeAiError("model1", error),
          normalizePracticeAiError("model3", error),
        ],
      );
    } catch (saveError) {
      console.error("[practice-ai-grading] Could not save queued job failure:", saveError);
    }
  } finally {
    await removeTemporaryFile(job.file.path);
  }
};

let practiceAiQueue = Promise.resolve();

const enqueuePracticeAiJob = (job) => {
  practiceAiQueue = practiceAiQueue.then(() => processPracticeAiJob(job));
};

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
  let aiGradingJobs = [];
  try {
    // Bug fix: always take userId from the JWT token (not req.body) for security + correctness
    const userId = req.user?.user_id ? String(req.user.user_id) : null;
    const { examId, vocabularyIds } = req.body;

    if (!userId) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }
    if (!examId) {
      return res.status(400).json({ success: false, message: "examId is required" });
    }
    if (!req.files || req.files.length === 0) {
      return res
        .status(400)
        .json({ success: false, message: "No videos uploaded" });
    }

    // vocabularyIds can be sent as a repeated form field (one per video, in order)
    // Accepted formats:
    //   FormData: vocabularyIds[]=42&vocabularyIds[]=55
    //   FormData: vocabularyIds=42,55
    //   FormData: vocabularyIds=42  (single value, still works)
    let vocabIdList = [];
    if (vocabularyIds) {
      vocabIdList = Array.isArray(vocabularyIds)
        ? vocabularyIds.map(String)
        : String(vocabularyIds).split(",").map((v) => v.trim());
    }

    console.log(
      `[submitPracticeExam] examId=${examId} userId=${userId} files=${req.files.length} vocabIds=[${vocabIdList}]`,
    );

    // Create attempt
    const attempt = await examService.createPracticeAttempt(examId, userId);

    const results = [];
    const skipped = [];
    const aiGradingJobs = [];

    for (let i = 0; i < req.files.length; i++) {
      const file = req.files[i];

      // Primary: use explicit vocabularyIds field; fallback: parse from filename
      // Filename convention: <prefix>-<prefix>-<prefix>-<vocabularyId>.<ext>
      let vocabularyId = (vocabIdList[i] && vocabIdList[i] !== "" && vocabIdList[i] !== "null")
        ? vocabIdList[i]
        : null;

      if (!vocabularyId) {
        const parts = file.originalname.split("-");
        if (parts.length >= 4) {
          const parsed = parts[3].replace(/\.[^.]+$/, "").trim();
          if (parsed && !isNaN(parseInt(parsed, 10))) {
            vocabularyId = parsed;
          }
        }
      }

      if (!vocabularyId) {
        console.warn(
          `[submitPracticeExam] Cannot determine vocabularyId for file[${i}]: "${file.originalname}". Skipping DB save but still uploading.`,
        );
        // Still upload to MinIO so the video is not lost, but skip the DB mapping
        const rawExt = path.extname(file.originalname);
        const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
        const filename = uniqueSuffix + rawExt;
        await minioClient.putObject(
          bucketName,
          filename,
          fs.createReadStream(file.path),
          file.size,
          { "Content-Type": file.mimetype },
        );
        const minioPath = `${process.env.MINIO_PUBLIC_URL || "http://localhost:9000"}/${bucketName}/${filename}`;
        skipped.push({ index: i, filename: file.originalname, minioPath });
        results.push(minioPath);
        await removeTemporaryFile(file.path);
        continue;
      }

      const rawExt = path.extname(file.originalname);
      const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
      const filename = uniqueSuffix + rawExt;

      await minioClient.putObject(
        bucketName,
        filename,
        fs.createReadStream(file.path),
        file.size,
        { "Content-Type": file.mimetype },
      );

      const minioPath = `${process.env.MINIO_PUBLIC_URL || "http://localhost:9000"}/${bucketName}/${filename}`;

      await examService.savePracticeQuestionVideo(
        examId,
        userId,
        attempt.attemptId,
        vocabularyId,
        minioPath,
      );

      await examService.savePracticeAiResult(
        examId,
        userId,
        attempt.attemptId,
        vocabularyId,
        [
          normalizePracticeAiPending("model1"),
          normalizePracticeAiPending("model3"),
        ],
      );

      aiGradingJobs.push({
        examId,
        userId,
        attemptId: attempt.attemptId,
        vocabularyId,
        file,
      });
      results.push(minioPath);
    }

    aiGradingJobs.forEach(enqueuePracticeAiJob);

    if (skipped.length > 0) {
      console.warn(
        `[submitPracticeExam] ${skipped.length} file(s) uploaded to MinIO but NOT saved to DB due to missing vocabularyId:`,
        skipped,
      );
    }

    res.json({
      success: true,
      videos: results,
      attemptId: attempt.attemptId,
      ...(skipped.length > 0 && {
        warning: `${skipped.length} video(s) uploaded but could not be linked to questions (missing vocabularyId). Provide vocabularyIds in the request.`,
        skipped: skipped.map((s) => s.index),
      }),
    });
  } catch (error) {
    console.error("Submit practice error:", error);
    const queuedPaths = new Set(aiGradingJobs.map((job) => job.file.path));
    await Promise.all(
      (Array.isArray(req.files) ? req.files : [])
        .filter((file) => !queuedPaths.has(file.path))
        .map((file) => removeTemporaryFile(file.path)),
    );
    res.status(error.status || 500).json({ success: false, message: error.message });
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
