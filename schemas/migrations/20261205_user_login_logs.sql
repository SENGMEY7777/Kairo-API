CREATE TABLE IF NOT EXISTS user_login_logs (
  id          CHAR(36)     NOT NULL,
  user_id     CHAR(36)     NULL,
  email       VARCHAR(191) NULL,
  auth_method ENUM('PASSWORD', 'EMAIL_OTP', 'EMAIL_LINK', 'GOOGLE', 'GITHUB') NOT NULL DEFAULT 'PASSWORD',
  status      ENUM('SUCCESS', 'FAILED') NOT NULL DEFAULT 'SUCCESS',
  ip_address  VARCHAR(45)  NULL,
  user_agent  VARCHAR(512) NULL,
  created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,

  PRIMARY KEY (id),
  KEY idx_user_login_logs_day_status (created_at, status),
  KEY idx_user_login_logs_user (user_id, created_at DESC)
) ENGINE = InnoDB ROW_FORMAT = DYNAMIC;
