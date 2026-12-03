-- One-time passwordless sign-in tokens.
-- Store only a SHA-256 digest of the emailed token.

CREATE TABLE IF NOT EXISTS email_login_tokens (
  id             CHAR(36)     NOT NULL,
  user_id        CHAR(36)     NOT NULL,
  token_hash     CHAR(64)     NOT NULL,
  expires_at     DATETIME(3)  NOT NULL,
  used_at        DATETIME(3)  NULL,
  requested_ip   VARCHAR(45)  NULL,
  user_agent     VARCHAR(512) NULL,
  created_at     DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

  PRIMARY KEY (id),
  UNIQUE KEY uq_email_login_token_hash (token_hash),
  KEY idx_email_login_user_status (user_id, used_at, expires_at),
  CONSTRAINT fk_email_login_tokens_user
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE = InnoDB ROW_FORMAT = DYNAMIC;
