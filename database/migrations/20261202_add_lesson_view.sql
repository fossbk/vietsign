CREATE TABLE IF NOT EXISTS lesson_view (
  lesson_view_id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT NOT NULL,
  lesson_id BIGINT NOT NULL,
  view_count BIGINT NOT NULL DEFAULT 1,
  last_viewed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_date DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_lesson_view_user_lesson (user_id, lesson_id),
  CONSTRAINT fk_lesson_view_user FOREIGN KEY (user_id) REFERENCES user (user_id) ON DELETE CASCADE,
  CONSTRAINT fk_lesson_view_lesson FOREIGN KEY (lesson_id) REFERENCES lesson (lesson_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
