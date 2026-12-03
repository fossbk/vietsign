CREATE TABLE IF NOT EXISTS exam_submission_request (
  user_id BIGINT NOT NULL,
  exam_id BIGINT NOT NULL,
  request_id VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  payload_hash CHAR(64) CHARACTER SET ascii NOT NULL,
  attempt_id BIGINT NOT NULL,
  PRIMARY KEY (user_id, exam_id, request_id),
  KEY idx_exam_submission_attempt (attempt_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
