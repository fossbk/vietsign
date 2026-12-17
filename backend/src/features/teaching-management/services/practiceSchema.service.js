const db = require('../../../db');

// Kept inside src so runtime initialization also works in the backend Docker image.
const statements = [
  `CREATE TABLE IF NOT EXISTS exam_practice_video (
    video_id CHAR(36) NOT NULL PRIMARY KEY,
    mapping_id BIGINT DEFAULT NULL,
    object_key VARCHAR(255) NOT NULL,
    mime_type VARCHAR(40) NOT NULL,
    byte_size BIGINT NOT NULL,
    sha256 CHAR(64) NOT NULL,
    state VARCHAR(20) NOT NULL DEFAULT 'STAGED',
    expires_at DATETIME NOT NULL,
    legacy_key VARCHAR(1000) DEFAULT NULL,
    legacy_key_hash CHAR(64) DEFAULT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_practice_video_mapping (mapping_id),
    UNIQUE KEY uq_practice_video_object (object_key),
    KEY idx_practice_video_cleanup (state,expires_at),
    KEY idx_practice_video_legacy (legacy_key_hash)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS exam_practice_request (
    user_id BIGINT NOT NULL, exam_id BIGINT NOT NULL,
    request_id VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    payload_hash CHAR(64) NOT NULL, attempt_id BIGINT NOT NULL,
    PRIMARY KEY (user_id,exam_id,request_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS exam_practice_ai_job (
    job_id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    mapping_id BIGINT NOT NULL, model_code VARCHAR(20) NOT NULL,
    target_text VARCHAR(255) DEFAULT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    attempts INT NOT NULL DEFAULT 0,
    available_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    lease_token CHAR(36) DEFAULT NULL, locked_until DATETIME(3) DEFAULT NULL,
    result_json JSON DEFAULT NULL, error_code VARCHAR(40) DEFAULT NULL,
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    UNIQUE KEY uq_practice_ai_mapping_model (mapping_id,model_code),
    KEY idx_practice_ai_pending (status,available_at),
    KEY idx_practice_ai_lease (locked_until)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
];
let schemaPromise;
function ensureSchema() {
  if (!schemaPromise) schemaPromise = (async () => {
    for (const statement of statements) await db.query(statement);
  })().catch(error => { schemaPromise = null; throw error; });
  return schemaPromise;
}
module.exports = { statements, ensureSchema };
