const db = require("../../../db");
const { convertToMp4, needsConversion } = require("../../../utils/videoConverter");

let historyTableEnsured = false;
let historyTablePromise = null;
const ALLOWED_MODES = new Set(["match", "spell", "free"]);

const normalizeMode = (mode) => {
  const safeMode = String(mode || "match").trim().toLowerCase();
  return ALLOWED_MODES.has(safeMode) ? safeMode : "match";
};

const ensureHistoryTable = async () => {
  if (historyTableEnsured) {
    return;
  }

  if (historyTablePromise) {
    return historyTablePromise;
  }

  historyTablePromise = (async () => {
    await db.execute(`
    CREATE TABLE IF NOT EXISTS ai_practice_attempt (
      attempt_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      user_id BIGINT NOT NULL,
      model_code VARCHAR(20) NOT NULL DEFAULT 'model1',
      mode VARCHAR(20) NOT NULL DEFAULT 'match',
      target_text VARCHAR(255) DEFAULT NULL,
      predicted_label VARCHAR(255) DEFAULT NULL,
      action_name VARCHAR(255) DEFAULT NULL,
      confidence DECIMAL(7,6) DEFAULT NULL,
      is_match TINYINT(1) DEFAULT NULL,
      vocabulary_id BIGINT DEFAULT NULL,
      topic_id BIGINT DEFAULT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'SUCCESS',
      error_message TEXT DEFAULT NULL,
      raw_response JSON DEFAULT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (attempt_id),
      KEY idx_ai_practice_attempt_user_model_created (user_id, model_code, created_at),
      KEY idx_ai_practice_attempt_user_created (user_id, created_at),
      KEY idx_ai_practice_attempt_topic (topic_id),
      KEY idx_ai_practice_attempt_vocab (vocabulary_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    const [columns] = await db.execute(`
    SELECT COLUMN_NAME
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'ai_practice_attempt'
      AND COLUMN_NAME = 'model_code'
    `);

    if (columns.length === 0) {
      await db.execute(`
      ALTER TABLE ai_practice_attempt
      ADD COLUMN model_code VARCHAR(20) NOT NULL DEFAULT 'model1' AFTER user_id
      `);
    }

    const [indexes] = await db.execute(`
    SELECT INDEX_NAME
    FROM INFORMATION_SCHEMA.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'ai_practice_attempt'
      AND INDEX_NAME = 'idx_ai_practice_attempt_user_model_created'
    LIMIT 1
    `);

    if (indexes.length === 0) {
      await db.execute(`
      ALTER TABLE ai_practice_attempt
      ADD KEY idx_ai_practice_attempt_user_model_created (user_id, model_code, created_at)
      `);
    }

    historyTableEnsured = true;
  })().catch((error) => {
    historyTablePromise = null;
    throw error;
  });

  return historyTablePromise;
};

const normalizeText = (value) => {
  if (!value) {
    return "";
  }

  return require('../../../utils/signIdentity').normalizeSignIdentity(value)
    .replace(/^(?:chữ|ký hiệu)\s+/u, "")
    .trim()
    .replace(/\s+/g, " ");
};

const toNullableNumber = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const lookupLabelName = async (labelId) => {
  if (!labelId) return null;
  try {
    const numericId = parseInt(labelId, 10);
    if (!Number.isFinite(numericId)) return null;
    const [rows] = await db.execute(
      "SELECT word FROM vocabulary WHERE vocabulary_id = ? LIMIT 1",
      [numericId],
    );
    return rows[0]?.word || null;
  } catch {
    return null;
  }
};

const normalizeModelPayload = (payload, targetText, mode) => {
  const source = payload?.data && typeof payload.data === "object" ? payload.data : payload;

  const labelId =
    source?.label_id ||
    source?.labelId ||
    source?.predicted_label ||
    source?.predictedLabel ||
    source?.label ||
    source?.class ||
    source?.class_name ||
    null;

  // label_name tá»« AI (Æ°u tiÃªn), náº¿u khÃ´ng cÃ³ sáº½ Ä‘Æ°á»£c lookup tá»« DB sau
  const labelName =
    source?.label_name ||
    source?.labelName ||
    source?.recognized ||
    source?.word ||
    // action_name chá»‰ dÃ¹ng náº¿u KHÃ”NG pháº£i lÃ  sá»‘ (trÃ¡nh láº¥y label_id)
    (source?.action_name && isNaN(Number(source.action_name)) ? source.action_name : null) ||
    (source?.actionName && isNaN(Number(source.actionName)) ? source.actionName : null) ||
    null;

  const predictedLabel = labelId;
  const actionName = labelName;

  const confidence =
    toNullableNumber(source?.confidence) ??
    toNullableNumber(source?.score) ??
    toNullableNumber(source?.probability);

  const normalizedTarget = normalizeText(targetText);
  const normalizedPredicted = normalizeText(actionName);

  let isMatch = normalizedTarget && normalizedPredicted ? normalizedTarget === normalizedPredicted : null;
  if (isMatch === null && normalizedTarget && normalizedPredicted) {
    isMatch = normalizedTarget === normalizedPredicted;
  } else if (isMatch === null && (mode === "match" || mode === "spell")) {
    isMatch = false;
  }

  return {
    predictedLabel,
    actionName,
    labelId,
    labelName,
    confidence,
    isMatch,
    rawResponse: payload,
  };
};

const insertAttempt = async ({
  userId,
  modelCode,
  mode,
  targetText,
  predictedLabel,
  actionName,
  confidence,
  isMatch,
  vocabularyId,
  topicId,
  status,
  errorMessage,
  rawResponse,
}) => {
  const [result] = await db.execute(
    `
      INSERT INTO ai_practice_attempt (
        user_id,
        model_code,
        mode,
        target_text,
        predicted_label,
        action_name,
        confidence,
        is_match,
        vocabulary_id,
        topic_id,
        status,
        error_message,
        raw_response
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    [
      userId,
      modelCode || "model1",
      mode || "match",
      targetText || null,
      predictedLabel || null,
      actionName || null,
      confidence,
      typeof isMatch === "boolean" ? Number(isMatch) : null,
      vocabularyId || null,
      topicId || null,
      status,
      errorMessage || null,
      JSON.stringify(rawResponse || {}),
    ],
  );

  return result.insertId;
};

const callModelApi = async (file) => {
  const retryCount = Math.max(0, Number(process.env.AI_MODEL_RETRY_COUNT || 1));
  const retryDelayMs = Math.max(
    0,
    Number(process.env.AI_MODEL_RETRY_DELAY_MS || 250),
  );

  const shouldRetry = (error) => {
    if (error?.code === "AI_TIMEOUT" || error?.code === "AI_NETWORK") {
      return true;
    }

    if (typeof error?.status === "number") {
      return error.status >= 500;
    }

    return false;
  };

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const callModelApiOnce = async () => {
    const modelBaseUrl =
      process.env.AI_MODEL_BASE_URL || "https://vietsign.emr.edu.vn/vsl-api";
    const endpoint = `${modelBaseUrl.replace(/\/$/, "")}/predict`;
    const timeoutMs = Number(process.env.AI_MODEL_TIMEOUT_MS || 20000);

    const formData = new FormData();
    const blob = new Blob([file.buffer], {
      type: file.mimetype || "application/octet-stream",
    });
    formData.append("file", blob, file.originalname || `practice-${Date.now()}.bin`);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
      let response;
      try {
        response = await fetch(endpoint, {
          method: "POST",
          body: formData,
          signal: controller.signal,
        });
      } catch (fetchError) {
        const causeDetail =
          fetchError?.cause?.code ||
          fetchError?.cause?.message ||
          fetchError?.message ||
          String(fetchError);
        console.error(
          `AI model1 fetch failed (${endpoint}): ${fetchError?.name || "Error"} - ${causeDetail}`,
        );
        const err = new Error(
          fetchError?.name === "AbortError"
            ? "AI model request timed out"
            : "Could not connect to AI model service",
        );
        err.status = fetchError?.name === "AbortError" ? 504 : 503;
        err.code = fetchError?.name === "AbortError" ? "AI_TIMEOUT" : "AI_NETWORK";
        throw err;
      }

      const rawText = await response.text();
      let jsonBody = null;

      if (rawText) {
        try {
          jsonBody = JSON.parse(rawText);
        } catch (error) {
          jsonBody = { rawText };
        }
      }

      if (!response.ok) {
        const message =
          jsonBody?.detail || jsonBody?.message || `AI model request failed with status ${response.status}`;
        const err = new Error(message);
        err.status = response.status;
        err.code = "AI_UPSTREAM_ERROR";
        err.payload = jsonBody;
        throw err;
      }

      return jsonBody || {};
    } finally {
      clearTimeout(timeoutId);
    }
  };

  let lastError;
  for (let attempt = 0; attempt <= retryCount; attempt += 1) {
    try {
      return await callModelApiOnce();
    } catch (error) {
      lastError = error;

      if (attempt === retryCount || !shouldRetry(error)) {
        throw error;
      }

      await sleep(retryDelayMs);
    }
  }

  throw lastError;
};

const predictAndSave = async ({
  userId,
  file,
  targetText,
  mode,
  vocabularyId,
  topicId,
  modelCode = "model1",
}) => {
  await ensureHistoryTable();
  const normalizedMode = normalizeMode(mode);

  try {
    const modelPayload = await callModelApi(file);
    const normalized = normalizeModelPayload(modelPayload, targetText, normalizedMode);

    // Náº¿u AI khÃ´ng tráº£ vá» label_name, lookup trong DB theo label_id
    let resolvedLabelName = normalized.labelName;
    if (!resolvedLabelName && normalized.labelId) {
      resolvedLabelName = await lookupLabelName(normalized.labelId);
    }

    const resolvedActionName = resolvedLabelName || normalized.actionName;
    const normalizedTarget = normalizeText(targetText);
    const normalizedPredicted = normalizeText(resolvedActionName);
    normalized.isMatch = normalizedTarget && normalizedPredicted
      ? normalizedTarget === normalizedPredicted : null;

    const attemptId = await insertAttempt({
      userId,
      modelCode,
      mode: normalizedMode,
      targetText,
      predictedLabel: normalized.predictedLabel,
      actionName: resolvedActionName,
      confidence: normalized.confidence,
      isMatch: normalized.isMatch,
      vocabularyId,
      topicId,
      status: "SUCCESS",
      errorMessage: null,
      rawResponse: normalized.rawResponse,
    });

    return {
      attempt_id: attemptId,
      model_code: modelCode,
      mode: normalizedMode,
      target_text: targetText || null,
      predicted_label: normalized.predictedLabel,
      action_name: resolvedActionName,
      label_id: normalized.labelId,
      label_name: resolvedLabelName,
      confidence: normalized.confidence,
      is_match: normalized.isMatch,
      raw_response: normalized.rawResponse,
    };
  } catch (error) {
    await insertAttempt({
      userId,
      modelCode,
      mode: normalizedMode,
      targetText,
      predictedLabel: null,
      actionName: null,
      confidence: null,
      isMatch: null,
      vocabularyId,
      topicId,
      status: "FAILED",
      errorMessage: error.message,
      rawResponse: error.payload || { message: error.message },
    });

    throw error;
  }
};

const saveModel3Attempt = async ({
  userId,
  targetText,
  mode,
  vocabularyId,
  topicId,
  result,
}) => {
  await ensureHistoryTable();
  const normalizedMode = normalizeMode(mode);
  const top1 = result?.top_k?.[0];
  const actionName = result?.label_name || top1?.label || result?.action_name || null;
  const predictedLabel = result?.label_id ?? top1?.class_id ?? null;
  const normalizedTarget = normalizeText(targetText);
  const normalizedPredicted = normalizeText(actionName);
  const isMatch =
    normalizedTarget && normalizedPredicted
      ? normalizedTarget === normalizedPredicted
      : null;
  const confidence = result?.confidence ?? top1?.probability ?? null;

  const attemptId = await insertAttempt({
    userId,
    modelCode: "model3",
    mode: normalizedMode,
    targetText,
    predictedLabel,
    actionName,
    confidence,
    isMatch,
    vocabularyId,
    topicId,
    status: "SUCCESS",
    errorMessage: null,
    rawResponse: result || {},
  });

  return {
    attempt_id: attemptId,
    model_code: "model3",
    mode: normalizedMode,
    target_text: targetText || null,
    predicted_label: predictedLabel,
    action_name: actionName,
    label_id: predictedLabel,
    label_name: actionName,
    confidence,
    is_match: isMatch,
    raw_response: result || {},
  };
};

const getHistoryByUser = async ({ userId, page, limit, modelCode }) => {
  await ensureHistoryTable();

  const safePage = Number.isFinite(page) && page > 0 ? page : 1;
  const safeLimit = Number.isFinite(limit) && limit > 0 ? Math.min(limit, 100) : 20;
  const offset = (safePage - 1) * safeLimit;
  const safeModelCode = ["model1", "model3"].includes(modelCode) ? modelCode : null;
  const whereClause = safeModelCode
    ? "WHERE user_id = ? AND model_code = ?"
    : "WHERE user_id = ?";
  const queryParams = safeModelCode ? [userId, safeModelCode] : [userId];

  const [rows] = await db.execute(
    `
      SELECT
        attempt_id,
        model_code,
        mode,
        target_text,
        predicted_label,
        action_name,
        confidence,
        is_match,
        vocabulary_id,
        topic_id,
        status,
        error_message,
        raw_response,
        created_at
      FROM ai_practice_attempt
      ${whereClause}
      ORDER BY created_at DESC
      LIMIT ${safeLimit} OFFSET ${offset}
    `,
    queryParams,
  );

  const [countRows] = await db.execute(
    `SELECT COUNT(*) AS total FROM ai_practice_attempt ${whereClause}`,
    queryParams,
  );

  return {
    items: rows,
    page: safePage,
    limit: safeLimit,
    total: countRows[0]?.total || 0,
  };
};

const ensureMp4FileName = (name) => {
  const safe = name || `practice-${Date.now()}.mp4`;
  const replaced = safe.replace(/\.[^.]+$/, ".mp4");
  return replaced.toLowerCase().endsWith(".mp4") ? replaced : `${replaced}.mp4`;
};

const isMetadataLikeError = (message) => {
  const text = String(message || "").toLowerCase();
  return /(broken\s*metadata|metadata|moov|duration|invalid\s*data|decode|corrupt|stream)/i.test(text);
};

const postToModel3 = async ({ endpoint, timeoutMs, fileBuffer, fileMimetype, fileName }) => {
  const formData = new FormData();
  const blob = new Blob([fileBuffer], { type: fileMimetype });
  formData.append("file", blob, fileName);

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    let response;
    try {
      response = await fetch(endpoint, {
        method: "POST",
        body: formData,
        signal: controller.signal,
      });
    } catch (fetchError) {
      const causeDetail =
        fetchError?.cause?.code ||
        fetchError?.cause?.message ||
        fetchError?.message ||
        String(fetchError);
      console.error(
        `AI model3 fetch failed (${endpoint}): ${fetchError?.name || "Error"} - ${causeDetail}`,
      );
      const err = new Error(
        fetchError?.name === "AbortError"
          ? "Model3 request timed out"
          : "Could not connect to Model3 service",
      );
      err.status = fetchError?.name === "AbortError" ? 504 : 503;
      err.code = fetchError?.name === "AbortError" ? "AI_TIMEOUT" : "AI_NETWORK";
      throw err;
    }

    const rawText = await response.text();
    let jsonBody = null;
    try {
      jsonBody = rawText ? JSON.parse(rawText) : {};
    } catch {
      jsonBody = { rawText };
    }

    if (!response.ok) {
      const err = new Error(
        jsonBody?.detail || jsonBody?.message || `Model3 API error: ${response.status}`,
      );
      err.status = response.status;
      err.payload = jsonBody;
      throw err;
    }

    return jsonBody || {};
  } finally {
    clearTimeout(timeoutId);
  }
};

// ---------------------------------------------------------------
// Model 3: gá»i AI model cháº¡y trÃªn cÃ¹ng mÃ¡y chá»§ (localhost:30081)
// Frontend khÃ´ng thá»ƒ gá»i trá»±c tiáº¿p nÃªn pháº£i Ä‘i qua backend nÃ y
// ---------------------------------------------------------------
const predictModel3 = async ({ file, topK = 5 }) => {
  const baseUrl = (process.env.AI_MODEL3_BASE_URL || "http://localhost:30081").replace(/\/$/, "");
  const endpoint = `${baseUrl}/predict?top_k=${topK}`;
  const timeoutMs = Number(process.env.AI_MODEL_TIMEOUT_MS || 20000);

  // Convert video to MP4 with proper metadata to avoid "broken metadata" errors
  const originalBuffer = file.buffer;
  let fileBuffer = originalBuffer;
  let fileMimetype = file.mimetype || "application/octet-stream";
  let fileName = file.originalname || `practice-${Date.now()}.mp4`;
  const converted = needsConversion(fileMimetype, fileName);

  if (converted) {
    try {
      console.log(`Converting video (${fileMimetype}) to MP4 before sending to Model3...`);
      fileBuffer = await convertToMp4(fileBuffer, fileName);
      fileMimetype = "video/mp4";
      fileName = ensureMp4FileName(fileName);
      console.log(`Video converted successfully (${fileBuffer.length} bytes)`);
    } catch (convErr) {
      console.error("Video conversion failed:", convErr.message);
      const err = new Error(
        "Video preprocessing failed before Model3 predict. Please verify ffmpeg is installed and retry.",
      );
      err.status = 422;
      throw err;
    }
  }

  let strictRetried = false;

  try {
    let jsonBody = await postToModel3({
      endpoint,
      timeoutMs,
      fileBuffer,
      fileMimetype,
      fileName,
    });

    // Retry once with stricter conversion profile if upstream still reports metadata errors.
    if (!jsonBody?.top_k && converted) {
      // Some Model3 deployments return 200 with error payload instead of non-2xx.
      const softErrorMessage = jsonBody?.detail || jsonBody?.message || "";
      if (isMetadataLikeError(softErrorMessage)) {
        strictRetried = true;
        fileBuffer = await convertToMp4(originalBuffer, fileName, { strict: true });
        fileMimetype = "video/mp4";
        fileName = ensureMp4FileName(fileName);
        jsonBody = await postToModel3({
          endpoint,
          timeoutMs,
          fileBuffer,
          fileMimetype,
          fileName,
        });
      }
    }

    // Response: { "top_k": [ { "rank":1, "class_id":43, "probability":0.01, "label":"Ä‘áº¥t" }, ... ] }
    const top1 = jsonBody?.top_k?.[0];
    return {
      label_name: top1?.label || null,
      label_id: top1?.class_id ?? null,
      action_name: top1?.label || null,
      confidence: top1?.probability ?? null,
      top_k: jsonBody?.top_k || [],
    };
  } catch (error) {
    if (converted && !strictRetried && isMetadataLikeError(error?.message)) {
      console.warn("Model3 returned metadata-like error, retrying with strict conversion profile...");
      try {
        strictRetried = true;
        fileBuffer = await convertToMp4(originalBuffer, fileName, { strict: true });
        fileMimetype = "video/mp4";
        fileName = ensureMp4FileName(fileName);

        const retriedBody = await postToModel3({
          endpoint,
          timeoutMs,
          fileBuffer,
          fileMimetype,
          fileName,
        });

        const top1 = retriedBody?.top_k?.[0];
        return {
          label_name: top1?.label || null,
          label_id: top1?.class_id ?? null,
          action_name: top1?.label || null,
          confidence: top1?.probability ?? null,
          top_k: retriedBody?.top_k || [],
        };
      } catch (retryError) {
        retryError.status = retryError?.status || 422;
        throw retryError;
      }
    }

    throw error;
  }
};

module.exports = {
  ALLOWED_MODES,
  predictAndSave,
  predictModel3,
  saveModel3Attempt,
  getHistoryByUser,
};
