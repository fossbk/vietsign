CREATE TABLE IF NOT EXISTS auth_user_session (
  user_id BIGINT NOT NULL PRIMARY KEY,
  credential_version BIGINT NOT NULL DEFAULT 0,
  CONSTRAINT fk_auth_user_session_user FOREIGN KEY (user_id) REFERENCES user (user_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
