-- Secure password-reset tokens.
-- Store only a SHA-256 digest of the emailed token. The raw token exists only
-- in the email link and is never persisted or returned by the API.

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id             CHAR(36)     NOT NULL,
  user_id        CHAR(36)     NOT NULL,
  token_hash     CHAR(64)     NOT NULL,
  expires_at     DATETIME(3)  NOT NULL,
  used_at        DATETIME(3)  NULL,
  requested_ip   VARCHAR(45)  NULL,
  user_agent     VARCHAR(512) NULL,
  created_at     DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

  PRIMARY KEY (id),
  UNIQUE KEY uq_password_reset_token_hash (token_hash),
  KEY idx_password_reset_user_status (user_id, used_at, expires_at),
  CONSTRAINT fk_password_reset_tokens_user
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE = InnoDB ROW_FORMAT = DYNAMIC;

-- Optional OTP delivery channel for users who prefer a code over a link.
CREATE TABLE IF NOT EXISTS password_reset_otps (
  id             CHAR(36)     NOT NULL,
  user_id        CHAR(36)     NOT NULL,
  otp_hash       CHAR(64)     NOT NULL,
  attempts       TINYINT UNSIGNED NOT NULL DEFAULT 0,
  expires_at     DATETIME(3)  NOT NULL,
  used_at        DATETIME(3)  NULL,
  requested_ip   VARCHAR(45)  NULL,
  user_agent     VARCHAR(512) NULL,
  created_at     DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

  PRIMARY KEY (id),
  UNIQUE KEY uq_password_reset_otp_hash (otp_hash),
  KEY idx_password_reset_otp_user_status (user_id, used_at, expires_at),
  CONSTRAINT fk_password_reset_otps_user
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE = InnoDB ROW_FORMAT = DYNAMIC;
