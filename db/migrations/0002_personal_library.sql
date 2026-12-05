CREATE TABLE IF NOT EXISTS personal_library_auth (
  user_id VARCHAR(128) PRIMARY KEY,
  password_hash VARCHAR(255) NOT NULL,
  failed_count INT NOT NULL DEFAULT 0,
  locked_until BIGINT NULL,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS personal_library_records (
  id VARCHAR(64) PRIMARY KEY,
  user_id VARCHAR(128) NOT NULL,
  kind VARCHAR(32) NOT NULL,
  record_date VARCHAR(40) NOT NULL DEFAULT '',
  encrypted_payload MEDIUMTEXT NOT NULL,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  INDEX idx_library_user_kind (user_id, kind, updated_at)
);

CREATE TABLE IF NOT EXISTS personal_library_attachments (
  id VARCHAR(64) PRIMARY KEY,
  record_id VARCHAR(64) NOT NULL,
  user_id VARCHAR(128) NOT NULL,
  storage_key VARCHAR(512) NOT NULL,
  encrypted_meta TEXT NOT NULL,
  mime_type VARCHAR(160) NOT NULL,
  size INT NOT NULL DEFAULT 0,
  created_at BIGINT NOT NULL,
  INDEX idx_library_attachment_user (user_id, record_id)
);
