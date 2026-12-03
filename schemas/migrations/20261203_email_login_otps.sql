-- One-time OTP codes issued together with email sign-in links.
-- Store only a SHA-256 digest of the code.

CREATE TABLE IF NOT EXISTS email_login_otps (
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
  KEY idx_email_login_otp_hash (otp_hash),
  KEY idx_email_login_otp_user_status (user_id, used_at, expires_at),
  CONSTRAINT fk_email_login_otps_user
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE = InnoDB ROW_FORMAT = DYNAMIC;
