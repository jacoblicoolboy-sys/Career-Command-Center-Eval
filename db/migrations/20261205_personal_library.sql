CREATE TABLE IF NOT EXISTS library_auth (
  user_id VARCHAR(128) PRIMARY KEY,
  password_hash VARCHAR(255) NOT NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS library_records (
  id VARCHAR(64) PRIMARY KEY,
  user_id VARCHAR(128) NOT NULL,
  type VARCHAR(32) NOT NULL,
  payload MEDIUMTEXT NOT NULL,
  created_at VARCHAR(32) NOT NULL,
  updated_at VARCHAR(32) NOT NULL,
  INDEX idx_library_user_type (user_id, type)
);

CREATE TABLE IF NOT EXISTS library_attachments (
  id VARCHAR(64) PRIMARY KEY,
  user_id VARCHAR(128) NOT NULL,
  record_id VARCHAR(64) NOT NULL,
  name_encrypted TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  mime_type VARCHAR(128) NOT NULL,
  size INT NOT NULL,
  created_at VARCHAR(32) NOT NULL,
  INDEX idx_library_attachment_record (user_id, record_id)
);
