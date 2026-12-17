-- Columns/tables normally initialized lazily by lesson/topic services.
ALTER TABLE lesson
  ADD COLUMN content TEXT DEFAULT NULL,
  ADD COLUMN topic_id BIGINT DEFAULT NULL,
  ADD COLUMN description TEXT DEFAULT NULL,
  ADD COLUMN difficulty_level VARCHAR(20) DEFAULT 'MEDIUM',
  ADD COLUMN order_number INT DEFAULT 0,
  ADD COLUMN is_active TINYINT(1) DEFAULT 1;
CREATE TABLE classroom_topic (
  classroom_topic_id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  classroom_id BIGINT NOT NULL, topic_id BIGINT NOT NULL,
  assigned_by BIGINT DEFAULT NULL,
  assigned_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  UNIQUE KEY uq_classroom_topic (classroom_id, topic_id)
);
CREATE TABLE topic_vocabulary (
  topic_vocabulary_id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  topic_id BIGINT NOT NULL, vocabulary_id BIGINT NOT NULL,
  added_by BIGINT DEFAULT NULL,
  added_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_topic_vocabulary (topic_id, vocabulary_id)
);
